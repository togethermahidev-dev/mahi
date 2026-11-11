/**
 * Open tags expire, so the feed waits for this session's first server read before it words the
 * lock — `openTagsLoaded` says when that read has landed.
 */
jest.mock('@/api', () => ({
  getOpenTags: jest.fn(),
  getLatePost: jest.fn(),
  getQuietPost: jest.fn(),
  getTagRules: jest.fn(),
  getTaggableFriends: jest.fn(),
}));
jest.mock('@/lib/sentry', () => ({ reportError: jest.fn() }));

import { getLatePost, getOpenTags, getQuietPost } from '@/api';
import { reportError } from '@/lib/sentry';
import { useTagStore } from '@/store/tagStore';

const mockGetOpenTags = getOpenTags as jest.Mock;
const mockGetLatePost = getLatePost as jest.Mock;
const mockGetQuietPost = getQuietPost as jest.Mock;

beforeEach(() => {
  useTagStore.getState().reset();
  mockGetOpenTags.mockReset();
  mockGetLatePost.mockReset();
  mockGetLatePost.mockResolvedValue({ data: null, error: null });
  mockGetQuietPost.mockReset();
  mockGetQuietPost.mockResolvedValue({ data: false, error: null });
  (reportError as jest.Mock).mockClear();
});

describe('openTagsLoaded', () => {
  it('is false until the first read lands, then true', async () => {
    expect(useTagStore.getState().openTagsLoaded).toBe(false);
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().openTagsLoaded).toBe(true);
  });

  it('stays false when the read fails', async () => {
    mockGetOpenTags.mockResolvedValue({ data: null, error: new Error('offline') });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().openTagsLoaded).toBe(false);
  });

  it('goes back to false on reset (sign-out)', async () => {
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    await useTagStore.getState().syncOpenTags();
    useTagStore.getState().reset();
    expect(useTagStore.getState().openTagsLoaded).toBe(false);
  });
});

describe('openTagsError', () => {
  it('is set when the read fails, so the camera can say so instead of spinning', async () => {
    mockGetOpenTags.mockResolvedValue({ data: null, error: new Error('offline') });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().openTagsError).toBe(true);
  });

  it('reports the failed read to Sentry', async () => {
    const error = new Error('offline');
    mockGetOpenTags.mockResolvedValue({ data: null, error });
    await useTagStore.getState().syncOpenTags();
    expect(reportError).toHaveBeenCalledWith(
      error,
      expect.objectContaining({ flow: 'tags', action: 'syncOpenTags' })
    );
  });

  it('clears once a read lands', async () => {
    mockGetOpenTags.mockResolvedValue({ data: null, error: new Error('offline') });
    await useTagStore.getState().syncOpenTags();
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().openTagsError).toBe(false);
  });

  it('is false before any read and after reset', async () => {
    expect(useTagStore.getState().openTagsError).toBe(false);
    mockGetOpenTags.mockResolvedValue({ data: null, error: new Error('offline') });
    await useTagStore.getState().syncOpenTags();
    useTagStore.getState().reset();
    expect(useTagStore.getState().openTagsError).toBe(false);
  });
});

describe('serverOffsetMs', () => {
  const deviceNow = Date.parse('2026-10-01T12:00:00.000Z');
  const MINUTE = 60 * 1000;

  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(deviceNow));
  afterEach(() => jest.restoreAllMocks());

  it('keeps the last known offset when a read returns no tags', async () => {
    // The server clock rides on each tag row, so a read with no rows carries no clock.
    mockGetOpenTags.mockResolvedValue({
      data: [{ server_now: new Date(deviceNow + MINUTE).toISOString() }],
      error: null,
    });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().serverOffsetMs).toBe(MINUTE);

    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().serverOffsetMs).toBe(MINUTE);
  });
});

describe('latePost — one late post after a missed tag (owner, 2026-11-11)', () => {
  const late = {
    missed_deadline: '2026-11-09T07:00:00.000Z',
    tagger_username: 'sam',
    server_now: '2026-11-11T07:00:00.000Z',
  };

  it('is read with the open tags, fresh each time', async () => {
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    mockGetLatePost.mockResolvedValue({ data: late, error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().latePost).toEqual(late);

    mockGetLatePost.mockResolvedValue({ data: null, error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().latePost).toBeNull();
  });

  it('a failed read means none (the camera keeps waiting), and the tags still load', async () => {
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    mockGetLatePost.mockResolvedValue({ data: null, error: new Error('no such function') });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().latePost).toBeNull();
    expect(useTagStore.getState().openTagsLoaded).toBe(true);
  });

  it('is cleared on reset (sign-out)', async () => {
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    mockGetLatePost.mockResolvedValue({ data: late, error: null });
    await useTagStore.getState().syncOpenTags();
    useTagStore.getState().reset();
    expect(useTagStore.getState().latePost).toBeNull();
  });
});

describe('quietPost — one post after 3 days with no tag (owner, 2026-11-11)', () => {
  it('is read with the open tags, fresh each time', async () => {
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    mockGetQuietPost.mockResolvedValue({ data: true, error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().quietPost).toBe(true);

    mockGetQuietPost.mockResolvedValue({ data: false, error: null });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().quietPost).toBe(false);
  });

  it('a failed read means none, and it is cleared on reset', async () => {
    mockGetOpenTags.mockResolvedValue({ data: [], error: null });
    mockGetQuietPost.mockResolvedValue({ data: false, error: new Error('no such function') });
    await useTagStore.getState().syncOpenTags();
    expect(useTagStore.getState().quietPost).toBe(false);

    mockGetQuietPost.mockResolvedValue({ data: true, error: null });
    await useTagStore.getState().syncOpenTags();
    useTagStore.getState().reset();
    expect(useTagStore.getState().quietPost).toBe(false);
  });
});
