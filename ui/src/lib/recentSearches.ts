/**
 * Recent searches (owner, 2026-12-12; switch `recent-searches`): before you type, search shows the
 * people you opened from search, newest first. The list lives on the server and is read fresh each
 * time search opens; the phone keeps no copy.
 */

export type RecentStatus = 'loading' | 'ready' | 'failed';

/** What search shows while the field is empty. */
export function emptySearchView({
  enabled,
  status,
  count,
}: {
  enabled: boolean;
  status: RecentStatus;
  count: number;
}): 'hint' | 'loading' | 'recent' {
  if (!enabled) return 'hint';
  if (status === 'loading') return 'loading';
  return status === 'ready' && count > 0 ? 'recent' : 'hint';
}

/** The list without one person (the cross on a row). */
export function withoutPerson<T extends { id: string }>(list: T[], id: string): T[] {
  return list.filter((p) => p.id !== id);
}
