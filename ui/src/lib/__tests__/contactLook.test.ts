/**
 * One look at who in your contacts is on Mahi, shared by "Find friends in your contacts" and the
 * setup screen "You might know them": the phone's contacts read fresh, only hashes sent, matches
 * merged across calls, and the server's follow state handed to the follow button.
 */
const readDeviceContacts = jest.fn();
const matchContacts = jest.fn();
const setFollowState = jest.fn();
const reportError = jest.fn();
const track = jest.fn();

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: jest.fn(async (_alg: string, v: string) => `hash(${v})`),
}));
jest.mock('@/lib/contactsModule', () => ({ readDeviceContacts: () => readDeviceContacts() }));
jest.mock('@/api/contacts', () => ({ matchContacts: (h: string[]) => matchContacts(h) }));
jest.mock('@/store/followStore', () => ({
  useFollowStore: {
    setState: (fn: (s: Record<string, Record<string, boolean>>) => unknown) =>
      setFollowState(
        fn({ followingByMe: { old: true }, followsMe: {}, requestedByMe: {}, privateById: {} })
      ),
  },
}));
jest.mock('@/lib/sentry', () => ({ reportError: (...a: unknown[]) => reportError(...a) }));
jest.mock('@/lib/analytics', () => ({ track: (...a: unknown[]) => track(...a) }));

import { lookUpContacts } from '../contactLook';
import type { MatchedAccount } from '../contactMatch';

const sam = { id: 'c1', name: 'Sam', phones: ['07700 900001'], emails: ['Sam@Example.com'] };
const found = (
  id: string,
  hashes: string[],
  extra: Partial<MatchedAccount> = {}
): MatchedAccount => ({
  id,
  username: id,
  display_name: null,
  avatar_url: null,
  is_following: false,
  follows_you: false,
  matched_hashes: hashes,
  ...extra,
});

beforeEach(() => jest.clearAllMocks());

describe('lookUpContacts', () => {
  it('sends only hashes and hands back the contacts, the matches and where each hash came from', async () => {
    readDeviceContacts.mockResolvedValue([sam]);
    matchContacts.mockResolvedValue({
      data: [found('a', ['hash(+447700900001)'], { is_following: true, requested: false })],
      error: null,
    });
    const look = await lookUpContacts();
    expect(matchContacts).toHaveBeenCalledWith(['hash(+447700900001)', 'hash(sam@example.com)']);
    expect(look).toEqual({
      kind: 'found',
      contacts: [sam],
      matches: [found('a', ['hash(+447700900001)'], { is_following: true, requested: false })],
      contactIdsByHash: { 'hash(+447700900001)': ['c1'], 'hash(sam@example.com)': ['c1'] },
    });
    expect(track).toHaveBeenCalledWith('contacts_matched', { count_on_mahi: 1, count_total: 1 });
  });

  it('gives the follow button the server’s follow state for these people, keeping the rest', async () => {
    readDeviceContacts.mockResolvedValue([sam]);
    matchContacts.mockResolvedValue({
      data: [found('a', ['x'], { is_following: true, follows_you: true, is_private: true })],
      error: null,
    });
    await lookUpContacts();
    expect(setFollowState).toHaveBeenCalledWith({
      followingByMe: { old: true, a: true },
      followsMe: { a: true },
      requestedByMe: { a: false },
      privateById: { a: true },
    });
  });

  it('merges one person found by two calls into one match', async () => {
    const many = Array.from({ length: 2001 }, (_, i) => ({
      id: `c${i}`,
      name: '',
      phones: [`+4477009${String(i).padStart(5, '0')}`],
      emails: [],
    }));
    readDeviceContacts.mockResolvedValue(many);
    matchContacts
      .mockResolvedValueOnce({ data: [found('a', ['h1'])], error: null })
      .mockResolvedValueOnce({ data: [found('a', ['h2'])], error: null });
    const look = await lookUpContacts();
    expect(matchContacts).toHaveBeenCalledTimes(2);
    expect(look.kind === 'found' && look.matches).toEqual([found('a', ['h1', 'h2'])]);
  });

  it('fails with the server’s words; the hourly limit is a known refusal, not reported', async () => {
    readDeviceContacts.mockResolvedValue([sam]);
    matchContacts.mockResolvedValue({
      data: null,
      error: new Error('contact match: too many looks'),
    });
    expect(await lookUpContacts()).toEqual({
      kind: 'failed',
      message: 'contact match: too many looks',
    });
    expect(reportError).not.toHaveBeenCalled();

    matchContacts.mockResolvedValue({ data: null, error: new Error('boom') });
    expect(await lookUpContacts()).toEqual({ kind: 'failed', message: 'boom' });
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('fails with no words when the phone can’t be read (and reports it)', async () => {
    readDeviceContacts.mockResolvedValue(null);
    expect(await lookUpContacts()).toEqual({ kind: 'failed', message: '' });
    readDeviceContacts.mockRejectedValue(new Error('refused'));
    expect(await lookUpContacts()).toEqual({ kind: 'failed', message: '' });
    expect(reportError).toHaveBeenCalledTimes(2);
    expect(matchContacts).not.toHaveBeenCalled();
  });
});
