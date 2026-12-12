// Lets Mahi ask whether Snapchat and Instagram are on the phone, for the invite buttons (switch
// `social-invites`, decision #252; rules in ui/src/lib/socialInvite.ts):
// - iPhone: `instagram-stories` (Instagram's story composer) and `snapchat` in
//   LSApplicationQueriesSchemes, added to whatever is there already.
// - Android: Instagram and Snapchat in the manifest's <queries>, plus the `snapchat` scheme, so
//   the share aimed at Instagram resolves and `snapchat://` can be checked.
const { withAndroidManifest, withInfoPlist } = require('expo/config-plugins');

const IOS_SCHEMES = ['instagram-stories', 'snapchat'];
const ANDROID_PACKAGES = ['com.instagram.android', 'com.snapchat.android'];
const ANDROID_SCHEMES = ['snapchat'];

function withSchemes(config) {
  return withInfoPlist(config, (cfg) => {
    const now = cfg.modResults.LSApplicationQueriesSchemes ?? [];
    cfg.modResults.LSApplicationQueriesSchemes = [
      ...now,
      ...IOS_SCHEMES.filter((s) => !now.includes(s)),
    ];
    return cfg;
  });
}

function withQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.queries = manifest.queries ?? [];
    const queries = manifest.queries;
    const has = (pkg) =>
      queries.some((q) => (q.package ?? []).some((p) => p.$?.['android:name'] === pkg));
    const packages = ANDROID_PACKAGES.filter((pkg) => !has(pkg)).map((pkg) => ({
      $: { 'android:name': pkg },
    }));
    const intents = ANDROID_SCHEMES.map((scheme) => ({
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      data: [{ $: { 'android:scheme': scheme } }],
    }));
    queries.push({ package: packages, intent: intents });
    return cfg;
  });
}

module.exports = function withMahiSocialShare(config) {
  return withQueries(withSchemes(config));
};
