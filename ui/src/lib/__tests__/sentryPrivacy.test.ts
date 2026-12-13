/**
 * What a crash report may carry (docs/security.md): no text from the screen, no typed searches.
 * Taps are recorded by component only, the phone's own request breadcrumbs are off (they never
 * pass through the app's cleaner), and every report is cleaned again just before it is sent.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { initSentry } from '@/lib/sentry';

const init = jest.fn();
jest.mock('@sentry/react-native', () => ({ init: (o: unknown) => init(o) }));
jest.mock('expo-updates', () => ({ channel: 'preview', updateId: 'u', runtimeVersion: '1.0.0' }));
jest.mock('@/lib/env', () => ({ env: { sentryDsn: 'https://k@o.ingest.sentry.io/1' } }));
jest.mock('@/constants/ota', () => ({ OTA_NUMBER: 1 }));

// Read when Sentry starts, not when the file loads: an installed app.
(globalThis as { __DEV__?: boolean }).__DEV__ = false;

type Options = {
  enableNetworkBreadcrumbs?: boolean;
  beforeBreadcrumb?: (c: unknown) => unknown;
  beforeSend?: (e: unknown, hint: unknown) => unknown;
};

function options(): Options {
  init.mockClear();
  initSentry();
  return init.mock.calls[0][0] as Options;
}

it("turns off the phone's own request breadcrumbs, which the app can't clean", () => {
  expect(options().enableNetworkBreadcrumbs).toBe(false);
});

it('cleans every report just before it is sent', () => {
  const event = {
    breadcrumbs: [
      { category: 'touch', message: 'Touch event within element: @sam_k', data: { path: [] } },
      { category: 'http', data: { url: 'https://x.supabase.co/rest/v1/profiles?q=sam' } },
    ],
  };
  const sent = options().beforeSend?.(event, {});
  expect(sent).toBeDefined();
  expect(JSON.stringify(sent)).not.toContain('sam');
});

it('cleans each tap breadcrumb as it is recorded', () => {
  const crumb = { category: 'touch', message: 'Touch event within element: Jo', data: {} };
  expect(JSON.stringify(options().beforeBreadcrumb?.(crumb))).not.toContain('Jo');
});

it('records taps without reading the text inside what was tapped', () => {
  const index = readFileSync(join(__dirname, '..', '..', '..', 'index.ts'), 'utf8');
  expect(index).toMatch(
    /Sentry\.wrap\(App,\s*\{\s*touchEventBoundaryProps:\s*\{\s*extractTextFromChildren:\s*false\s*\}\s*\}\)/
  );
});
