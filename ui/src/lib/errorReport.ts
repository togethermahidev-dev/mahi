/**
 * Turns anything that went wrong into one clear Sentry report. Pure: no Sentry import, so it is
 * tested in node; `reportError` in `@/lib/sentry` sends what this builds.
 *
 * The title reads "<flow>.<action> failed: <what the server or code said> [code …]" so an issue
 * list says where it broke and why without opening it. Supabase's code, details, hint and HTTP
 * status are lifted out of the error; the original stays attached as `cause` for its stack. A
 * database error is the exception: values a person typed never leave the phone (`withoutValues`).
 */

export type ErrorLevel = 'fatal' | 'error' | 'warning';

export type ErrorKind = 'database' | 'auth' | 'server-function' | 'storage' | 'network' | 'app';

export interface ErrorContext {
  /** The feature, e.g. 'posts', 'auth', 'messages'. */
  flow: string;
  /** What was being done, e.g. 'create', 'signIn', 'loadThread'. */
  action: string;
  /** Ids and inputs that help explain it later. Secrets are removed. */
  extra?: Record<string, unknown>;
  /** Defaults to 'error' ('warning' for a lost connection). */
  level?: ErrorLevel;
}

export interface ErrorReport {
  error: Error;
  level: ErrorLevel;
  tags: Record<string, string>;
  context: Record<string, unknown>;
  fingerprint: string[];
}

const KIND_NAMES: Record<ErrorKind, string> = {
  database: 'DatabaseError',
  auth: 'AuthError',
  'server-function': 'ServerFunctionError',
  storage: 'StorageError',
  network: 'NetworkError',
  app: 'Error',
};

const NETWORK = /network request failed|failed to fetch|network error|timed? ?out|aborted|offline/i;
const SECRET_KEY = /password|token|secret|otp|pin|authorization|cookie/i;

function field(raw: unknown, key: string): string | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const v = (raw as Record<string, unknown>)[key];
  return v === undefined || v === null || v === '' ? undefined : String(v);
}

function rawMessage(raw: unknown): string {
  if (typeof raw === 'string') return raw || 'empty message';
  const m = field(raw, 'message');
  if (m) return m;
  if (raw === null || raw === undefined) return `unknown error (${String(raw)})`;
  try {
    return `unknown error ${JSON.stringify(raw).slice(0, 300)}`;
  } catch {
    return 'unknown error (not readable)';
  }
}

function kindOf(raw: unknown, name: string | undefined, message: string): ErrorKind {
  if (NETWORK.test(message)) return 'network';
  if (name?.startsWith('Postgrest')) return 'database';
  if (name?.startsWith('Auth') || field(raw, '__isAuthError')) return 'auth';
  if (name?.startsWith('Functions')) return 'server-function';
  if (name?.startsWith('Storage') || field(raw, '__isStorageError')) return 'storage';
  if (!(raw instanceof Error) && field(raw, 'code')) return 'database';
  return 'app';
}

/**
 * Postgres puts what a person typed into its messages: a quoted value, a `(key)=(value)` pair or a
 * whole "Failing row contains (…)". None of it goes to Sentry (docs/security.md).
 */
function withoutValues(message: string): string {
  return message
    .replace(/(Failing row contains)[\s\S]*/i, '$1 <v>')
    .replace(/\)=\([\s\S]*\)/g, ')=(<v>)')
    .replace(/"[^"]*"/g, '<v>');
}

/** Ids, numbers and quoted values change per person; strip them so one bug is one issue. */
function groupingKey(message: string): string {
  return withoutValues(message)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\d+/g, '<n>')
    .replace(/'[^']*'/g, '<v>')
    .slice(0, 200);
}

function cleanExtra(extra: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(extra ?? {})) out[k] = SECRET_KEY.test(k) ? '[removed]' : v;
  return out;
}

/** An error re-thrown as `new Error(msg, { cause })` keeps Supabase's fields on the cause. */
function detailSource(raw: unknown): unknown {
  const cause = raw instanceof Error ? (raw as Error & { cause?: unknown }).cause : undefined;
  return cause && typeof cause === 'object' && !field(raw, 'code') ? cause : raw;
}

export function buildErrorReport(raw: unknown, ctx: ErrorContext): ErrorReport {
  const source = detailSource(raw);
  const rawName = source instanceof Error ? source.name : field(source, 'name');
  const kind = kindOf(source, rawName, rawMessage(raw));
  // A database error's message loses its values; its details and hint, and the original error
  // (Sentry sends a cause's message too), are left out. The stack frames are kept below.
  const database = kind === 'database';
  const message = database ? withoutValues(rawMessage(raw)) : rawMessage(raw);
  const code = field(source, 'code');
  const status = field(source, 'status');

  let title = `${ctx.flow}.${ctx.action} failed: ${message}`;
  if (code) title += ` [code ${code}]`;
  if (status) title += ` [HTTP ${status}]`;

  const error = new Error(title, raw instanceof Error && !database ? { cause: raw } : undefined);
  error.name = rawName && rawName !== 'Error' ? rawName : KIND_NAMES[kind];
  if (raw instanceof Error && raw.stack) {
    // Keep the original frames; the first line is replaced by the clearer title.
    error.stack = `${error.name}: ${title}\n${raw.stack.split('\n').slice(1).join('\n')}`;
  }

  const tags: Record<string, string> = { flow: ctx.flow, action: ctx.action, kind };
  if (code) tags.code = code;
  if (status) tags.http_status = status;

  const context: Record<string, unknown> = {
    flow: ctx.flow,
    action: ctx.action,
    original_message: message,
    ...(code && { code }),
    ...(!database && field(source, 'details') && { details: field(source, 'details') }),
    ...(!database && field(source, 'hint') && { hint: field(source, 'hint') }),
    ...(status && { status }),
    ...cleanExtra(ctx.extra),
  };

  return {
    error,
    level: ctx.level ?? (kind === 'network' ? 'warning' : 'error'),
    tags,
    context,
    fingerprint: [ctx.flow, ctx.action, kind, code ?? groupingKey(message)],
  };
}

