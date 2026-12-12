// Server function errors posted to the maintenance channel in Slack. Every function's top-level
// catch calls reportProblem(name, err) once, beside its log line.
//
// What is posted: the function's name, the kind of error and a short message (200 characters at
// most) with emails, sign-in tokens, keys and long codes taken out, and anything left that looks
// like a web address, domain or email broken up so Slack does not link it. Never a request body,
// header or account detail.
// Limits, per running copy of a function: at most 3 messages per function in 10 minutes and 20 in
// all an hour; what is held back is counted into that function's next message ("and 4 more").
// Off until PROBLEMS_SLACK_URL (a Slack incoming webhook for the maintenance channel) is set as a
// function secret. Never throws and never makes the caller wait: Slack failing is ignored.

export const PROBLEMS_URL_ENV = "PROBLEMS_SLACK_URL";
const PER_FUNCTION = 3;
const PER_FUNCTION_WINDOW_MS = 10 * 60_000;
const ALL = 20;
const ALL_WINDOW_MS = 60 * 60_000;
const MAX_MESSAGE = 200;

const EMAIL = /[^\s@/?#&=:"'(<>]+@[^\s@/?#&=:"')<>]+\.[a-z]{2,}/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const BEARER = /\bBearer\s+\S+/gi;
const KEY = /\b(?:(?:sk|rk|pk)_(?:live|test)_|sb_(?:secret|publishable)_|whsec_|xox[abpr]-)[\w-]+/g;
const PUSH_TOKEN = /\bExp(?:onent|o)PushToken\[[^\]]*\]/g;
const LONG_CODE = /\b[A-Za-z0-9+/_-]{32,}={0,2}/g;
const PG_DETAIL = /\s*\n?\s*DETAIL:[\s\S]*$/;
const PG_KEY = /\bKey \([^)]*\)=\([^)]*\)/g;

/** The error's message with no email, token, key or row detail left in it. */
export function scrubText(text: string): string {
  return text
    .replace(PG_DETAIL, "")
    .replace(PG_KEY, "Key ([removed])")
    .replace(JWT, "[token]")
    .replace(BEARER, "Bearer [token]")
    .replace(PUSH_TOKEN, "[token]")
    .replace(KEY, "[key]")
    .replace(EMAIL, "[email]")
    .replace(LONG_CODE, "[code]");
}

/** Plain text for Slack: no pings or made links, and no address it would turn into a link. */
export function slackPlain(text: string): string {
  return text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/:\/\//g, "[://]")
    .replace(/([A-Za-z0-9])\.([A-Za-z0-9])/g, "$1[.]$2")
    .replace(/@/g, "[@]");
}

/** The kind of error and its short, cleaned message. */
export function describe(error: unknown): { kind: string; message: string } {
  const kind = error instanceof Error ? error.name || "Error" : typeof error;
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  let message = scrubText(raw.replace(/\s+/g, " ").trim());
  if (message.length > MAX_MESSAGE) message = message.slice(0, MAX_MESSAGE - 1) + "…";
  return { kind: kind.replace(/[^\w.-]/g, "").slice(0, 60) || "Error", message };
}

export function problemText(fn: string, error: unknown, heldBack: number): string {
  const { kind, message } = describe(error);
  return `Server function ${slackPlain(fn)} failed.` +
    `\n• Kind: ${slackPlain(kind)}` +
    (message ? `\n• Message: ${slackPlain(message)}` : "") +
    (heldBack > 0 ? `\n• And ${heldBack} more from it since the last message.` : "");
}

type Sender = (url: string, text: string) => Promise<unknown>;

const sendToSlack: Sender = (url, text) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
    signal: AbortSignal.timeout(5_000),
  }).then((res) => res.body?.cancel());

let send: Sender = sendToSlack;
let clock = () => Date.now();
let readUrl = () => Deno.env.get(PROBLEMS_URL_ENV);
const sentAt = new Map<string, number[]>();
const held = new Map<string, number>();
let allSentAt: number[] = [];

/** Tests only: where messages go, the clock and the address; the limits start again. */
export function useProblemSender(
  next: Sender,
  now: () => number = () => Date.now(),
  url: () => string | undefined = () => Deno.env.get(PROBLEMS_URL_ENV),
): void {
  send = next;
  clock = now;
  readUrl = url;
  sentAt.clear();
  held.clear();
  allSentAt = [];
}

/** One server function error: posted to Slack within the limits. Never throws. */
export function reportProblem(fn: string, error: unknown): void {
  try {
    const url = readUrl();
    if (!url || !url.startsWith("https://hooks.slack.com/")) return;
    const now = clock();
    const mine = (sentAt.get(fn) ?? []).filter((t) => now - t < PER_FUNCTION_WINDOW_MS);
    allSentAt = allSentAt.filter((t) => now - t < ALL_WINDOW_MS);
    if (mine.length >= PER_FUNCTION || allSentAt.length >= ALL) {
      sentAt.set(fn, mine);
      held.set(fn, (held.get(fn) ?? 0) + 1);
      return;
    }
    const text = problemText(fn, error, held.get(fn) ?? 0);
    held.delete(fn);
    mine.push(now);
    sentAt.set(fn, mine);
    allSentAt.push(now);
    const sending = send(url, text).catch(() => {});
    (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(sending);
  } catch {
    // Reporting a problem never becomes one.
  }
}
