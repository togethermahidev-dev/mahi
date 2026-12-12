#!/usr/bin/env node
/**
 * Move the build number or the OTA counter — the only way either should change.
 *
 *   node scripts/bump-build.cjs              next native build: build +1 on iOS and Android, OTA → 0
 *   node scripts/bump-build.cjs 15           next native build as build 15 (must be higher)
 *   node scripts/bump-build.cjs --ota        an OTA update: OTA counter +1, build untouched
 *   add --dry-run to print what would change and write nothing
 *
 * One build number for every lane lives in ui/app.config.js (ui/eas.json appVersionSource "local"),
 * so a preview and a production build from the same commit are the same number and never
 * repeat one already in the stores. Test: node --test scripts/bump-build.test.cjs
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONFIG = path.join(ROOT, 'ui', 'app.config.js');
const OTA = path.join(ROOT, 'ui', 'src', 'constants', 'ota.ts');

const IOS_RE = /buildNumber:\s*'(\d+)'/;
const ANDROID_RE = /versionCode:\s*(\d+)/;
const OTA_RE = /OTA_NUMBER\s*=\s*(\d+);/;
const SDK_RE = /NATIVE_SDK\s*=\s*(\d+);/;
const RUNTIME_SDKS_RE = /RUNTIME_SDKS\s*=\s*'([^']*)';/;
const VERSION_RE = /version:\s*'([^']+)'/;

/**
 * The SDKs this version's builds were made on, as 'version:sdk,sdk'. Every build of one version
 * shares a runtime, so an update reaches all of them; a new version starts the list again.
 */
function nextRuntimeSdks(current, version, sdk) {
  const [listVersion, list = ''] = (current || '').split(':');
  if (listVersion !== version) return `${version}:${sdk}`;
  const sdks = list.split(',').filter(Boolean).map(Number);
  if (!sdks.includes(sdk)) sdks.push(sdk);
  return `${version}:${sdks.join(',')}`;
}

function readNumber(text, re, what) {
  const m = re.exec(text);
  if (!m) throw new Error(`Could not find ${what}.`);
  return Number(m[1]);
}

/**
 * Next native build: both platforms to `target` (default current + 1), OTA counter to 0, and the
 * Expo SDK it is made with recorded as NATIVE_SDK (release-check refuses updates from another SDK).
 */
function bumpBuild(configText, otaText, target, sdk) {
  const ios = readNumber(configText, IOS_RE, 'ios.buildNumber in ui/app.config.js');
  const android = readNumber(configText, ANDROID_RE, 'android.versionCode in ui/app.config.js');
  if (ios !== android)
    throw new Error(`iOS build ${ios} and Android build ${android} disagree. Fix ui/app.config.js first.`);
  // The first build of a new version (one RUNTIME_SDKS doesn't name) starts again at 1: the stores
  // count build numbers per version. Within one version the number must always rise.
  const version = VERSION_RE.exec(configText)?.[1];
  const listedVersion = RUNTIME_SDKS_RE.exec(otaText)?.[1].split(':')[0];
  const newVersion = Boolean(version && listedVersion && version !== listedVersion);
  const floor = newVersion ? 0 : ios;
  const build = target === undefined ? floor + 1 : Number(target);
  if (!Number.isInteger(build) || build <= floor)
    throw new Error(`The new build number must be higher than ${floor}.`);
  return {
    build,
    config: configText
      .replace(IOS_RE, `buildNumber: '${build}'`)
      .replace(ANDROID_RE, `versionCode: ${build}`),
    ota: recordSdk(configText, otaText, sdk).replace(OTA_RE, 'OTA_NUMBER = 0;'),
  };
}

function recordSdk(configText, otaText, sdk) {
  if (sdk === undefined) return otaText;
  let out = otaText.replace(SDK_RE, `NATIVE_SDK = ${sdk};`);
  const version = VERSION_RE.exec(configText)?.[1];
  const listed = RUNTIME_SDKS_RE.exec(out);
  if (version && listed) out = out.replace(RUNTIME_SDKS_RE, `RUNTIME_SDKS = '${nextRuntimeSdks(listed[1], version, sdk)}';`);
  return out;
}

/** An OTA update: counter + 1. */
function bumpOta(otaText) {
  const otaNumber = readNumber(otaText, OTA_RE, 'OTA_NUMBER in ui/src/constants/ota.ts') + 1;
  return { otaNumber, ota: otaText.replace(OTA_RE, `OTA_NUMBER = ${otaNumber};`) };
}

function main(argv) {
  const dry = argv.includes('--dry-run');
  const args = argv.filter((a) => a !== '--dry-run');
  const otaText = fs.readFileSync(OTA, 'utf8');
  if (args.includes('--ota')) {
    const out = bumpOta(otaText);
    console.log(`OTA counter → ${out.otaNumber}${dry ? ' (dry run)' : ''}`);
    if (!dry) fs.writeFileSync(OTA, out.ota);
    return;
  }
  // The Expo SDK this build is made with: the installed expo package's major version.
  const sdk = Number(String(require(require.resolve('expo/package.json', { paths: [path.join(ROOT, 'ui')] })).version).split('.')[0]);
  const out = bumpBuild(fs.readFileSync(CONFIG, 'utf8'), otaText, args[0], sdk);
  console.log(`build number → ${out.build} (iOS and Android), OTA counter → 0${dry ? ' (dry run)' : ''}`);
  if (!dry) {
    fs.writeFileSync(CONFIG, out.config);
    fs.writeFileSync(OTA, out.ota);
  }
}

module.exports = { bumpBuild, bumpOta };

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
