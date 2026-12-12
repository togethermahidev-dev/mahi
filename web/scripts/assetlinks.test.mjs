// The Android half of invite, post and profile links: web/public/.well-known/assetlinks.json,
// how it is published, and the check that says which fingerprints the owner still has to fill in.
// Run: pnpm --filter ./web test   (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ANDROID_PACKAGE, assetLinksProblems } from './check-assetlinks.mjs';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const REAL = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':');
const OTHER = REAL.replace(/^00/, 'FF');

const file = (fingerprints, pkg = ANDROID_PACKAGE, relation = ['delegate_permission/common.handle_all_urls']) => [
  {
    relation,
    target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints },
  },
];

test('the file is valid JSON for the app’s package, with every link relation', () => {
  const links = JSON.parse(read('../public/.well-known/assetlinks.json'));
  assert.ok(Array.isArray(links));
  assert.equal(links.length, 1);
  assert.deepEqual(links[0].relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(links[0].target.namespace, 'android_app');
  assert.equal(links[0].target.package_name, ANDROID_PACKAGE);
  assert.equal(links[0].target.sha256_cert_fingerprints.length, 2);
});

test('the package is the app’s: its Android package once set, else the iPhone bundle id', () => {
  const config = read('../../ui/app.config.js');
  const android = /^\s{4}package:\s*'([^']+)'/m.exec(config)?.[1];
  const ios = /^\s{4}bundleIdentifier:\s*'([^']+)'/m.exec(config)[1];
  assert.equal(ANDROID_PACKAGE, android ?? ios);
});

test('the check fails while a placeholder fingerprint is left', () => {
  const problems = assetLinksProblems(file(['REPLACE_WITH_EAS_UPLOAD_KEY_SHA256', REAL]));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /REPLACE_WITH_EAS_UPLOAD_KEY_SHA256/);
  // The file as committed: both are still placeholders.
  assert.equal(assetLinksProblems(JSON.parse(read('../public/.well-known/assetlinks.json'))).length, 2);
});

test('the check passes with real fingerprints', () => {
  assert.deepEqual(assetLinksProblems(file([REAL, OTHER])), []);
  // Lower case is how some tools print them; Android wants upper case.
  assert.equal(assetLinksProblems(file([REAL.toLowerCase()])).length, 1);
});

test('the check refuses a wrong package, a short fingerprint, no relation or no fingerprints', () => {
  assert.equal(assetLinksProblems(file([REAL], 'com.evil.app')).length, 1);
  assert.equal(assetLinksProblems(file([REAL.slice(3)])).length, 1);
  assert.equal(assetLinksProblems(file([REAL], ANDROID_PACKAGE, [])).length, 1);
  assert.equal(assetLinksProblems(file([])).length, 1);
  assert.equal(assetLinksProblems({}).length, 1);
});

test('the build publishes every file in .well-known, the Android one included', () => {
  const build = read('./netlify-build.sh');
  assert.match(build, /cp web\/public\/\.well-known\/\* web\/out\/\.well-known\//);
});
