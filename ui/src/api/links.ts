/**
 * The reads behind post and profile links (src/hooks/useMahiLinks.ts). Reads only, as the signed-in
 * person, under the server's own rules: the posts table's rule lets a row through only when
 * `can_view_post` allows it (and never a hidden post), so a post someone may not see reads exactly
 * like one that doesn't exist. Tested in src/api/__tests__/links.test.ts.
 */
import { supabase } from '@/lib/supabase';

/** Whose post this is, or null when the caller may not see it (or it is gone). */
export async function findPostOwner(
  postId: string
): Promise<{ ownerId: string | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('posts')
    .select('user_id')
    .eq('id', postId)
    .maybeSingle();
  if (error) return { ownerId: null, error: new Error(error.message, { cause: error }) };
  return { ownerId: data?.user_id ?? null, error: null };
}

/**
 * The account with this username, or null. Usernames are unique whatever their case, so the
 * match ignores case; `_` is escaped so it matches only itself (the parser allows nothing else
 * special).
 */
export async function findProfileId(
  username: string
): Promise<{ userId: string | null; error: Error | null }> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .ilike('username', username.replace(/[\\%_]/g, (c) => `\\${c}`))
    .limit(1)
    .maybeSingle();
  if (error) return { userId: null, error: new Error(error.message, { cause: error }) };
  return { userId: data?.id ?? null, error: null };
}
