// Run: node --test scripts/bump-build.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const { bumpBuild, bumpOta } = require('./bump-build.cjs');

const config = `  ios: {\n    buildNumber: '10',\n  },\n  android: {\n    versionCode: 10,\n  },\n`;
const ota = `export const OTA_NUMBER = 9;\n`;

test('a new build raises both platforms by one and resets the OTA counter', () => {
  const out = bumpBuild(config, ota);
  assert.strictEqual(out.build, 11);
  assert.match(out.config, /buildNumber: '11'/);
  assert.match(out.config, /versionCode: 11/);
  assert.match(out.ota, /OTA_NUMBER = 0;/);
});

test('a chosen number is used when it is higher', () => {
  assert.strictEqual(bumpBuild(config, ota, 15).build, 15);
});

test('the build number never goes backwards or repeats', () => {
  assert.throws(() => bumpBuild(config, ota, 10), /higher than 10/);
  assert.throws(() => bumpBuild(config, ota, 3), /higher than 10/);
});

test('the two platforms must agree before bumping', () => {
  const split = config.replace('versionCode: 10', 'versionCode: 12');
  assert.throws(() => bumpBuild(split, ota), /disagree/);
});

test('an OTA raises only the OTA counter', () => {
  const out = bumpOta(ota);
  assert.strictEqual(out.otaNumber, 10);
  assert.match(out.ota, /OTA_NUMBER = 10;/);
});

test('a new build records the Expo SDK it is made with', () => {
  const withSdk = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 57;\n`;
  const out = bumpBuild(config, withSdk, undefined, 58);
  assert.match(out.ota, /NATIVE_SDK = 58;/);
  assert.match(out.ota, /OTA_NUMBER = 0;/);
});

test('an OTA leaves the recorded SDK alone', () => {
  const withSdk = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 57;\n`;
  assert.match(bumpOta(withSdk).ota, /NATIVE_SDK = 57;/);
});

// Every build of one version shares a runtime: the SDKs its builds were made on are kept, so the
// release check can refuse an update that would reach phones on two different SDKs.
const withVersion = `  version: '0.1.0',\n${config}`;

test('a new build on another SDK adds it to the SDKs of this version', () => {
  const otaText = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 57;\nexport const RUNTIME_SDKS = '0.1.0:57';\n`;
  assert.match(bumpBuild(withVersion, otaText, undefined, 58).ota, /RUNTIME_SDKS = '0\.1\.0:57,58';/);
});

test('a new build on the same SDK keeps the list as it is', () => {
  const otaText = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 58;\nexport const RUNTIME_SDKS = '0.1.0:58';\n`;
  assert.match(bumpBuild(withVersion, otaText, undefined, 58).ota, /RUNTIME_SDKS = '0\.1\.0:58';/);
});

test('the first build of a new version starts the list again', () => {
  const otaText = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 57;\nexport const RUNTIME_SDKS = '0.1.0:57';\n`;
  const newVersion = withVersion.replace("'0.1.0'", "'1.0.0'");
  assert.match(bumpBuild(newVersion, otaText, undefined, 58).ota, /RUNTIME_SDKS = '1\.0\.0:58';/);
});

test('the first build of a new version starts again at build 1', () => {
  const otaText = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 57;\nexport const RUNTIME_SDKS = '0.1.0:55,57';\n`;
  const newVersion = withVersion.replace("'0.1.0'", "'1.0.0'");
  const out = bumpBuild(newVersion, otaText, undefined, 58);
  assert.strictEqual(out.build, 1);
  assert.match(out.config, /buildNumber: '1'/);
  assert.match(out.config, /versionCode: 1,?/);
});

test('within one version the build number still has to rise', () => {
  const otaText = `export const OTA_NUMBER = 9;\nexport const NATIVE_SDK = 57;\nexport const RUNTIME_SDKS = '0.1.0:57';\n`;
  assert.throws(() => bumpBuild(withVersion, otaText, 3, 57), /higher than 10/);
  assert.strictEqual(bumpBuild(withVersion, otaText, undefined, 57).build, 11);
});