/** Sentry's environment: the update channel the app listens to, or development on a dev machine. */
export function sentryEnvironment(channel: string | null | undefined, isDev: boolean): string {
  if (isDev || !channel) return 'development';
  return channel;
}

/**
 * Share of sessions recorded for performance: all of them on test lanes (few people, every trace
 * helps), a tenth in the store app so the monthly quota isn't used up by ordinary use.
 */
export function tracesSampleRate(environment: string): number {
  return environment === 'production' ? 0.1 : 1;
}

/** A Sentry breadcrumb, as far as `scrubBreadcrumb` needs it. */
interface Crumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

const NETWORK_CRUMBS = new Set(['fetch', 'xhr', 'http']);
const withoutQuery = (v: unknown) => (typeof v === 'string' ? v.replace(/[?#].*$/, '') : v);

/** One component on a tap's path: its name and file stay, its label or text goes. */
type TouchedComponent = { name?: string; file?: string; label?: string };

function withoutLabels(path: unknown): unknown {
  if (!Array.isArray(path)) return path;
  return path.map((c) => {
    if (!c || typeof c !== 'object') return c;
    const { label: _label, ...rest } = c as TouchedComponent;
    return rest;
  });
}

/** "Pressable (ProfileRow.tsx)" from the first component on the path, or null. */
function componentName(path: unknown): string | null {
  const root = (Array.isArray(path) ? path[0] : undefined) as TouchedComponent | undefined;
  if (!root || typeof root.name !== 'string' || !root.name) return null;
  return typeof root.file === 'string' && root.file ? `${root.name} (${root.file})` : root.name;
}

/**
 * A tap (`touch`) or rage tap (`ui.multiClick`) breadcrumb names what was tapped by its label or
 * the text inside it: a name, an @username, a contact, a message. Only the component and its file
 * are kept (docs/security.md).
 */
function scrubTap<T extends Crumb>(crumb: T): T {
  const data = crumb.data;
  const name = componentName(data?.path);
  const tap = crumb.category === 'touch';
  const message = tap
    ? name
      ? `Touch event within element: ${name}`
      : 'Touch event'
    : (name ?? 'Rage tap');
  if (!data) return { ...crumb, message };
  const out: Record<string, unknown> = { ...data, path: withoutLabels(data.path) };
  if (data.path === undefined) delete out.path;
  const node = data.node as { attributes?: Record<string, unknown> } | undefined;
  if (node && typeof node === 'object' && node.attributes) {
    const { 'sentry-label': _label, ...attributes } = node.attributes;
    out.node = { ...node, attributes };
  }
  return { ...crumb, message, data: out };
}

/**
 * Sentry's `beforeBreadcrumb`: network and navigation breadcrumbs keep the path but lose the
 * query, so what someone searched for or a link's code never reaches a report; tap breadcrumbs
 * keep the component tapped but never its label or text.
 */
export function scrubBreadcrumb<T extends Crumb>(crumb: T): T {
  const { category, data } = crumb;
  if (category === 'touch' || category === 'ui.multiClick') return scrubTap(crumb);
  if (!data || !category) return crumb;
  if (NETWORK_CRUMBS.has(category)) {
    const { 'http.query': _query, 'http.fragment': _fragment, ...rest } = data;
    return { ...crumb, data: { ...rest, url: withoutQuery(rest.url) } };
  }
  if (category === 'navigation') {
    return {
      ...crumb,
      data: { ...data, from: withoutQuery(data.from), to: withoutQuery(data.to) },
    };
  }
  return crumb;
}

/**
 * Sentry's `beforeSend`: every breadcrumb on a report is cleaned again just before it is sent,
 * because breadcrumbs the phone's own layer adds join the report without passing
 * `beforeBreadcrumb`.
 */
export function scrubEvent<T extends { breadcrumbs?: Crumb[] }>(event: T): T {
  if (!event.breadcrumbs) return event;
  return { ...event, breadcrumbs: event.breadcrumbs.map((b) => scrubBreadcrumb(b)) };
}

type Span = { description?: string; data?: Record<string, unknown> };

/**
 * Sentry's `beforeSendTransaction`: performance records keep each request's path but lose the
 * query (search text, codes), as `scrubBreadcrumb` does for breadcrumbs (docs/security.md).
 */
export function scrubTransaction<T extends { spans?: Span[] }>(event: T): T {
  if (!event.spans) return event;
  return {
    ...event,
    spans: event.spans.map((span) => {
      const out: Span = { ...span };
      if (typeof span.description === 'string') {
        out.description = span.description.replace(/\?[^\s]*$|#[^\s]*$/, '');
      }
      if (span.data) {
        const { 'http.query': _q, 'http.fragment': _f, ...rest } = span.data;
        out.data = Object.fromEntries(
          Object.entries(rest).map(([k, v]) => [k, /url/i.test(k) ? withoutQuery(v) : v])
        );
      }
      return out;
    }),
  };
}
