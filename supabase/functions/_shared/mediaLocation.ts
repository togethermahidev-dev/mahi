// Location is taken out of every uploaded photo and video on the server (review 2026-12-12,
// lesson S-040). The app already saves photos as fresh JPEGs with no location, but a changed app
// could upload anything, so the server never trusts that.
//
// Byte-level, never re-encoded:
//   JPEG  drops APP1 (Exif, XMP), APP13 (IPTC) and the APP2 multi-picture index, and anything
//         after the end of the picture (the extra pictures that index pointed at).
//   PNG   drops eXIf and every text chunk (tEXt, zTXt, iTXt; XMP lives there), and anything after IEND.
//   WebP  drops the EXIF and XMP chunks and clears their flags (avatars may be WebP).
//   MP4 / MOV  blanks, in place, the value of every location atom: ©xyz, loci, XMP_ and XMP uuid
//         boxes, and the meta/keys items named "…location…" (com.apple.quicktime.location.ISO6709
//         and friends). Only values are overwritten with zeros, so every size and offset stays
//         valid and the video plays as before. The input buffer is changed in place (no copy of a
//         50 MB video).
// HEIC/HEIF/AVIF and anything unrecognised is refused: the function removes it. The app never
// uploads them (the buckets take JPEG, PNG, WebP, MOV and MP4 only), so only a changed app meets this.
// A second pass over a cleaned file changes nothing, so saving it back can't start another round.

export const BUCKETS = ["posts", "avatars"] as const;
// The posts bucket's own limit (20261002100000_video_posts); avatars are capped lower (5 MB).
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

export type MediaKind = "jpeg" | "png" | "webp" | "video" | "heif" | "unknown";
export type StripResult =
  | { kind: "jpeg" | "png" | "webp" | "video"; changed: boolean; bytes: Uint8Array }
  | { kind: "refuse"; reason: string };

// One character per byte (TextDecoder's "latin1" is really windows-1252, which remaps 0x80-0x9f).
const str = (b: Uint8Array, at: number, n: number) => {
  let s = "";
  for (let k = at; k < Math.min(at + n, b.length); k++) s += String.fromCharCode(b[k]);
  return s;
};
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u32le = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1", "avif", "avis"]);
const VIDEO_TOP_BOXES = new Set(["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"]);

export function sniff(b: Uint8Array): MediaKind {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && str(b, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (b.length >= 12 && str(b, 0, 4) === "RIFF" && str(b, 8, 4) === "WEBP") return "webp";
  if (b.length >= 8 && VIDEO_TOP_BOXES.has(str(b, 4, 4))) {
    if (str(b, 4, 4) === "ftyp") {
      const size = Math.min(u32be(b, 0), b.length);
      for (let at = 8; at + 4 <= size; at += 4) {
        if (at === 12) continue; // minor version
        if (HEIF_BRANDS.has(str(b, at, 4))) return "heif";
      }
    }
    return "video";
  }
  return "unknown";
}

export function stripLocation(b: Uint8Array): StripResult {
  const kind = sniff(b);
  try {
    switch (kind) {
      case "jpeg":
        return { kind, ...stripJpeg(b) };
      case "png":
        return { kind, ...stripPng(b) };
      case "webp":
        return { kind, ...stripWebp(b) };
      case "video":
        return { kind, ...stripVideo(b) };
      default:
        return { kind: "refuse", reason: kind === "heif" ? "heif" : "unknown format" };
    }
  } catch (e) {
    return { kind: "refuse", reason: `unreadable ${kind}: ${e instanceof Error ? e.message : e}` };
  }
}

type Stripped = { changed: boolean; bytes: Uint8Array };

function join(b: Uint8Array, keep: [number, number][]): Uint8Array {
  const out = new Uint8Array(keep.reduce((n, [s, e]) => n + e - s, 0));
  let at = 0;
  for (const [s, e] of keep) {
    out.set(b.subarray(s, e), at);
    at += e - s;
  }
  return out;
}

// JPEG -----------------------------------------------------------------------------------------
function stripJpeg(b: Uint8Array): Stripped {
  const keep: [number, number][] = [[0, 2]];
  let changed = false;
  let i = 2;
  let inScan = false;
  while (i < b.length) {
    if (inScan) {
      // Entropy-coded data: runs to the next marker that isn't a stuffed 00, a restart or a fill.
      let j = i;
      while (j + 1 < b.length) {
        if (b[j] === 0xff) {
          const m = b[j + 1];
          if (m === 0x00 || (m >= 0xd0 && m <= 0xd7)) {
            j += 2;
            continue;
          }
          if (m !== 0xff) break;
        }
        j++;
      }
      if (j + 1 >= b.length) throw new Error("no end of picture");
      keep.push([i, j]);
      i = j;
      inScan = false;
      continue;
    }
    if (b[i] !== 0xff || i + 1 >= b.length) throw new Error("bad marker");
    while (b[i + 1] === 0xff && i + 2 < b.length) i++; // fill bytes
    const m = b[i + 1];
    if (m === 0xd9) {
      keep.push([i, i + 2]);
      if (i + 2 < b.length) changed = true; // anything after the picture goes
      break;
    }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      keep.push([i, i + 2]);
      i += 2;
      continue;
    }
    if (i + 4 > b.length) throw new Error("truncated");
    const end = i + 2 + u16be(b, i + 2);
    if (end < i + 4 || end > b.length) throw new Error("bad segment length");
    const drop = m === 0xe1 || m === 0xed || (m === 0xe2 && str(b, i + 4, 4) === "MPF\0");
    if (drop) changed = true;
    else keep.push([i, end]);
    if (m === 0xda) inScan = true;
    i = end;
  }
  if (i >= b.length) throw new Error("no end of picture");
  return changed ? { changed, bytes: join(b, keep) } : { changed, bytes: b };
}

