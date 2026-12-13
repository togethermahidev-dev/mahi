// Invite and post links on togethermahi.com: the Apple file that lets them open the app, the
// Netlify rules that serve it and the fallback pages, and the pages' plain logic.
// Run: pnpm --filter ./web test   (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  APP_STORE_ID,
  appClipBanner,
  appInviteLink,
  appPostLink,
  appProfileLink,
  inviteFromPath,
  inviteHeadline,
  inviteLine,
  invitePreviewRequest,
  parseInvitePreview,
  pageOpenedEvent,
  postIdFromPath,
  profileFromPath,
  storeFor,
  webInviteLink,
} from '../app/_lib/links.ts';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const TOKEN = '0123456789abcdef0123456789abcdef';

// Every page's headers, the same on Netlify and Vercel. The content policy lets the pages load
// only the site's own files (the font is served from the site too) and call only the two outside
// addresses they use: the database (invite preview) and the analytics counter (page opens). Inline
// scripts and styles stay allowed because the static build writes its page data inline.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://pzepodsppqtvptzmwxzs.supabase.co https://eu.i.posthog.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');
const PAGE_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': CSP,
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

test('the content policy allows every outside address the pages call, and nothing else', () => {
  const links = read('../app/_lib/links.ts');
  const outside = [...links.matchAll(/const (?:SUPABASE_URL|POSTHOG_HOST) = '([^']+)'/g)].map((m) => m[1]);
  assert.equal(outside.length, 2);
  const connect = CSP.split('; ').find((d) => d.startsWith('connect-src')).split(' ').slice(1);
  assert.deepEqual(connect, ["'self'", ...outside]);
  // Nothing loads scripts, styles, fonts or pictures from elsewhere.
  for (const d of ['script-src', 'style-src', 'img-src', 'font-src']) {
    assert.ok(!/https?:/.test(CSP.split('; ').find((x) => x.startsWith(d))), d);
  }
});

test('the Apple file lets invite, post and profile links open the app', () => {
  const aasa = JSON.parse(read('../public/.well-known/apple-app-site-association'));
  const team = JSON.parse(read('../../ui/eas.json')).submit.production.ios.appleTeamId;
  // The app's own id (the widget extension has its own `com.mahi.app.widgets` line too).
  const bundle = /^\s{4}bundleIdentifier:\s*'([^']+)'/m.exec(read('../../ui/app.config.js'))[1];
  const appID = `${team}.${bundle}`;

  assert.deepEqual(aasa.applinks.apps, []);
  assert.equal(aasa.applinks.details.length, 1);
  const [detail] = aasa.applinks.details;
  // iOS 13 and later read appIDs + components; older iOS reads appID + paths.
  assert.deepEqual(detail.appIDs, [appID]);
  assert.equal(detail.appID, appID);
  assert.deepEqual(
    detail.components.map((c) => c['/']),
    ['/i/*', '/p/*', '/u/*']
  );
  assert.deepEqual(detail.paths, ['/i/*', '/p/*', '/u/*']);
});

test('the Apple file names the App Clip, so invite links can open it', () => {
  const aasa = JSON.parse(read('../public/.well-known/apple-app-site-association'));
  const team = JSON.parse(read('../../ui/eas.json')).submit.production.ios.appleTeamId;
  const clip = /bundleIdentifier:\s*'([^']+)'/.exec(
    read('../../ui/clip/MahiClip/expo-target.config.js')
  )[1];
  assert.equal(clip, 'com.mahi.app.Clip');
  assert.deepEqual(aasa.appclips, { apps: [`${team}.${clip}`] });
});

test('the App Clip banner waits for a real App Store id, never a made-up one', () => {
  assert.equal(appClipBanner(null), null);
  assert.equal(
    appClipBanner('1234567890'),
    'app-id=1234567890, app-clip-bundle-id=com.mahi.app.Clip, app-clip-display=card'
  );
  // No listing yet (web/DEPLOY.md has the to-do): no banner.
  assert.equal(APP_STORE_ID, null);
});

