/**
 * Nothing secret ships in the app (docs/security.md, Secrets; S-072). Every `EXPO_PUBLIC_*`
 * variable the code reads is built into the app for anyone to read, so the names allowed are
 * listed here and a new one fails until it is added on purpose. And every tracked file under ui/
 * is scanned for key-shaped text on each run; a finding prints only `file:line rule`, never the
 * value.
 */
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';

const UI = join(__dirname, '..', '..', '..');

/** Public by design: addresses, public keys and ids that are safe in an app anyone can unpack. */
const ALLOWED_PUBLIC_NAMES = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'EXPO_PUBLIC_POSTHOG_API_KEY',
  'EXPO_PUBLIC_POSTHOG_HOST',
  'EXPO_PUBLIC_SENTRY_DSN',
  'EXPO_PUBLIC_REVENUECAT_IOS_KEY',
  'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY',
  'EXPO_PUBLIC_META_APP_ID',
  'EXPO_PUBLIC_APP_ENV',
];

/** Key-shaped text, by rule name. Never printed: a finding says only where and which rule. */
const KEY_RULES: [string, RegExp][] = [
  ['database secret key', /sb_secret_[A-Za-z0-9_-]{8,}/],
  ['signed token (JWT)', /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}/],
  // Mixed case and a digit: a random key, not a snake_case name that starts with re_.
  [
    'email service key',
    /\bre_(?=[A-Za-z0-9_]*[0-9])(?=[A-Za-z0-9_]*[A-Z])[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/,
  ],
  ['chat webhook address', /https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/\S{8,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['crash reporting token', /sntry[su]_[A-Za-z0-9+/=_-]{20,}/],
  ['analytics personal key', /\bphx_[A-Za-z0-9]{20,}/],
  ['payments secret key', /\b[sr]k_live_[A-Za-z0-9]{10,}/],
];

/** File names that hold keys or settings, never tracked (only .env.example is allowed). */
const KEY_FILE = /\.(p8|p12|pem|key|keystore|jks|mobileprovision)$/i;
const isSettingsFile = (path: string) => {
  const name = path.split('/').pop() ?? '';
  return /^\.env/.test(name) && name !== '.env.example';
};

const BINARY = /\.(png|jpe?g|gif|webp|ttf|otf|mp4|mov|wav|mp3|zip|jar)$/i;

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: UI, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
}

function textOf(path: string): string | null {
  if (BINARY.test(path)) return null;
  const text = readFileSync(join(UI, path), 'utf8');
  return text.includes('\0') ? null : text;
}

/** `file:line rule` for each key-shaped line of the given files. */
function keyFindings(files: { path: string; text: string }[]): string[] {
  const found: string[] = [];
  for (const { path, text } of files) {
    text.split('\n').forEach((line, i) => {
      for (const [rule, re] of KEY_RULES) if (re.test(line)) found.push(`${path}:${i + 1} ${rule}`);
    });
  }
  return found;
}

/** The `EXPO_PUBLIC_*` names a file's code reads (comment lines left out). */
function publicNames(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    for (const m of line.matchAll(/process\.env\.(EXPO_PUBLIC_\w+)/g)) names.push(m[1]);
    for (const m of line.matchAll(/process\.env\[\s*['"`](EXPO_PUBLIC_\w+)['"`]\s*\]/g)) {
      names.push(m[1]);
    }
    // A name set in a build profile or settings file ("EXPO_PUBLIC_X": …).
    for (const m of line.matchAll(/["'](EXPO_PUBLIC_\w+)["']\s*:/g)) names.push(m[1]);
  }
  return names;
}

describe('the scanner itself', () => {
  // Short made-up values, put together at run time so this file's own text passes the scan below.
  const planted = [
    ['sb', 'secret', 'abcdefghijklmnop'].join('_'),
    ['eyJhbGciOiJI', 'eyJzdWIiOiIx'].join('.'),
    ['re', 'Ab12Cd', 'EfGh5678IjKl9012'].join('_'),
    ['https://hooks', 'slack.com/services/T000/B000/XXXXXXXX'].join('.'),
    ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' '),
  ];

  it('catches each kind of key and says only where it is', () => {
    const found = keyFindings(planted.map((text, i) => ({ path: `f${i}.ts`, text })));
    expect(found).toEqual([
      'f0.ts:1 database secret key',
      'f1.ts:1 signed token (JWT)',
      'f2.ts:1 email service key',
      'f3.ts:1 chat webhook address',
      'f4.ts:1 private key',
    ]);
    for (const line of found) for (const key of planted) expect(line).not.toContain(key);
  });

  it('leaves ordinary code alone: snake_case names, public keys, comments about keys', () => {
    const ordinary = [
      'const re_render_after_dismissal = 1;',
      "posthogKey: 'phc_publicProjectKey123',",
      '// The service role key stays on the server; sb_secret_ keys never ship.',
    ].join('\n');
    expect(keyFindings([{ path: 'ok.ts', text: ordinary }])).toEqual([]);
  });

  it('reads the public names a file uses, skipping comments', () => {
    // The prefix is put together at run time, so the scan of this file below finds no names here.
    const P = ['EXPO', 'PUBLIC'].join('_');
    const code = [
      ` * written as \`process.env.${P}_X\` with dot notation`,
      `  url: required('${P}_SUPABASE_URL', process.env.${P}_SUPABASE_URL),`,
      `  key: process.env['${P}_SERVICE_ROLE_KEY'],`,
      `  "env": { "${P}_STRIPE_SECRET": "x" }`,
    ].join('\n');
    expect(publicNames(code)).toEqual([
      `${P}_SUPABASE_URL`,
      `${P}_SERVICE_ROLE_KEY`,
      `${P}_STRIPE_SECRET`,
    ]);
  });
});

describe('the app as tracked in git', () => {
  const paths = trackedFiles();
  const files = paths.flatMap((path) => {
    const text = textOf(path);
    return text === null ? [] : [{ path, text }];
  });

  it('is read in full (the list of tracked files is not empty)', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(paths).toContain('src/lib/env.ts');
  });

  it('reads only the public variables on the allowed list', () => {
    const used = new Set(files.flatMap((f) => publicNames(f.text)));
    const notAllowed = [...used].filter((n) => !ALLOWED_PUBLIC_NAMES.includes(n));
    expect(notAllowed).toEqual([]);
    // The list is the one in src/lib/env.ts, where every public variable is read.
    expect([...used].sort()).toEqual([...ALLOWED_PUBLIC_NAMES].sort());
  });

  it('holds no key-shaped text in any tracked file', () => {
    expect(keyFindings(files)).toEqual([]);
  });

  it('tracks no key or settings files (only .env.example)', () => {
    expect(paths.filter((p) => KEY_FILE.test(p) || isSettingsFile(p))).toEqual([]);
  });
});
