// deno test supabase/functions/_shared/mediaLocation_test.ts
import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { assertRejects } from "jsr:@std/assert@1";
import { handleStripRequest, MAX_MEDIA_BYTES, sniff, stripLocation, type StripDeps, SWEEP_PAGE } from "./mediaLocation.ts";

const enc = new TextEncoder();
const bytes = (...parts: (number[] | Uint8Array | string)[]) => {
  const arrs = parts.map((p) => typeof p === "string" ? enc.encode(p) : p instanceof Uint8Array ? p : new Uint8Array(p));
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrs) {
    out.set(a, at);
    at += a.length;
  }
  return out;
};
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u32le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const has = (hay: Uint8Array, needle: string) => new TextDecoder("latin1").decode(hay).includes(needle);

// JPEG ---------------------------------------------------------------------------------------
const seg = (marker: number, payload: Uint8Array | string) => {
  const p = typeof payload === "string" ? enc.encode(payload) : payload;
  return bytes([0xff, marker], u16(p.length + 2), p);
};
const JFIF = seg(0xe0, bytes("JFIF\0", [1, 2, 0, 0, 1, 0, 1, 0, 0]));
const EXIF = seg(0xe1, bytes("Exif\0\0", "GPSLatitude 51.5074"));
const XMP = seg(0xe1, "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta exif:GPSLongitude='0.1278'/>");
const ICC = seg(0xe2, "ICC_PROFILE\0\x01\x01data");
const MPF = seg(0xe2, "MPF\0GPSsecond");
const IPTC = seg(0xed, "Photoshop 3.0\0GPS city");
const DQT = seg(0xdb, bytes([0, 1, 2, 3]));
const SOS = seg(0xda, bytes([1, 1, 0, 0, 63, 0]));
const SCAN = bytes([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);
const SOI = bytes([0xff, 0xd8]);
const EOI = bytes([0xff, 0xd9]);

Deno.test("jpeg: location segments go, the picture stays byte for byte", () => {
  const input = bytes(SOI, JFIF, EXIF, XMP, ICC, MPF, IPTC, DQT, SOS, SCAN, EOI, "trailing GPS image");
  const r = stripLocation(input);
  assertEquals(r.kind, "jpeg");
  if (r.kind === "refuse") return;
  assert(r.changed);
  assertEquals(r.bytes, bytes(SOI, JFIF, ICC, DQT, SOS, SCAN, EOI));
  assertFalse(has(r.bytes, "GPS"));
});

Deno.test("jpeg: an APP1 between progressive scans goes too", () => {
  const input = bytes(SOI, DQT, SOS, SCAN, EXIF, SOS, SCAN, EOI);
  const r = stripLocation(input);
  if (r.kind === "refuse") throw new Error("refused");
  assertEquals(r.bytes, bytes(SOI, DQT, SOS, SCAN, SOS, SCAN, EOI));
});

Deno.test("jpeg: a clean photo is left exactly as it is", () => {
  const input = bytes(SOI, JFIF, DQT, SOS, SCAN, EOI);
  const r = stripLocation(input);
  if (r.kind === "refuse") throw new Error("refused");
  assertFalse(r.changed);
  assertEquals(r.bytes, input);
});

Deno.test("jpeg: a broken file is refused, never kept raw", () => {
  const r = stripLocation(bytes(SOI, [0xff, 0xe1, 0xff, 0xff], "Exif"));
  assertEquals(r.kind, "refuse");
});

// PNG ----------------------------------------------------------------------------------------
const PNG_SIG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const chunk = (type: string, data: string | Uint8Array) => {
  const d = typeof data === "string" ? enc.encode(data) : data;
  return bytes(u32(d.length), type, d, [1, 2, 3, 4]);
};
const IHDR = chunk("IHDR", bytes(u32(1), u32(1), [8, 2, 0, 0, 0]));
const IDAT = chunk("IDAT", bytes([1, 2, 3]));
const IEND = chunk("IEND", "");

Deno.test("png: eXIf and text chunks (where XMP lives) go", () => {
  const input = bytes(PNG_SIG, IHDR, chunk("eXIf", "MM\0*GPS"), chunk("tEXt", "Comment\0GPS"),
    chunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0GPS"), chunk("zTXt", "x\0\0GPS"), IDAT, IEND, "GPS after end");
  const r = stripLocation(input);
  assertEquals(r.kind, "png");
  if (r.kind === "refuse") return;
  assert(r.changed);
  assertEquals(r.bytes, bytes(PNG_SIG, IHDR, IDAT, IEND));
  const again = stripLocation(r.bytes);
  if (again.kind === "refuse") throw new Error("refused");
  assertFalse(again.changed);
});

// WebP ---------------------------------------------------------------------------------------
const riffChunk = (type: string, data: Uint8Array | string) => {
  const d = typeof data === "string" ? enc.encode(data) : data;
  return bytes(type, u32le(d.length), d, d.length % 2 ? [0] : []);
};
const riff = (...chunks: Uint8Array[]) => {
  const body = bytes("WEBP", ...chunks);
  return bytes("RIFF", u32le(body.length), body);
};

Deno.test("webp: EXIF and XMP chunks go, the flags and the size say so", () => {
  const vp8x = (flags: number) => riffChunk("VP8X", bytes([flags, 0, 0, 0], [0, 0, 0, 0, 0, 0]));
  const vp8 = riffChunk("VP8 ", bytes([1, 2, 3, 4]));
  const input = riff(vp8x(0x2c), vp8, riffChunk("EXIF", "MM\0*GPS"), riffChunk("XMP ", "<GPS/>x"));
  const r = stripLocation(input);
  assertEquals(r.kind, "webp");
  if (r.kind === "refuse") return;
  assert(r.changed);
  assertEquals(r.bytes, riff(vp8x(0x20), vp8));
});

// MP4 / MOV ----------------------------------------------------------------------------------
const box = (type: string | number[], ...payload: (Uint8Array | number[] | string)[]) => {
  const p = bytes(...payload);
  return bytes(u32(p.length + 8), typeof type === "string" ? type : type, p);
};
const XYZ = [0xa9, 0x78, 0x79, 0x7a]; // ©xyz
const LOC = "+51.5074-000.1278/";
const qtString = (s: string) => bytes(u16(s.length), [0x15, 0xc7], s);
const keyEntry = (name: string) => bytes(u32(name.length + 8), "mdta", name);
const dataBox = (value: string) => box("data", u32(1), u32(0), value);

function iphoneMov() {
  const keys = box("keys", u32(0), u32(2), keyEntry("com.apple.quicktime.make"),
    keyEntry("com.apple.quicktime.location.ISO6709"));
  const ilst = box("ilst", box(u32(1), dataBox("Apple")), box(u32(2), dataBox(LOC)));
  const meta = box("meta", box("hdlr", u32(0), u32(0), "mdta", u32(0), u32(0), u32(0), [0]), keys, ilst);
  const udta = box("udta", box(XYZ, qtString(LOC)), box("loci", u32(0), "GPS place"));
  const trak = box("trak", box("tkhd", new Uint8Array(20)), box("udta", box(XYZ, qtString(LOC))));
  return bytes(box("ftyp", "qt  ", u32(0), "qt  "), box("wide"), box("mdat", "video bytes"),
    box("moov", box("mvhd", new Uint8Array(20)), trak, udta, meta));
}

Deno.test("mov: every location atom is blanked in place; sizes and offsets stay valid", () => {
  const input = iphoneMov();
  const length = input.length;
  const r = stripLocation(input.slice());
  assertEquals(r.kind, "video");
  if (r.kind === "refuse") return;
  assert(r.changed);
  assertEquals(r.bytes.length, length);
  assertFalse(has(r.bytes, LOC));
  assertFalse(has(r.bytes, "GPS place"));
  assert(has(r.bytes, "Apple"), "other metadata is kept");
  assert(has(r.bytes, "video bytes"), "the video itself is untouched");
  assert(has(r.bytes, "com.apple.quicktime.location.ISO6709"), "only values change, not the layout");
  const again = stripLocation(r.bytes.slice());
  if (again.kind === "refuse") throw new Error("refused");
  assertFalse(again.changed, "a second pass finds nothing (no endless re-upload)");
});

Deno.test("mp4: an ISO meta box (version and flags), XMP uuid and 64-bit sizes are handled", () => {
  const xmpUuid = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];
  const meta = box("meta", u32(0), box("hdlr", u32(0), u32(0), "mdir", new Uint8Array(13)),
    box("ilst", box(XYZ, dataBox(LOC))));
  const big = bytes(u32(1), "mdat", u32(0), u32(16 + 4), "data");
  const input = bytes(box("ftyp", "isom", u32(0), "isom", "mp42"), big,
    box("moov", box("udta", meta), box("uuid", xmpUuid, "<rdf GPSLatitude/>")));
  const r = stripLocation(input.slice());
  assertEquals(r.kind, "video");
  if (r.kind === "refuse") return;
  assert(r.changed);
  assertFalse(has(r.bytes, LOC));
  assertFalse(has(r.bytes, "GPSLatitude"));
  assertEquals(r.bytes.length, input.length);
});

Deno.test("mp4 with no location is left exactly as it is", () => {
  const input = bytes(box("ftyp", "mp42", u32(0), "isom"), box("moov", box("mvhd", new Uint8Array(20))), box("mdat", "x"));
  const r = stripLocation(input.slice());
  if (r.kind === "refuse") throw new Error("refused");
  assertFalse(r.changed);
  assertEquals(r.bytes, input);
});

// Refused ------------------------------------------------------------------------------------
Deno.test("heic and unknown files are refused (the server can't make them safe)", () => {
  assertEquals(sniff(box("ftyp", "heic", u32(0), "mif1", "heic")), "heif");
  assertEquals(stripLocation(box("ftyp", "mif1", u32(0), "mif1", "avif")).kind, "refuse");
  assertEquals(stripLocation(enc.encode("GIF89a....")).kind, "refuse");
  assertEquals(stripLocation(new Uint8Array(0)).kind, "refuse");
});

// The function's decisions ---------------------------------------------------------------------
type Call = [string, ...unknown[]];
function fakeDeps(
  file: Uint8Array | null,
  size = file?.length ?? 0,
  unused: string[][] = [],
): { deps: StripDeps; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    deps: {
      secret: "s3cret",
      info: (b, n) => {
        calls.push(["info", b, n]);
        return Promise.resolve(file ? { size, contentType: "image/jpeg" } : null);
      },
      download: (b, n) => {
        calls.push(["download", b, n]);
        return Promise.resolve(file!.slice());
      },
      upload: (b, n, data, type) => {
        calls.push(["upload", b, n, data, type]);
        return Promise.resolve();
      },
      remove: (b, n) => {
        calls.push(["remove", b, n]);
        return Promise.resolve();
      },
      listUnusedPostFiles: (limit) => {
        calls.push(["list", limit]);
        return Promise.resolve(unused.shift() ?? []);
      },
      removeMany: (b, names) => {
        calls.push(["removeMany", b, names]);
        return Promise.resolve();
      },
    },
  };
}
const call = (body: unknown, secret = "s3cret") =>
  new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "X-Internal-Secret": secret } });

