// strip-media-location — takes location out of every uploaded photo and video (lesson S-040).
//
// Called only by the database (public.strip_media_location_on_upload, a trigger on storage.objects
// for the posts and avatars buckets) through pg_net, with the shared X-Internal-Secret, once for
// each new or replaced file. It reads the file, removes location metadata (_shared/mediaLocation.ts)
// and saves it back in place when anything changed; a file it can't make safe (HEIC, unknown) is
// removed. Other buckets are ignored; files over 50 MB are left alone. Saving back replaces the file
// (an update, not a new file), and a cleaned file has nothing left to change, so it never loops.
//
// Secrets: SUPABASE_URL, SUPABASE_SECRET_KEYS or SUPABASE_SERVICE_ROLE_KEY (built in; see admin()),
// STRIP_MEDIA_LOCATION_SECRET (the same value as the Vault secret strip_media_location_secret).
// Deploy with --no-verify-jwt; the secret is the gate.
import { admin } from "../_shared/otp.ts";
import { handleStripRequest } from "../_shared/mediaLocation.ts";
import { reportProblem } from "../_shared/problems.ts";

const supabase = admin();

Deno.serve(async (req) => {
  try {
    return await handleStripRequest(req, {
      secret: Deno.env.get("STRIP_MEDIA_LOCATION_SECRET") || "",
      info: async (bucket, name) => {
        const { data, error } = await supabase.storage.from(bucket).info(name);
        if (error || !data) return null;
        return { size: Number(data.size ?? 0), contentType: data.contentType ?? undefined };
      },
      download: async (bucket, name) => {
        const { data, error } = await supabase.storage.from(bucket).download(name);
        if (error || !data) throw new Error(`download: ${error?.message ?? "no data"}`);
        return new Uint8Array(await data.arrayBuffer());
      },
      upload: async (bucket, name, bytes, contentType) => {
        const { error } = await supabase.storage.from(bucket).update(name, bytes, { contentType, upsert: true });
        if (error) throw new Error(`upload: ${error.message}`);
      },
      remove: async (bucket, name) => {
        const { error } = await supabase.storage.from(bucket).remove([name]);
        if (error) throw new Error(`remove: ${error.message}`);
      },
    });
  } catch (e) {
    console.error("[strip-media-location]", e);
    reportProblem("strip-media-location", e);
    return new Response(JSON.stringify({ error: "failed" }), { status: 500 });
  }
});
