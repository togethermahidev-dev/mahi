// Error reporting for the staff portal, server side only (instrumentation.ts). The browser never
// talks to the error service, so the content policy keeps connect-src 'self'.
// Off until SENTRY_DSN is set on the host. Sends errors only: no performance tracing, no personal
// data, and every report is cleaned first: emails, tokens, keys and long codes are taken out of
// the text, and the request keeps only its page address (no query) and method — never headers,
// cookies, body, the staff member, breadcrumbs or extra data.
// Pure, so it can be tested with node's own runner: lib/errorReport.test.ts.

type Env = Record<string, string | undefined>;

type ReportEvent = {
  message?: string;
  exception?: { values?: { type?: string; value?: string; [k: string]: unknown }[] };
  request?: { url?: string; method?: string; [k: string]: unknown };
  user?: unknown;
  breadcrumbs?: unknown;
  extra?: unknown;
  contexts?: unknown;
  [k: string]: unknown;
};

const EMAIL = /[^\s@/?#&=:"'(<>]+@[^\s@/?#&=:"')<>]+\.[a-z]{2,}/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const BEARER = /\bBearer\s+\S+/gi;
const KEY = /\b(?:(?:sk|rk|pk)_(?:live|test)_|sb_(?:secret|publishable)_|whsec_|xox[abpr]-)[\w-]+/g;
const LONG_CODE = /\b[A-Za-z0-9+/_-]{32,}={0,2}/g;

/** Text with no email, token, key or long code left in it. */
export function scrubText(text: string): string {
  return text
    .replace(JWT, '[token]')
    .replace(BEARER, 'Bearer [token]')
    .replace(KEY, '[key]')
    .replace(EMAIL, '[email]')
    .replace(LONG_CODE, '[code]');
}

function pageOnly(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const cut = url.split(/[?#]/)[0];
  return scrubText(cut);
}

/** A report with only the error and the page left in it. */
export function scrubEvent<E extends ReportEvent>(event: E): E {
  const out: ReportEvent = { ...event };
  if (typeof out.message === 'string') out.message = scrubText(out.message);
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((v) =>
        typeof v.value === 'string' ? { ...v, value: scrubText(v.value) } : v
      ),
    };
  }
  if (out.request) {
    const req: { url?: string; method?: string } = {};
    const url = pageOnly(out.request.url);
    if (url) req.url = url;
    if (out.request.method) req.method = out.request.method;
    out.request = req;
  }
  delete out.user;
  delete out.breadcrumbs;
  delete out.extra;
  return out as E;
}

/** The settings to start error reporting with, or null while SENTRY_DSN is not set. */
export function errorReportOptions(env: Env) {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return null;
  return {
    dsn,
    environment: `staff-${env.NODE_ENV ?? 'development'}`,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: <E extends ReportEvent>(event: E) => scrubEvent(event),
  };
}
