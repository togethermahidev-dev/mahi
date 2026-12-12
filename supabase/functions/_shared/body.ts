// The one way server functions read a request body: never more than a set size, so a stranger
// can't make a function buffer and parse a huge body (review 2026-12-12, S-028). Over the cap the
// caller gets a 413 answer to return as it is, before anything is parsed.
import { json } from "./otp.ts";

// Every app call sends a few small fields (email, code, password, mode).
export const MAX_BODY_BYTES = 16 * 1024;

const TOO_LARGE = () => json({ error: "Request too large" }, 413);

// The raw bytes (for webhooks that check a signature over them), or a 413 Response.
export async function readBodyBytes(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | Response> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) {
    await req.body?.cancel().catch(() => {});
    return TOO_LARGE();
  }
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return TOO_LARGE();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// A JSON object body, or a 413 Response. A missing, broken or non-object body reads as {} so
// each function answers with its own "enter a valid …" message, as before.
export async function readJsonBody(
  req: Request,
  max = MAX_BODY_BYTES,
): Promise<Record<string, unknown> | Response> {
  const bytes = await readBodyBytes(req, max);
  if (bytes instanceof Response) return bytes;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
