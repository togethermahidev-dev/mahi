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