Deno.test("function: without the internal secret nothing is read", async () => {
  const { deps, calls } = fakeDeps(bytes(SOI, EXIF, SOS, SCAN, EOI));
  assertEquals((await handleStripRequest(call({ bucket: "posts", name: "a/b.jpg" }, "wrong"), deps)).status, 401);
  assertEquals((await handleStripRequest(new Request("http://x", { method: "POST", body: "{}" }), deps)).status, 401);
  assertEquals((await handleStripRequest(call({ bucket: "posts", name: "a" }), { ...deps, secret: "" })).status, 401);
  assertEquals(calls.length, 0);
});

Deno.test("function: other buckets and bad names are ignored", async () => {
  const { deps, calls } = fakeDeps(bytes(SOI, EXIF, SOS, SCAN, EOI));
  for (const body of [{ bucket: "other", name: "a.jpg" }, { bucket: "posts", name: "" }, { bucket: "posts" }]) {
    const res = await handleStripRequest(call(body), deps);
    assertEquals(res.status, 200);
    assertEquals((await res.json()).result, "ignored");
  }
  assertEquals(calls.length, 0);
});

Deno.test("function: a photo with location is stripped and saved back in place", async () => {
  const { deps, calls } = fakeDeps(bytes(SOI, JFIF, EXIF, SOS, SCAN, EOI));
  const res = await handleStripRequest(call({ bucket: "avatars", name: "u/1.jpg" }), deps);
  assertEquals((await res.json()).result, "stripped");
  const up = calls.find((c) => c[0] === "upload")!;
  assertEquals(up.slice(1, 3), ["avatars", "u/1.jpg"]);
  assertEquals(up[3], bytes(SOI, JFIF, SOS, SCAN, EOI));
  assertEquals(up[4], "image/jpeg");
});