test('Netlify serves the Apple file as JSON and the link pages for every token', () => {
  const toml = read('../../netlify.toml');
  assert.match(
    toml,
    /\[\[headers\]\]\s*for = "\/\.well-known\/apple-app-site-association"\s*\[headers\.values\]\s*Content-Type = "application\/json"/
  );
  assert.match(
    toml,
    /\[\[redirects\]\]\s*from = "\/i\/\*"\s*to = "\/i\/index\.html"\s*status = 200/
  );
  assert.match(
    toml,
    /\[\[redirects\]\]\s*from = "\/p\/\*"\s*to = "\/p\/index\.html"\s*status = 200/
  );
  assert.match(
    toml,
    /\[\[redirects\]\]\s*from = "\/u\/\*"\s*to = "\/u\/index\.html"\s*status = 200/
  );
  assert.match(
    toml,
    /\[\[headers\]\]\s*for = "\/\.well-known\/assetlinks\.json"\s*\[headers\.values\]\s*Content-Type = "application\/json"/
  );
  // Apple and Android read these files without following a redirect: nothing may move them.
  assert.doesNotMatch(toml, /from = "\/\.well-known/);
});

// Owner, 2026-12-13: the website also goes on Vercel, with exactly the rules Netlify has.
test('Vercel serves the site with the same headers and link pages as Netlify', () => {
  const config = JSON.parse(read('../vercel.json'));
  // A project made from the command line has no framework set; without this only public/ is served.
  assert.equal(config.framework, 'nextjs');
  const headersFor = (source) =>
    Object.fromEntries(
      (config.headers.find((h) => h.source === source)?.headers ?? []).map((h) => [h.key, h.value])
    );
  assert.deepEqual(headersFor('/.well-known/apple-app-site-association'), {
    'Content-Type': 'application/json',
  });
  assert.deepEqual(headersFor('/.well-known/assetlinks.json'), { 'Content-Type': 'application/json' });
  assert.deepEqual(headersFor('/(.*)'), PAGE_HEADERS);
  assert.deepEqual(config.rewrites, [
    { source: '/i/:path*', destination: '/i/index.html' },
    { source: '/p/:path*', destination: '/p/index.html' },
    { source: '/u/:path*', destination: '/u/index.html' },
  ]);
  // Apple and Android read the link files without following a redirect: nothing may move them.
  assert.equal(config.redirects, undefined);
  assert.ok(!JSON.stringify(config.rewrites).includes('.well-known'));
});

// The invite links' preview picture (web/app/i/opengraph-image.tsx) is built as a file with no
// extension. With nosniff on every page, a chat would refuse it unless it is served as a PNG.
test('both hosts serve the invite preview picture as a PNG', () => {
  const toml = read('../../netlify.toml');
  assert.match(
    toml,
    /\[\[headers\]\]\s*for = "\/i\/opengraph-image"\s*\[headers\.values\]\s*Content-Type = "image\/png"/
  );
  const config = JSON.parse(read('../vercel.json'));
  const rule = config.headers.find((h) => h.source === '/i/opengraph-image');
  assert.deepEqual(rule?.headers, [{ key: 'Content-Type', value: 'image/png' }]);
});

test('the Android app’s link paths match the Apple file', () => {
  const config = read('../../ui/app.config.js');
  for (const host of ['togethermahi.com', 'www.togethermahi.com']) {
    for (const prefix of ['/i/', '/p/', '/u/']) {
      assert.ok(
        config.includes(`{ scheme: 'https', host: '${host}', pathPrefix: '${prefix}' }`),
        `${host}${prefix} in the Android intent filter`
      );
    }
  }
});

test('every page tells browsers to use https only, and not to sniff, frame or leak it', () => {
  const toml = read('../../netlify.toml');
  const block =
    /\[\[headers\]\]\s*for = "\/\*"\s*\[headers\.values\]\s*((?:\s*[\w-]+ = "[^"]*"\s*)+)/.exec(
      toml
    );
  assert.ok(block, 'a [[headers]] block for "/*"');
  const values = Object.fromEntries(
    [...block[1].matchAll(/([\w-]+) = "([^"]*)"/g)].map(([, k, v]) => [k, v])
  );
  assert.deepEqual(values, PAGE_HEADERS);
  // The catch-all never sets a Content-Type, so the Apple file keeps its own.
  assert.equal(values['Content-Type'], undefined);
});

test('an invite link gives its token or code, like the app reads it', () => {
  assert.equal(inviteFromPath(`/i/${TOKEN}`), TOKEN);
  assert.equal(inviteFromPath(`/i/${TOKEN.toUpperCase()}/`), TOKEN);
  assert.equal(inviteFromPath('/i/ab3-d4f/'), 'AB3D4F');
  assert.equal(inviteFromPath('/i/'), null);
  assert.equal(inviteFromPath('/i/not-a-token'), null);
  assert.equal(inviteFromPath('/p/abc'), null);
});

test('an invite link with the sender’s username in front gives its code', () => {
  assert.equal(inviteFromPath('/i/joe/K7M2QX'), 'K7M2QX');
  assert.equal(inviteFromPath('/i/joe.smith/k7m2qx/'), 'K7M2QX');
  assert.equal(inviteFromPath('/i/joe/K7M2QX/more'), null);
});

test('a post link gives its post id', () => {
  assert.equal(
    postIdFromPath('/p/6f1c2d3e-0000-4000-8000-000000000001/'),
    '6f1c2d3e-0000-4000-8000-000000000001'
  );
  assert.equal(postIdFromPath('/p/'), null);
  assert.equal(postIdFromPath('/i/abc'), null);
});

test('links back into the app and to share', () => {
  assert.equal(appInviteLink(TOKEN), `mahi://i/${TOKEN}`);
  assert.equal(webInviteLink(TOKEN), `https://togethermahi.com/i/${TOKEN}`);
  assert.equal(appPostLink('a b'), 'mahi://p/a%20b');
});

test('who sent the invite, or a friend when that cannot be read', () => {
  assert.equal(
    inviteHeadline({ username: 'sam', display_name: 'Sam', open: true }),
    '@sam invited you to Mahi'
  );
  assert.equal(inviteHeadline(null), 'A friend invited you to Mahi');
});

// Usability walkthrough 2026-10-07: a link with a tag behind it says so, and the 60 hours.
test('a tag link says who tagged you and what to do; a friend link says you will follow each other', () => {
  const tagged = { username: 'sam', display_name: 'Sam', open: true, tag: true };
  assert.equal(inviteHeadline(tagged), '@sam tagged you on Mahi');
  assert.equal(
    inviteLine(tagged),
    'Join and you’ll have 60 hours to post any workout back. You’ll follow each other and keep each other going.'
  );
  const mate = { username: 'sam', display_name: 'Sam', open: true, tag: false };
  assert.equal(inviteHeadline(mate), '@sam invited you to Mahi');
  assert.equal(inviteLine(mate), 'When you join, you’ll automatically follow each other.');
  // An older server sends no tag: as before.
  assert.equal(
    inviteHeadline({ username: 'sam', display_name: null, open: true }),
    '@sam invited you to Mahi'
  );
  assert.equal(inviteLine(null), 'When you join, you’ll automatically follow each other.');
  // A used or ended link: no 60 hours to promise.
  assert.equal(inviteHeadline({ ...tagged, open: false }), '@sam invited you to Mahi');
});

test('the invite preview is a signed-out read of get_invite_preview', () => {
  const { url, init } = invitePreviewRequest(TOKEN);
  assert.equal(url, 'https://pzepodsppqtvptzmwxzs.supabase.co/rest/v1/rpc/get_invite_preview');
  assert.equal(init.method, 'POST');
  assert.equal(JSON.parse(init.body).p_token, TOKEN);
  assert.match(init.headers.apikey, /^sb_publishable_/);
  assert.equal(init.headers.Authorization, undefined);
});

test('the store button follows the phone', () => {
  assert.equal(storeFor('Mozilla/5.0 (Linux; Android 14)').name, 'Google Play');
  assert.equal(
    storeFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)').name,
    'the App Store'
  );
  assert.equal(storeFor('').name, 'the App Store');
});

