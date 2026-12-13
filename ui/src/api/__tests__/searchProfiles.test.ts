/**
 * People search asks the server (search_people, 20261213200500_people_search), which matches the
 * typed text as plain text, caps it, and leaves out banned and blocked people. The app never puts
 * the text into a table filter itself, where a comma, bracket, % or _ could change what matches.
 */
import { searchProfiles } from '@/api/profile';

// Jest lifts this mock above the import; the names start with "mock" so they may be used inside it.
const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: (...a: unknown[]) => mockFrom(...a),
  },
}));

beforeEach(() => {
  mockRpc.mockReset();
  mockFrom.mockReset();
});

const alice = {
  id: 'u2',
  username: 'alice',
  display_name: 'Alice',
  first_name: null,
  last_name: null,
  avatar_url: null,
  streak_current: 3,
};

it('asks the server, with the trimmed text and the limit', async () => {
  mockRpc.mockResolvedValue({ data: [alice], error: null });
  const { data, error } = await searchProfiles('  ali  ');
  expect(mockRpc).toHaveBeenCalledWith('search_people', { p_query: 'ali', p_limit: 20 });
  expect(error).toBeNull();
  expect(data).toEqual([alice]);
});

it('never filters the profiles table itself, whatever is typed', async () => {
  mockRpc.mockResolvedValue({ data: [], error: null });
  await searchProfiles('a,id.neq.0),or(username.ilike.%');
  await searchProfiles('%');
  expect(mockFrom).not.toHaveBeenCalled();
  expect(mockRpc).toHaveBeenNthCalledWith(1, 'search_people', {
    p_query: 'a,id.neq.0),or(username.ilike.%',
    p_limit: 20,
  });
  expect(mockRpc).toHaveBeenNthCalledWith(2, 'search_people', { p_query: '%', p_limit: 20 });
});

it('empty or blank text asks nothing and finds nobody', async () => {
  expect(await searchProfiles('')).toEqual({ data: [], error: null });
  expect(await searchProfiles('   ')).toEqual({ data: [], error: null });
  expect(mockRpc).not.toHaveBeenCalled();
});

it('passes a chosen limit through', async () => {
  mockRpc.mockResolvedValue({ data: [], error: null });
  await searchProfiles('bo', 5);
  expect(mockRpc).toHaveBeenCalledWith('search_people', { p_query: 'bo', p_limit: 5 });
});

it('a server error is returned as an error, never as "nobody found"', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
  const { data, error } = await searchProfiles('ali');
  expect(data).toBeNull();
  expect(error?.message).toBe('boom');
});

it('an answer that is not a list is an error too', async () => {
  mockRpc.mockResolvedValue({ data: { nope: true }, error: null });
  const { data, error } = await searchProfiles('ali');
  expect(data).toBeNull();
  expect(error).toBeInstanceOf(Error);
});