// PNG ------------------------------------------------------------------------------------------
const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt"]);

function stripPng(b: Uint8Array): Stripped {
  const keep: [number, number][] = [[0, 8]];
  let changed = false;
  let i = 8;
  for (;;) {
    if (i + 12 > b.length) throw new Error("no IEND");
    const end = i + 12 + u32be(b, i);
    if (end > b.length) throw new Error("bad chunk length");
    const type = str(b, i + 4, 4);
    if (PNG_DROP.has(type)) changed = true;
    else keep.push([i, end]);
    i = end;
    if (type === "IEND") break;
  }
  if (i < b.length) changed = true;
  return changed ? { changed, bytes: join(b, keep) } : { changed, bytes: b };
}

// WebP -----------------------------------------------------------------------------------------
const WEBP_EXIF_FLAG = 0x08;
const WEBP_XMP_FLAG = 0x04;

function stripWebp(b: Uint8Array): Stripped {
  const riffEnd = 8 + u32le(b, 4);
  if (riffEnd > b.length) throw new Error("bad RIFF size");
  const keep: [number, number][] = [[0, 12]];
  let changed = riffEnd < b.length;
  let vp8xFlagsAt = -1;
  let i = 12;
  while (i < riffEnd) {
    if (i + 8 > riffEnd) throw new Error("truncated chunk");
    const size = u32le(b, i + 4);
    const end = i + 8 + size + (size % 2);
    if (end > riffEnd) throw new Error("bad chunk size");
    const type = str(b, i, 4);
    if (type === "EXIF" || type === "XMP ") {
      changed = true;
    } else {
      if (type === "VP8X") vp8xFlagsAt = i + 8;
      keep.push([i, end]);
    }
    i = end;
  }
  if (vp8xFlagsAt >= 0 && b[vp8xFlagsAt] & (WEBP_EXIF_FLAG | WEBP_XMP_FLAG)) changed = true;
  if (!changed) return { changed, bytes: b };
  const out = join(b, keep);
  const size = out.length - 8;
  out.set([size & 255, (size >>> 8) & 255, (size >>> 16) & 255, (size >>> 24) & 255], 4);
  if (vp8xFlagsAt >= 0) {
    let at = 0;
    for (const [s, e] of keep) {
      if (vp8xFlagsAt >= s && vp8xFlagsAt < e) {
        out[at + vp8xFlagsAt - s] &= ~(WEBP_EXIF_FLAG | WEBP_XMP_FLAG);
        break;
      }
      at += e - s;
    }
  }
  return { changed, bytes: out };
}

// MP4 / MOV ------------------------------------------------------------------------------------
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "udta", "edts", "dinf"]);
const BLANK_WHOLE = new Set(["\xa9xyz", "loci", "XMP_"]);
const XMP_UUID = "\xbe\x7a\xcf\xcb\x97\xa9\x42\xe8\x9c\x71\x99\x94\x91\xe3\xaf\xac";

type Box = { type: string; start: number; payload: number; end: number };

function* boxes(b: Uint8Array, start: number, end: number): Generator<Box> {
  let at = start;
  while (at + 8 <= end) {
    let size = u32be(b, at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) return;
      size = u32be(b, at + 8) * 2 ** 32 + u32be(b, at + 12);
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) return; // damaged or cut short: leave the rest alone
    yield { type: str(b, at + 4, 4), start: at, payload: at + header, end: at + size };
    at += size;
  }
}

