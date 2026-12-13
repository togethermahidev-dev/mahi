/**
 * "You might know them", the setup screen after the share link (owner, 2026-12-13, like Bump's):
 * the people in your contacts who are on Mahi, each with Follow. Loads fresh each time, never kept
 * on the phone; a short line when contacts were refused or nobody was found.
 */
import {
  MATES_EMPTY,
  anyFollowed,
  mateButtonLabel,
  matesAccess,
  matesFooterLabel,
  matesView,
  matesWayOut,
  mightKnowAccounts,
} from '../mightKnow';
import type { DeviceContact, MatchedAccount } from '../contactMatch';

const account = (id: string, extra: Partial<MatchedAccount> = {}): MatchedAccount => ({
  id,
  username: `user_${id}`,
  display_name: null,
  avatar_url: null,
  is_following: false,
  follows_you: false,
  matched_hashes: [`h-${id}`],
  ...extra,
});

describe('who shows', () => {
  it('only the people on Mahi, each with the name they have in your contacts', () => {
    const contacts: DeviceContact[] = [
      { id: 'c1', name: 'Sam Gym', phones: ['07700 900001'], emails: [] },
      { id: 'c2', name: 'Not on Mahi', phones: ['07700 900002'], emails: [] },
    ];
    const rows = mightKnowAccounts({
      contacts,
      matches: [account('a'), account('b')],
      contactIdsByHash: { 'h-a': ['c1'] },
    });
    expect(rows.map((r) => [r.account.id, r.contactName])).toEqual([
      ['a', 'Sam Gym'],
      ['b', null],
    ]);
  });

  it('nobody when nobody matched', () => {
    expect(mightKnowAccounts({ contacts: [], matches: [], contactIdsByHash: {} })).toEqual([]);
  });
});

describe('the follow button', () => {
  it('says + Follow (or + Follow back), then what the server committed', () => {
    expect(mateButtonLabel(false, false, false)).toBe('+ Follow');
    expect(mateButtonLabel(false, true, false)).toBe('+ Follow back');
    expect(mateButtonLabel(true, false, false)).toBe('Following');
    expect(mateButtonLabel(true, true, false)).toBe('Friends');
  });

  it('a private account answers with Requested', () => {
    expect(mateButtonLabel(false, false, true)).toBe('Requested');
  });
});

describe('the footer', () => {
  it('says Continue without following until someone is followed or asked', () => {
    expect(matesFooterLabel(false)).toBe('Continue without following');
    expect(matesFooterLabel(true)).toBe('Continue');
  });

  it('counts a follow or a waiting request among the people shown', () => {
    const shown = [account('a'), account('b')];
    expect(anyFollowed(shown, {}, {})).toBe(false);
    expect(anyFollowed(shown, { a: true }, {})).toBe(true);
    expect(anyFollowed(shown, {}, { b: true })).toBe(true);
    expect(anyFollowed(shown, { someoneElse: true }, {})).toBe(false);
    // The server's own answer counts until the follow store has its own.
    expect(anyFollowed([account('c', { is_following: true })], {}, {})).toBe(true);
    expect(anyFollowed([account('c', { is_following: true })], { c: false }, {})).toBe(false);
  });
});

describe('what the screen shows', () => {
  it('a loading state first, while the permission is read and while the look runs', () => {
    expect(matesView(null, 'idle', 0)).toBe('loading');
    expect(matesView('granted', 'idle', 0)).toBe('loading');
    expect(matesView('granted', 'loading', 0)).toBe('loading');
  });

  it('the fresh list, or a friendly line when nobody was found', () => {
    expect(matesView('granted', 'ready', 2)).toBe('list');
    expect(matesView('granted', 'ready', 0)).toBe('nobody');
  });

  it('a friendly line when contacts were refused or never allowed (it never asks here)', () => {
    expect(matesView('denied', 'idle', 0)).toBe('refused');
    expect(matesView('ask', 'idle', 0)).toBe('refused');
  });

  it('what failed', () => {
    expect(matesView('granted', 'error', 0)).toBe('error');
  });

  it('has a short line for each empty case', () => {
    expect(MATES_EMPTY.nobody).toMatch(/\S/);
    expect(MATES_EMPTY.refused).toMatch(/\S/);
  });
});

describe('the contacts permission, as this screen reads it', () => {
  it('allowed (iPhone’s limited access too) looks; refused or never asked shows the short line', () => {
    expect(matesAccess({ answer: 'allowed', canAskAgain: true })).toBe('granted');
    expect(matesAccess({ answer: 'refused', canAskAgain: true })).toBe('denied');
    expect(matesAccess({ answer: 'unasked', canAskAgain: true })).toBe('ask');
  });
});

describe('matesWayOut', () => {
  it('offers your link when nobody was found or contacts are off', () => {
    expect(matesWayOut('nobody', 'granted')).toEqual({ link: true, settings: false });
    expect(matesWayOut('refused', 'denied')).toEqual({ link: true, settings: true });
  });
  it('offers Settings only when contacts were refused', () => {
    expect(matesWayOut('refused', 'ask')).toEqual({ link: true, settings: false });
  });
  it('adds nothing to a list, a wait or an error', () => {
    for (const view of ['list', 'loading', 'error'] as const) {
      expect(matesWayOut(view, 'granted')).toEqual({ link: false, settings: false });
    }
  });
});