test('an opened link page is counted in PostHog without a person or the token', () => {
  const { url, init } = pageOpenedEvent(
    'invite',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)',
    'id-1'
  );
  assert.equal(url, 'https://eu.i.posthog.com/i/v0/e/');
  assert.equal(init.method, 'POST');
  const body = JSON.parse(init.body);
  assert.equal(body.api_key.startsWith('phc_'), true);
  assert.equal(body.event, 'invite_page_opened');
  assert.equal(body.distinct_id, 'id-1');
  assert.deepEqual(body.properties, { platform: 'ios', $process_person_profile: false });
  assert.equal(init.body.includes(TOKEN), false);
  assert.equal(
    JSON.parse(pageOpenedEvent('post', 'Android', 'x').init.body).event,
    'post_page_opened'
  );
});

// The page read get_invite_preview and dropped `tag`, so a tag link always said "invited you"
// (found 2026-10-07 while building the App Clip).
test('the page keeps whether a tag comes with the link', () => {
  assert.deepEqual(
    parseInvitePreview({ username: 'sam', display_name: 'Sam', open: true, tag: true }),
    { username: 'sam', display_name: 'Sam', open: true, tag: true }
  );
  assert.equal(
    inviteHeadline(
      parseInvitePreview({ username: 'sam', display_name: null, open: true, tag: true })
    ),
    '@sam tagged you on Mahi'
  );
  assert.equal(parseInvitePreview({ username: 'sam', open: true }).tag, undefined);
  assert.equal(parseInvitePreview(null), null);
  assert.equal(parseInvitePreview({ display_name: 'x' }), null);
});

test('a profile link gives its username, like the app reads it', () => {
  assert.equal(profileFromPath('/u/sam'), 'sam');
  assert.equal(profileFromPath('/u/Joe.Smith/'), 'joe.smith');
  assert.equal(profileFromPath('/u/%40sam'), 'sam');
  assert.equal(profileFromPath('/u/'), null);
  assert.equal(profileFromPath('/u/a%20b'), null);
  assert.equal(profileFromPath('/u/%3Cscript%3E'), null);
  assert.equal(profileFromPath('/u/sam/posts'), null);
  assert.equal(profileFromPath(`/u/${'a'.repeat(31)}`), null);
  assert.equal(profileFromPath('/p/sam'), null);
});

test('a profile link opens the app with the same username', () => {
  assert.equal(appProfileLink('joe.smith'), 'mahi://u/joe.smith');
});

test('the profile page reads nothing about the person: only the link itself', () => {
  const page = read('../app/u/ProfileLanding.tsx');
  assert.doesNotMatch(page, /fetch\(|supabase|rpc\//i);
  assert.match(read('../app/u/page.tsx'), /robots: \{ index: false, follow: false \}/);
});
