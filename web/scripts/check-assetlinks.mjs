// Fails while web/public/.well-known/assetlinks.json still has a placeholder fingerprint, or is
// otherwise not what Android needs to open invite, post and profile links in the Mahi app.
//
// The owner fills in the two SHA-256 certificate fingerprints, written as 32 upper-case hex pairs
// joined by colons (AB:CD:…):
//   REPLACE_WITH_EAS_UPLOAD_KEY_SHA256        — `eas credentials -p android` (run in ui/), the
//                                               build's keystore: preview and internal builds.
//   REPLACE_WITH_PLAY_APP_SIGNING_KEY_SHA256  — Play Console → Test and release → App integrity →
//                                               App signing key certificate: builds from Google Play.
// Then the website is deployed (web/DEPLOY.md).
//
// Run: pnpm --filter ./web check-assetlinks   (tests: scripts/assetlinks.test.mjs)

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The Android package. ui/app.config.js sets no `android.package` yet (Android has not been built),
 * so this is the iPhone bundle id, which Expo would be told to use too. A test checks it against
 * app.config.js once a package is set there.
 */
export const ANDROID_PACKAGE = 'com.mahi.app';

const RELATION = 'delegate_permission/common.handle_all_urls';
const FINGERPRINT = /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/;

/** What is wrong with the file, one line each; empty when Android can use it. */
export function assetLinksProblems(links) {
  if (!Array.isArray(links) || links.length === 0) return ['the file must be a list of statements'];
  const problems = [];
  for (const [i, s] of links.entries()) {
    const at = `statement ${i + 1}`;
    if (!Array.isArray(s?.relation) || !s.relation.includes(RELATION)) {
      problems.push(`${at}: relation must include ${RELATION}`);
    }
    const t = s?.target ?? {};
    if (t.namespace !== 'android_app' || t.package_name !== ANDROID_PACKAGE) {
      problems.push(`${at}: target must be android_app ${ANDROID_PACKAGE}`);
    }
    const prints = t.sha256_cert_fingerprints;
    if (!Array.isArray(prints) || prints.length === 0) {
      problems.push(`${at}: no fingerprints`);
      continue;
    }
    for (const p of prints) {
      if (!FINGERPRINT.test(String(p))) {
        problems.push(`${at}: ${p} is not a SHA-256 fingerprint (AB:CD:… upper case, 32 pairs)`);
      }
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = fileURLToPath(new URL('../public/.well-known/assetlinks.json', import.meta.url));
  const problems = assetLinksProblems(JSON.parse(readFileSync(path, 'utf8')));
  if (problems.length) {
    console.error(`assetlinks.json is not ready:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log('assetlinks.json is ready.');
}
