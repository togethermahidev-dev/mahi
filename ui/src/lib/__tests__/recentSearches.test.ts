import { emptySearchView, withoutPerson } from '@/lib/recentSearches';

// What search shows before you type (owner, 2026-12-12): with recent searches on, a loading state
// while the list is read, then the list; with none, or the read failed, or the switch off, the
// usual "Find friends" line. Never an old list that swaps to a new one.
describe('emptySearchView', () => {
  it('switch off: the usual line, whatever the list', () => {
    expect(emptySearchView({ enabled: false, status: 'ready', count: 3 })).toBe('hint');
    expect(emptySearchView({ enabled: false, status: 'loading', count: 0 })).toBe('hint');
  });

  it('while the list is read: a loading state', () => {
    expect(emptySearchView({ enabled: true, status: 'loading', count: 0 })).toBe('loading');
    expect(emptySearchView({ enabled: true, status: 'loading', count: 5 })).toBe('loading');
  });

  it('a list: the list', () => {
    expect(emptySearchView({ enabled: true, status: 'ready', count: 1 })).toBe('recent');
  });

  it('no one yet, or the read failed: the usual line', () => {
    expect(emptySearchView({ enabled: true, status: 'ready', count: 0 })).toBe('hint');
    expect(emptySearchView({ enabled: true, status: 'failed', count: 0 })).toBe('hint');
  });
});

describe('withoutPerson', () => {
  it('takes one person out and keeps the order', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(withoutPerson(list, 'b')).toEqual([{ id: 'a' }, { id: 'c' }]);
  });

  it('someone not in the list changes nothing', () => {
    const list = [{ id: 'a' }];
    expect(withoutPerson(list, 'z')).toEqual([{ id: 'a' }]);
  });
});