function stripVideo(b: Uint8Array): Stripped {
  let changed = false;
  const blank = (s: number, e: number) => {
    for (let k = s; k < e; k++) {
      if (b[k] !== 0) {
        changed = true;
        b[k] = 0;
      }
    }
  };
  // A 'data' box inside a meta item: 8 header, 4 type, 4 locale, then the value.
  const blankItemValues = (item: Box) => {
    for (const d of boxes(b, item.payload, item.end)) if (d.type === "data") blank(Math.min(d.payload + 8, d.end), d.end);
  };
  const meta = (m: Box) => {
    // QuickTime meta has no version/flags; ISO meta has 4 bytes of them before its children.
    const first = str(b, m.payload + 4, 4) === "hdlr" ? m.payload : m.payload + 4;
    const locationKeys = new Set<number>();
    for (const c of boxes(b, first, m.end)) {
      if (c.type !== "keys") continue;
      const count = u32be(b, c.payload + 4);
      let at = c.payload + 8;
      for (let n = 1; n <= count && at + 8 <= c.end; n++) {
        const size = u32be(b, at);
        if (size < 8 || at + size > c.end) break;
        if (str(b, at + 8, size - 8).toLowerCase().includes("location")) locationKeys.add(n);
        at += size;
      }
    }
    for (const c of boxes(b, first, m.end)) {
      if (c.type === "ilst") {
        for (const item of boxes(b, c.payload, c.end)) {
          if (item.type === "\xa9xyz" || locationKeys.has(u32be(b, item.start + 4))) blankItemValues(item);
        }
      }
    }
    walk(first, m.end);
  };
  const walk = (start: number, end: number) => {
    for (const x of boxes(b, start, end)) {
      if (BLANK_WHOLE.has(x.type)) blank(x.payload, x.end);
      else if (x.type === "uuid" && str(b, x.payload, 16) === XMP_UUID) blank(x.payload + 16, x.end);
      else if (x.type === "meta") meta(x);
      else if (CONTAINERS.has(x.type)) walk(x.payload, x.end);
    }
  };
  walk(0, b.length);
  return { changed, bytes: b };
}

// The function ---------------------------------------------------------------------------------
export type StripDeps = {
  secret: string;
  info: (bucket: string, name: string) => Promise<{ size: number; contentType?: string } | null>;
  download: (bucket: string, name: string) => Promise<Uint8Array>;
  upload: (bucket: string, name: string, data: Uint8Array, contentType: string) => Promise<void>;
  remove: (bucket: string, name: string) => Promise<void>;
  // The daily sweep: posts files over a day old that no post uses (unused_post_files), and their
  // removal through the storage service (which deletes the file as well as its row).
  listUnusedPostFiles: (limit: number) => Promise<string[]>;
  removeMany: (bucket: string, names: string[]) => Promise<void>;
};

// One sweep removes at most SWEEP_PAGE × SWEEP_MAX_ROUNDS files; the rest wait for the next day.
export const SWEEP_PAGE = 100;
const SWEEP_MAX_ROUNDS = 50;

// Lists and removes unused post files page by page until none are left. If a page comes back
// unchanged after its files were removed, the removal did nothing: stop with an error (reported)
// rather than loop.
async function sweepUnusedPostFiles(deps: StripDeps) {
  let removed = 0;
  let previous = "";
  for (let round = 0; round < SWEEP_MAX_ROUNDS; round++) {
    const names = (await deps.listUnusedPostFiles(SWEEP_PAGE))
      .filter((n) => typeof n === "string" && n.includes("/") && n.length <= 1024);
    if (names.length === 0) return { result: "swept", removed, more: false };
    const page = names.join("\n");
    if (page === previous) throw new Error(`sweep: ${names.length} unused post files came back after removal`);
    previous = page;
    await deps.removeMany("posts", names);
    removed += names.length;
  }
  return { result: "swept", removed, more: true };
}

function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const CONTENT_TYPES: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function handleStripRequest(req: Request, deps: StripDeps): Promise<Response> {
  if (
    req.method !== "POST" || !deps.secret ||
    !timingSafeEqual(req.headers.get("X-Internal-Secret") ?? "", deps.secret)
  ) {
    await req.body?.cancel().catch(() => {});
    return reply({ error: "unauthorized" }, 401);
  }
  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text.length <= 4096) body = JSON.parse(text) ?? {};
  } catch { /* read as empty */ }
  if (body.sweep === "posts") return reply(await sweepUnusedPostFiles(deps));
  const bucket = typeof body.bucket === "string" ? body.bucket : "";
  const name = typeof body.name === "string" ? body.name : "";
  if (!(BUCKETS as readonly string[]).includes(bucket) || !name || name.length > 1024) {
    return reply({ result: "ignored" });
  }
  const info = await deps.info(bucket, name);
  if (!info) return reply({ result: "missing" });
  if (info.size > MAX_MEDIA_BYTES) {
    console.warn("[strip-media-location] over the cap, left alone:", bucket, name, info.size);
    return reply({ result: "too_large" });
  }
  const r = stripLocation(await deps.download(bucket, name));
  if (r.kind === "refuse") {
    console.warn("[strip-media-location] removed a file it can't make safe:", bucket, name, r.reason);
    await deps.remove(bucket, name);
    return reply({ result: "removed", reason: r.reason });
  }
  if (!r.changed) return reply({ result: "clean" });
  const type = CONTENT_TYPES[r.kind] ?? (info.contentType?.startsWith("video/") ? info.contentType : "video/mp4");
  await deps.upload(bucket, name, r.bytes, type);
  return reply({ result: "stripped" });
}
