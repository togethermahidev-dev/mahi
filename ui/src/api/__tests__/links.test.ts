/**
 * What a post or profile link reads before it opens anything: reads only, under the server's own
 * rules. A post the caller may not see (can_view_post, through the posts table's rule) comes back
 * as no row, which reads the same as a post that doesn't exist.
 */
const calls: { table: string; select: string; filters: [string, string, string][] }[] = [];
let answer: { data: unknown; error: unknown } = { data: null, error: null };
function query(table: string) {
  const call = { table, select: '', filters: [] as [string, string, string][] };
  calls.push(call);
  const q = {
    select: (cols: string) => {
      call.select = cols;
      return q;
    },
    eq: (col: string, v: string) => {
      call.filters.push(['eq', col, v]);
      return q;
    },
    ilike: (col: string, v: string) => {
      call.filters.push(['ilike', col, v]);
      return q;
    },
    limit: () => q,
    maybeSingle: async () => answer,
    insert: () => {
      throw new Error('a link never writes');
    },
    update: () => {
      throw new Error('a link never writes');
    },
  };
  return q;
}
jest.mock('@/lib/supabase', () => ({ supabase: { from: (t: string) => query(t) } }));

import { findPostOwner, findProfileId } from '@/api/links';

beforeEach(() => {
  calls.length = 0;
  answer = { data: null, error: null };
});

describe('findPostOwner', () => {
  it('reads only the owner of the post, by id', async () => {
    answer = { data: { user_id: 'u1' }, error: null };
    expect(await findPostOwner('p1')).toEqual({ ownerId: 'u1', error: null });
    expect(calls).toEqual([{ table: 'posts', select: 'user_id', filters: [['eq', 'id', 'p1']] }]);
  });

  it('a post the caller may not see, or that is gone, has no owner', async () => {
    expect(await findPostOwner('p1')).toEqual({ ownerId: null, error: null });
  });

  it('passes on an error, so the app can say try again', async () => {
    answer = { data: null, error: { message: 'offline' } };
    const { ownerId, error } = await findPostOwner('p1');
    expect(ownerId).toBeNull();
    expect(error?.message).toBe('offline');
  });
});

describe('findProfileId', () => {
  it('finds the profile by username, whatever its case', async () => {
    answer = { data: { id: 'u2' }, error: null };
    expect(await findProfileId('sam')).toEqual({ userId: 'u2', error: null });
    expect(calls[0]).toEqual({
      table: 'profiles',
      select: 'id',
      filters: [['ilike', 'username', 'sam']],
    });
  });

  it('an underscore matches only an underscore, never any letter', async () => {
    await findProfileId('joe_smith');
    expect(calls[0].filters).toEqual([['ilike', 'username', 'joe\\_smith']]);
  });

  it('no such person: no id', async () => {
    expect(await findProfileId('nobody')).toEqual({ userId: null, error: null });
  });
});