Deno.test("function: a clean file is not saved again (so the save can't start another round)", async () => {
  const { deps, calls } = fakeDeps(bytes(SOI, JFIF, SOS, SCAN, EOI));
  const res = await handleStripRequest(call({ bucket: "posts", name: "u/1.jpg" }), deps);
  assertEquals((await res.json()).result, "clean");
  assertFalse(calls.some((c) => c[0] === "upload" || c[0] === "remove"));
});

Deno.test("function: a file it can't make safe is removed", async () => {
  const { deps, calls } = fakeDeps(box("ftyp", "heic", u32(0), "mif1"));
  const res = await handleStripRequest(call({ bucket: "posts", name: "u/1.jpg" }), deps);
  assertEquals((await res.json()).result, "removed");
  assert(calls.some((c) => c[0] === "remove" && c[2] === "u/1.jpg"));
  assertFalse(calls.some((c) => c[0] === "upload"));
});

Deno.test("function: a file over the cap or already gone is left alone", async () => {
  const big = fakeDeps(bytes(SOI, EXIF, SOS, SCAN, EOI), MAX_MEDIA_BYTES + 1);
  assertEquals((await (await handleStripRequest(call({ bucket: "posts", name: "a" }), big.deps)).json()).result, "too_large");
  assertFalse(big.calls.some((c) => c[0] === "download"));
  const gone = fakeDeps(null);
  assertEquals((await (await handleStripRequest(call({ bucket: "posts", name: "a" }), gone.deps)).json()).result, "missing");
});

