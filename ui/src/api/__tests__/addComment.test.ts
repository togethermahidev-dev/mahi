/**
 * Adding a comment goes through add_comment (20261015100000): the server checks the rules and the
 * limits, and the client id the phone makes means a retry hands back the first comment instead of
 * posting a second one.
 */
import { addComment } from '@/api/social';

// Jest lifts this mock above the import; the name starts with "mock" so it may be used inside it.
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a) },
}));
const rpc = mockRpc;

beforeEach(() => {
  rpc.mockReset();
});

describe('addComment', () => {
  it('sends the post, the client id and the words to add_comment', async () => {
    const row = {
      id: 'c1',
      post_id: 'p1',
      user_id: 'u1',
      content: 'Nice one',
      created_at: '2026-10-15T10:00:00Z',
      profiles: { id: 'u1', username: 'joe', display_name: null, avatar_url: null },
    };
    rpc.mockResolvedValue({ data: row, error: null });
    const { data, error } = await addComment('p1', 'k1', 'Nice one');
    expect(rpc).toHaveBeenCalledWith('add_comment', {
      p_post_id: 'p1',
      p_client_id: 'k1',
      p_content: 'Nice one',
    });
    expect(error).toBeNull();
    expect(data).toEqual(row);
  });

  it('a refusal comes back as an error, with no comment', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22023', message: 'too many comments, try again in a minute' },
    });
    const { data, error } = await addComment('p1', 'k1', 'Nice one');
    expect(data).toBeNull();
    expect(error?.message).toBe('too many comments, try again in a minute');
  });
});
