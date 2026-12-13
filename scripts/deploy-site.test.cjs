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

// Key shapes are put together here at run time, so this file never holds one whole.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => [b64({ alg: 'HS256', typ: 'JWT' }), b64(payload), 'c2lnbmF0dXJlLW5vdC1yZWFs'].join('.');
const builtWith = (text) => {
  const out = tmp();
  fs.mkdirSync(path.join(out, 'functions', 'a.func'), { recursive: true });
  fs.writeFileSync(path.join(out, 'functions', 'a.func', 'index.js'), `const v = ${JSON.stringify(text)};`);
  return checkOutput(out, out, tracked);
};

test('other key shapes in a built file are refused too: server keys, chat hooks, email and hosting keys', () => {
  const shapes = {
    'old server key (service_role token)': jwt({ iss: 'supabase', ref: 'abcdefghij', role: 'service_role', iat: 1 }),
    'hosting sign-in token': jwt({ iss: 'https://oidc.' + 'vercel.com/team', sub: 'owner:team:project:x', exp: 9 }),
    'chat channel hook': 'https://hooks.' + 'slack.com/services/' + 'T0FAKE000/B0FAKE000/' + 'f'.repeat(24),
    'chat bot token': 'xo' + 'xb-' + '1'.repeat(12) + '-' + 'f'.repeat(24),
    'email service key': 'r' + 'e_' + 'Fake1234' + '_' + 'f'.repeat(26),
    'hosting token in a setting': 'VERCEL_' + 'TOKEN=' + 'f'.repeat(24),
    'other hosting token': 'nf' + 'p_' + 'f'.repeat(36),
  };
  for (const [what, value] of Object.entries(shapes)) {
    const problems = builtWith(value);
    assert.strictEqual(problems.length, 1, `${what} must be refused`);
    assert.match(problems[0], /key-shaped text in built file: functions\/a\.func\/index\.js/);
    assert.ok(!problems[0].includes(value.slice(-12)), `${what}: the message names the file only`);
  }
});

test('the public app key (the anon role) and ordinary code are not mistaken for keys', () => {
  assert.deepStrictEqual(builtWith(jwt({ iss: 'supabase', ref: 'abcdefghij', role: 'anon', iat: 1 })), []);
  assert.deepStrictEqual(builtWith('sb_publishable_abcdefghijklmnop'), []);
  assert.deepStrictEqual(builtWith('function pre_render_page(){ return "re_try later" }'), []);
  assert.deepStrictEqual(builtWith('https://hooks.example.com/services/' + 'a'.repeat(30)), []);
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
