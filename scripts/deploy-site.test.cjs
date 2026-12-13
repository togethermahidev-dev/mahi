// Run: node --test scripts/deploy-site.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findProblems, checkOutput, setAside, restore, localChanges } = require('./deploy-site.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-site-'));
const tracked = new Set(['staff/app/page.tsx', 'staff/.env.example', 'staff/package.json']);

test('a clean upload has no problems', () => {
  assert.deepStrictEqual(
    findProblems(['static/index.html', 'functions/a.func/index.js'], ['node_modules/next/dist/index.js', 'staff/.next/BUILD_ID', 'staff/app/page.tsx'], tracked),
    [],
  );
});

test('a local settings file inside the upload is refused, as a built file or a referenced file', () => {
  assert.match(findProblems([], ['staff/.env.local'], tracked)[0], /settings file/);
  assert.match(findProblems(['functions/a.func/.env.production.local'], [], tracked)[0], /settings file/);
  assert.match(findProblems([], ['staff/.env'], tracked)[0], /settings file/);
});

test('the blank template of setting names may go', () => {
  assert.deepStrictEqual(findProblems([], ['staff/.env.example'], tracked), []);
});

test('a referenced file that is not committed is refused: local notes, link folders, anything git ignores', () => {
  for (const p of ['notes/plan.md', 'staff/.vercel/project.json', 'staff/draft.ts']) {
    assert.match(findProblems([], [p], tracked)[0] ?? '', /not committed/, `${p} must be refused`);
  }
});

test('key files and git data are refused wherever they are', () => {
  for (const p of ['node_modules/x/AuthKey_ABC.p8', 'release.keystore', 'node_modules/y/cert.pem', '.git/config']) {
    assert.ok(findProblems([p], [], tracked).length >= 1, `${p} must be refused`);
  }
});

test('key-shaped text inside a built file is refused, naming the file only', () => {
  const out = tmp();
  fs.mkdirSync(path.join(out, 'functions', 'a.func'), { recursive: true });
  fs.writeFileSync(path.join(out, 'functions', 'a.func', 'index.js'), 'const k = "sb_secret_abcdefghijklmnop"');
  const problems = checkOutput(out, out, tracked);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /index\.js/);
  assert.doesNotMatch(problems[0], /abcdefghijklmnop/);
});

test('the built output is read with every referenced file, and a missing one is refused', () => {
  const root = tmp();
  const out = path.join(root, '.vercel', 'output');
  fs.mkdirSync(path.join(out, 'functions', 'a.func'), { recursive: true });
  fs.mkdirSync(path.join(root, 'staff', 'app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'staff', 'app', 'page.tsx'), '');
  fs.writeFileSync(path.join(root, 'staff', '.env.local'), '');
  const map = { a: 'staff/app/page.tsx', b: 'node_modules/gone/index.js', c: 'staff/.env.local' };
  fs.writeFileSync(path.join(out, 'functions', 'a.func', '.vc-config.json'), JSON.stringify({ filePathMap: map }));
  const problems = checkOutput(out, root, tracked);
  assert.ok(problems.some((p) => /settings file/.test(p) && p.includes('staff/.env.local')));
  assert.ok(problems.some((p) => /missing/.test(p) && p.includes('node_modules/gone/index.js')));
  assert.strictEqual(problems.filter((p) => !/not committed/.test(p)).length, 2);
});

test('settings files are set aside for the build and always put back', () => {
  const site = tmp();
  for (const f of ['.env.local', '.env', '.env.example', 'page.tsx']) fs.writeFileSync(path.join(site, f), 'x');
  const moved = setAside(site);
  assert.deepStrictEqual(moved.sort(), ['.env', '.env.local']);
  assert.deepStrictEqual(fs.readdirSync(site).sort(), ['.env.example', '.vercel', 'page.tsx']);
  restore(site);
  assert.deepStrictEqual(fs.readdirSync(site).filter((f) => f !== '.vercel').sort(), ['.env', '.env.example', '.env.local', 'page.tsx']);
});

test('files left aside by an interrupted run are put back first, never overwritten', () => {
  const site = tmp();
  const aside = path.join(site, '.vercel', 'settings-aside');
  fs.mkdirSync(aside, { recursive: true });
  fs.writeFileSync(path.join(aside, '.env.local'), 'old');
  restore(site);
  assert.strictEqual(fs.readFileSync(path.join(site, '.env.local'), 'utf8'), 'old');
  fs.writeFileSync(path.join(aside, '.env.local'), 'other');
  assert.throws(() => restore(site), /both/);
});

test('only committed code is built: any change in the site or the package list stops it', () => {
  assert.deepStrictEqual(localChanges(''), []);
  assert.deepStrictEqual(localChanges(' M staff/next.config.ts\n?? staff/new.ts\n'), ['staff/next.config.ts', 'staff/new.ts']);
});

test('shortcuts to other folders in the build are read once, not followed into', () => {
  const root = tmp();
  const out = path.join(root, 'output');
  fs.mkdirSync(path.join(out, 'functions', 'a.func'), { recursive: true });
  fs.writeFileSync(path.join(out, 'functions', 'a.func', 'index.js'), '');
  fs.symlinkSync(path.join(out, 'functions', 'a.func'), path.join(out, 'functions', 'b.func'));
  assert.deepStrictEqual(checkOutput(out, root, tracked), []);
});
