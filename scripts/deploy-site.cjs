#!/usr/bin/env node
/**
 * Build the website or the staff portal on this Mac and, only when asked, upload it to production.
 * The one way either site goes live.
 *
 *   node scripts/deploy-site.cjs web            build and check only: nothing leaves the Mac
 *   node scripts/deploy-site.cjs staff
 *   node scripts/deploy-site.cjs web --upload   build, check, then upload to production (owner only)
 *
 * Why it exists (2026-12-13): the host's build step copies every settings file in the site's folder
 * (.env.local and friends) into each server function it makes, and has no setting to stop it. A
 * first staff upload would have carried this Mac's keys to the host; it stopped before sending.
 *
 * What it does, in order — it stops at the first problem and uploads nothing:
 *  1. Only committed code: any change in the site's folder or the package list stops it.
 *  2. Links to the site's own hosting project and reads its settings from the host; the host must
 *     build from the site's folder (Root Directory = web or staff), because packages are shared at
 *     the top of the project and the build refers to them from there.
 *  3. Sets the site's settings files aside (into its git-ignored link folder) for the build and
 *     always puts them back, even when the build fails or is interrupted.
 *  4. Builds, then checks the finished upload: no settings file (only the blank .env.example), no key
 *     file, no git data, no key-shaped text, and every referenced file outside the packages and the
 *     build's own output is committed to git. Any one of these refuses the upload.
 *  5. With --upload only: uploads that checked build to production and prints its address.
 *
 * Test: node --test scripts/deploy-site.test.cjs
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SITES = ['web', 'staff'];
const ASIDE = path.join('.vercel', 'settings-aside');
const PACKAGE_LIST = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc'];

const isSettingsFile = (name) => /^\.env/.test(name) && name !== '.env.example';
const KEY_FILE = /\.(p8|p12|pem|key|keystore|jks|mobileprovision)$/i;
// Key-shaped text that must never be in an upload: the database's server key (new and old
// shapes), private keys, the chat service's channel hooks and bot tokens, the email service's
// keys, and hosting tokens.
const KEY_TEXT = [
  /sb_secret_[A-Za-z0-9_-]{8,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9_/-]{16,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bre_[A-Za-z0-9]{6,12}_[A-Za-z0-9]{16,}/,
  /\bnfp_[A-Za-z0-9]{20,}/,
  /\bVERCEL_(?:OIDC_)?TOKEN["']?\s*[=:]\s*["']?[A-Za-z0-9._-]{20,}/,
];
// Signed tokens (header.payload.signature). The only one a site may carry is the database's
// public app key, whose payload says role "anon"; any other (the old server key with role
// "service_role", a hosting sign-in token, anything unreadable) is refused.
const SIGNED_TOKEN = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
function isPublicAppKey(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).role === 'anon';
  } catch {
    return false;
  }
}
const hasKeyText = (text) =>
  KEY_TEXT.some((re) => re.test(text)) || [...text.matchAll(SIGNED_TOKEN)].some((m) => !isPublicAppKey(m[0]));
const isPackageOrBuild = (p) => p.split('/').includes('node_modules') || p.split('/').includes('.next');

/** Problems with an upload, from its built files (relative to the output folder) and the files its
 * server functions refer to (relative to the top of the project). Names only, never contents. */
function findProblems(builtFiles, referencedFiles, trackedFiles) {
  const problems = [];
  const nameChecks = (p, where) => {
    const name = path.posix.basename(p);
    if (isSettingsFile(name)) problems.push(`settings file in the upload (${where}): ${p}`);
    else if (KEY_FILE.test(name)) problems.push(`key file in the upload (${where}): ${p}`);
    else if (p.split('/').includes('.git')) problems.push(`git data in the upload (${where}): ${p}`);
    else return true;
    return false;
  };
  for (const p of builtFiles) nameChecks(p, 'built file');
  for (const p of referencedFiles) {
    if (nameChecks(p, 'referenced file') && !isPackageOrBuild(p) && !trackedFiles.has(p)) {
      problems.push(`not committed to git but in the upload: ${p}`);
    }
  }
  return problems;
}

// Builds hold shortcuts from one function's folder to another's; the target is read on its own,
// so a shortcut to a folder is skipped rather than followed.
function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full, base);
    if (e.isSymbolicLink() && fs.statSync(full).isDirectory()) return [];
    return [path.relative(base, full).split(path.sep).join('/')];
  });
}

