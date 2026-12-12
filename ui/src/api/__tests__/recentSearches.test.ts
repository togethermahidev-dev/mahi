const rpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
} from '@/api/recentSearches';

// Recent searches live on the server (20261212100800_recent_searches) and are read fresh each time
// search opens; the rows come back shaped like search results so the same row shows them.
describe('getRecentSearches', () => {
  it('maps the rows to search results, newest first as the server sends them', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          user_id: 'u2',
          username: 'sam',
          display_name: 'Sam',
          first_name: null,
          last_name: null,
          avatar_url: 'https://x/a.jpg',
          streak_current: 4,
          searched_at: '2026-12-12T10:00:00Z',
        },
        {
          user_id: 'u3',
          username: 'jo',
          display_name: null,
          first_name: 'Jo',
          last_name: 'Bloggs',
          avatar_url: null,
          streak_current: null,
          searched_at: '2026-12-11T10:00:00Z',
        },
      ],
      error: null,
    });
    await expect(getRecentSearches()).resolves.toEqual({
      data: [
        {
          id: 'u2',
          username: 'sam',
          display_name: 'Sam',
          first_name: null,
          last_name: null,
          avatar_url: 'https://x/a.jpg',
          streak_current: 4,
        },
        {
          id: 'u3',
          username: 'jo',
          display_name: null,
          first_name: 'Jo',
          last_name: 'Bloggs',
          avatar_url: null,
          streak_current: 0,
        },
      ],
      error: null,
    });
    expect(rpc).toHaveBeenLastCalledWith('get_recent_searches');
  });

  it('no rows is an empty list', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(getRecentSearches()).resolves.toEqual({ data: [], error: null });
  });

  it('drops a row with no id', async () => {
    rpc.mockResolvedValue({ data: [{ username: 'ghost' }], error: null });
    await expect(getRecentSearches()).resolves.toEqual({ data: [], error: null });
  });

  it('an error comes back as an error, with no list', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    const { data, error } = await getRecentSearches();
    expect(data).toBeNull();
    expect(error?.message).toBe('down');
  });
});

describe('the writes', () => {
  beforeEach(() => rpc.mockResolvedValue({ data: null, error: null }));

  it('adding sends the person', async () => {
    await expect(addRecentSearch('u2')).resolves.toEqual({ error: null });
    expect(rpc).toHaveBeenLastCalledWith('add_recent_search', { p_user: 'u2' });
  });

  it('removing sends the person', async () => {
    await expect(removeRecentSearch('u2')).resolves.toEqual({ error: null });
    expect(rpc).toHaveBeenLastCalledWith('remove_recent_search', { p_user: 'u2' });
  });

  it('clearing sends nothing else', async () => {
    await expect(clearRecentSearches()).resolves.toEqual({ error: null });
    expect(rpc).toHaveBeenLastCalledWith('clear_recent_searches');
  });

  it('a refused write comes back as an error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'you cannot add yourself' } });
    const { error } = await addRecentSearch('me');
    expect(error?.message).toBe('you cannot add yourself');
  });
});
