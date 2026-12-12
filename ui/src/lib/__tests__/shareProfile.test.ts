/**
 * Settings → Share your profile / Copy profile link (switch `profile-links`): the same share and
 * copy helpers as a post, with the profile's own link.
 */
const shared: { message: string }[] = [];
let shareAction = 'sharedAction';
jest.mock('react-native', () => ({
  Share: {
    sharedAction: 'sharedAction',
    dismissedAction: 'dismissedAction',
    share: async (content: { message: string }) => {
      shared.push(content);
      if (shareAction === 'throw') throw new Error('no sheet');
      return { action: shareAction };
    },
  },
}));
const copied: string[] = [];
let canCopy = true;
jest.mock('@/lib/copyLink', () => ({
  copyLink: (url: string) => {
    if (!canCopy) return false;
    copied.push(url);
    return true;
  },
}));
const toasts: string[] = [];
jest.mock('@/store/toastStore', () => ({
  useToastStore: { getState: () => ({ show: (t: string) => toasts.push(t) }) },
}));
const events: unknown[] = [];
jest.mock('@/lib/analytics', () => ({ track: (...a: unknown[]) => events.push(a) }));
jest.mock('@/lib/sentry', () => ({ reportError: () => undefined }));

import { copyProfileLink, shareProfile } from '@/lib/shareProfile';

beforeEach(() => {
  shared.length = 0;
  copied.length = 0;
  toasts.length = 0;
  events.length = 0;
  shareAction = 'sharedAction';
  canCopy = true;
});

it('shares the profile link with whose profile it is', async () => {
  expect(await shareProfile('sam')).toBe(true);
  expect(shared).toEqual([{ message: 'Follow @sam on Mahi:\nhttps://togethermahi.com/u/sam' }]);
  expect(events).toEqual([['profile_shared', { via: 'share' }]]);
});

it('a closed share sheet is not counted', async () => {
  shareAction = 'dismissedAction';
  expect(await shareProfile('sam')).toBe(false);
  expect(events).toEqual([]);
});

it('says so when sharing could not open', async () => {
  shareAction = 'throw';
  expect(await shareProfile('sam')).toBe(false);
  expect(toasts).toEqual(['Couldn’t open sharing. Try again.']);
});

it('copies the profile link', () => {
  expect(copyProfileLink('sam')).toBe(true);
  expect(copied).toEqual(['https://togethermahi.com/u/sam']);
  expect(toasts).toEqual(['Link copied']);
  expect(events).toEqual([['profile_shared', { via: 'copy' }]]);
});

it('says so when the link could not be copied', () => {
  canCopy = false;
  expect(copyProfileLink('sam')).toBe(false);
  expect(toasts).toEqual(['Couldn’t copy the link. Try again.']);
  expect(events).toEqual([]);
});
