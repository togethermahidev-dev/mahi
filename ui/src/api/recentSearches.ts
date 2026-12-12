/**
 * Recent searches API (server: migration 20261212100800_recent_searches). The server keeps each
 * person's list, takes the caller from the session, leaves out anyone blocked either way and
 * banned accounts, and keeps the newest 20. Read it fresh each time search opens; never cache it.
 */
import { supabase } from '@/lib/supabase';
import type { ProfileSearchResult } from './profile';

type Row = {
  user_id?: unknown;
  username?: unknown;
  display_name?: unknown;
  first_name?: unknown;
  last_name?: unknown;
  avatar_url?: unknown;
  streak_current?: unknown;
};

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function toSearchResult(row: Row): ProfileSearchResult | null {
  if (typeof row.user_id !== 'string') return null;
  return {
    id: row.user_id,
    username: text(row.username),
    display_name: text(row.display_name),
    first_name: text(row.first_name),
    last_name: text(row.last_name),
    avatar_url: text(row.avatar_url),
    streak_current: typeof row.streak_current === 'number' ? row.streak_current : 0,
  } as ProfileSearchResult;
}

/** The people you recently opened from search, newest first, with their current names and photos. */
export async function getRecentSearches(): Promise<{
  data: ProfileSearchResult[] | null;
  error: Error | null;
}> {
  const { data, error } = await supabase.rpc('get_recent_searches' as never);
  if (error) return { data: null, error: new Error(error.message, { cause: error }) };
  const rows = Array.isArray(data) ? (data as Row[]) : [];
  return {
    data: rows.map(toSearchResult).filter((r): r is ProfileSearchResult => r !== null),
    error: null,
  };
}

async function write(fn: string, args?: Record<string, unknown>): Promise<{ error: Error | null }> {
  const { error } = args
    ? await supabase.rpc(fn as never, args as never)
    : await supabase.rpc(fn as never);
  return { error: error ? new Error(error.message, { cause: error }) : null };
}

/** You opened their profile from search: they go to the top of your list. */
export function addRecentSearch(userId: string): Promise<{ error: Error | null }> {
  return write('add_recent_search', { p_user: userId });
}

/** The cross on one row. */
export function removeRecentSearch(userId: string): Promise<{ error: Error | null }> {
  return write('remove_recent_search', { p_user: userId });
}

/** Clear all. */
export function clearRecentSearches(): Promise<{ error: Error | null }> {
  return write('clear_recent_searches');
}