// The daily sweep of unused post files (20261213200200_posts_upload_caps) ---------------------
Deno.test("sweep: without the internal secret nothing is listed or removed", async () => {
  const { deps, calls } = fakeDeps(null, 0, [["u/a.jpg"]]);
  assertEquals((await handleStripRequest(call({ sweep: "posts" }, "wrong"), deps)).status, 401);
  assertEquals(calls.length, 0);
});

Deno.test("sweep: removes unused post files through the storage service, page by page, until none are left", async () => {
  const { deps, calls } = fakeDeps(null, 0, [["u/a.jpg", "u/b.mov"], ["v/c.jpg"], []]);
  const res = await handleStripRequest(call({ sweep: "posts" }), deps);
  assertEquals(await res.json(), { result: "swept", removed: 3, more: false });
  assertEquals(calls.filter((c) => c[0] === "removeMany"), [
    ["removeMany", "posts", ["u/a.jpg", "u/b.mov"]],
    ["removeMany", "posts", ["v/c.jpg"]],
  ]);
  assertEquals(calls.filter((c) => c[0] === "list").length, 3);
  assert(calls.every((c) => c[0] !== "list" || c[1] === SWEEP_PAGE));
  assertFalse(calls.some((c) => c[0] === "download" || c[0] === "remove"));
});

Deno.test("sweep: nothing unused, nothing removed", async () => {
  const { deps, calls } = fakeDeps(null, 0, [[]]);
  assertEquals(await (await handleStripRequest(call({ sweep: "posts" }), deps)).json(), { result: "swept", removed: 0, more: false });
  assertFalse(calls.some((c) => c[0] === "removeMany"));
});

Deno.test("sweep: if the same files come back after removing them, it stops with an error (never loops)", async () => {
  const { deps, calls } = fakeDeps(null, 0, [["u/a.jpg"], ["u/a.jpg"], ["u/a.jpg"]]);
  await assertRejects(() => handleStripRequest(call({ sweep: "posts" }), deps));
  assertEquals(calls.filter((c) => c[0] === "removeMany").length, 1);
});

Deno.test("sweep: only the posts bucket can be swept", async () => {
  const { deps, calls } = fakeDeps(null, 0, [["u/a.jpg"]]);
  const res = await handleStripRequest(call({ sweep: "avatars" }), deps);
  assertEquals((await res.json()).result, "ignored");
  assertEquals(calls.length, 0);
});
