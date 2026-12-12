-- The server takes location out of every uploaded photo and video (security review 2026-12-12,
-- lesson S-040). Before: only the app cleaned photos (a fresh JPEG with no location); videos kept
-- the phone's location, and a changed app could upload a location-tagged photo too.
-- After: every new file in the posts and avatars buckets, and every replaced one (an avatar's owner
-- may replace it), queues one call to the server function strip-media-location through pg_net with
-- the internal secret, the same way invoke_send_push and invoke_moderate_content wake their
-- functions. The function removes location metadata and saves the file back in place only when
-- something changed; a file it can't make safe (HEIC, unknown) is removed.
-- No loop: saving back is a replacement, which asks once more, and a cleaned file has nothing left
-- to change, so that second call saves nothing.
-- Never in the way of an upload: until the owner sets the Vault secrets strip_media_location_url
-- and strip_media_location_secret nothing is queued, and any error here is turned into a warning.
-- pg_net only queues the call; it is sent after the upload has committed.
-- Test: supabase/tests/strip_media_location_test.sql
-- Undo: supabase/rollbacks/20261212100600_strip_media_location.rollback.sql

create function public.strip_media_location_on_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'strip_media_location_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'strip_media_location_secret';
    if v_url is null or v_secret is null then
      return null;
    end if;
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('bucket', new.bucket_id, 'name', new.name),
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Internal-Secret', v_secret),
      timeout_milliseconds := 60000
    );
  exception when others then
    raise warning 'strip_media_location_on_upload: % (%)', sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

revoke execute on function public.strip_media_location_on_upload() from public, anon, authenticated;

create trigger strip_media_location_on_insert
  after insert on storage.objects
  for each row
  when (new.bucket_id in ('posts', 'avatars'))
  execute function public.strip_media_location_on_upload();

create trigger strip_media_location_on_replace
  after update on storage.objects
  for each row
  when (new.bucket_id in ('posts', 'avatars')
        and (new.metadata is distinct from old.metadata
             or new.bucket_id is distinct from old.bucket_id
             or new.name is distinct from old.name))
  execute function public.strip_media_location_on_upload();