/** Reads a finished build: every built file, every file its server functions refer to. */
function checkOutput(outputDir, root, trackedFiles) {
  const builtFiles = walk(outputDir);
  const referenced = new Set();
  for (const f of builtFiles.filter((f) => path.posix.basename(f) === '.vc-config.json')) {
    const map = JSON.parse(fs.readFileSync(path.join(outputDir, f), 'utf8')).filePathMap ?? {};
    for (const v of Object.values(map)) referenced.add(v);
  }
  const problems = findProblems(builtFiles, [...referenced], trackedFiles);
  for (const p of referenced) {
    if (!fs.existsSync(path.join(root, p))) problems.push(`referenced file missing from the project: ${p}`);
  }
  for (const f of builtFiles) {
    const full = path.join(outputDir, f);
    if (fs.statSync(full).size > 20 * 1024 * 1024) continue;
    const text = fs.readFileSync(full, 'latin1');
    if (hasKeyText(text)) problems.push(`key-shaped text in built file: ${f}`);
  }
  return problems;
}

/** Moves the site's settings files into its git-ignored link folder. Returns the names moved. */
function setAside(siteDir) {
  restore(siteDir);
  const aside = path.join(siteDir, ASIDE);
  fs.mkdirSync(aside, { recursive: true });
  const moved = fs.readdirSync(siteDir).filter((n) => isSettingsFile(n) && fs.statSync(path.join(siteDir, n)).isFile());
  for (const n of moved) fs.renameSync(path.join(siteDir, n), path.join(aside, n));
  return moved;
}

/** Puts every set-aside settings file back. Never overwrites: if both copies exist it stops. */
function restore(siteDir) {
  const aside = path.join(siteDir, ASIDE);
  if (!fs.existsSync(aside)) return;
  for (const n of fs.readdirSync(aside)) {
    const back = path.join(siteDir, n);
    if (fs.existsSync(back)) throw new Error(`${n} exists both in ${siteDir} and in ${aside}: keep the right one by hand, then run again`);
    fs.renameSync(path.join(aside, n), back);
  }
}

/** Paths with changes, from `git status --porcelain`. */
function localChanges(porcelain) {
  return porcelain.split('\n').filter(Boolean).map((l) => l.slice(3).trim());
}

function run(cmd, args, env) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
}

function main() {
  const [site, flag] = process.argv.slice(2);
  if (!SITES.includes(site) || (flag && flag !== '--upload')) {
    console.error('Use: node scripts/deploy-site.cjs <web|staff> [--upload]');
    process.exit(1);
  }
  const upload = flag === '--upload';
  const siteDir = path.join(ROOT, site);
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });

  const changed = localChanges(git('status', '--porcelain', '--', site, ...PACKAGE_LIST));
  if (changed.length) {
    console.error(`Stopped: only committed code goes live. Changed:\n  ${changed.join('\n  ')}`);
    process.exit(1);
  }

  const link = JSON.parse(fs.readFileSync(path.join(siteDir, '.vercel', 'project.json'), 'utf8'));
  const env = { VERCEL_ORG_ID: link.orgId, VERCEL_PROJECT_ID: link.projectId };
  run('vercel', ['pull', '--yes', '--environment=production'], env);
  const pulled = JSON.parse(fs.readFileSync(path.join(ROOT, '.vercel', 'project.json'), 'utf8'));
  if (pulled.projectId !== link.projectId) throw new Error('the top-level link points at another project');
  if (pulled.settings?.rootDirectory !== site) {
    console.error(`Stopped: the hosting project must build from "${site}". In its settings set Root Directory to ${site}, then run again.`);
    process.exit(1);
  }

  const outputDir = path.join(ROOT, '.vercel', 'output');
  fs.rmSync(outputDir, { recursive: true, force: true });
  const moved = setAside(siteDir);
  const putBack = () => restore(siteDir);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { putBack(); process.exit(130); });
  try {
    if (moved.length) console.log(`Settings files set aside for the build: ${moved.join(', ')}`);
    run('vercel', ['build', '--prod'], env);
  } finally {
    putBack();
  }

  const tracked = new Set(git('ls-files').split('\n').filter(Boolean));
  const problems = checkOutput(outputDir, ROOT, tracked);
  if (problems.length) {
    console.error(`Stopped: the upload is not safe. Nothing was sent.\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Checked: the ${site} upload holds no settings file, key or uncommitted file.`);
  if (!upload) {
    console.log('Build only: nothing was sent. Add --upload to send it to production.');
    return;
  }
  run('vercel', ['deploy', '--prebuilt', '--prod'], env);
}

if (require.main === module) main();

module.exports = { findProblems, checkOutput, setAside, restore, localChanges };
