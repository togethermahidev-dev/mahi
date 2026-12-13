// Run: pnpm test:staff (node's own test runner; no packages needed).
// Owner, 2026-12-13: the staff portal is hosted on Vercel. A project made from the command line has
// no framework set and defaults to a newer Node than the app uses, so both are pinned here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('the host builds the portal as a Next.js app', () => {
  assert.equal(read('../vercel.json').framework, 'nextjs');
});

test('the portal runs on Node 22, like the rest of the project', () => {
  assert.equal(read('../package.json').engines?.node, '22.x');
});

// The portal is built on the Mac and uploaded ready-built. Next copies the local settings files
// (.env.local and friends) into every server function it builds, so without this rule the upload
// would carry this Mac's keys to the host. The host gets its settings from its own panel instead.
test('local settings files never go into the uploaded server functions', async () => {
  const { default: config } = await import('../next.config.ts');
  const excludes = Object.values(config.outputFileTracingExcludes ?? {}).flat();
  assert.ok(config.outputFileTracingExcludes?.['*'], 'the rule must cover every page and the server itself');
  assert.ok(excludes.includes('**/.env*'), 'settings files must be left out');
});
