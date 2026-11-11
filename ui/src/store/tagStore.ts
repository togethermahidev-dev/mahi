import { create } from 'zustand';
import {
  getLatePost,
  getOpenTags,
  getQuietPost,
  getTagRules,
  getTaggableFriends,
  type LatePost,
  type OpenTag,
} from '@/api';
import { requiredTagCount } from '@/lib/tagRules';
import { reportError } from '@/lib/sentry';

interface TagState {
  /** Tags waiting for this user's post. In memory only — they expire. */
  openTags: OpenTag[];
  /**
   * One late post is open after a missed tag (owner, 2026-11-11); null when not, and when the
   * read failed. In memory only: it ends with the next post.
   */
  latePost: LatePost | null;
  /**
   * One post without a tag is open after 3 days with nothing to answer (owner, 2026-11-11);
   * false when not, and when the read failed. In memory only.
   */
  quietPost: boolean;
  /** server clock − device clock, from the last read. */
  serverOffsetMs: number;
  /** True once this session's first read of open tags has landed. */
  openTagsLoaded: boolean;
  /** The last read failed (no connection): the camera says so, with Try again, not a spinner. */
  openTagsError: boolean;
  /** Tags the next post must carry (the server enforces the same rule). */
  requiredTags: number;
  maxTags: number;
  /** Flag friends nobody has tagged for this many days (server setting). */
  nudgeDays: number;
  isSyncing: boolean;
  syncOpenTags: () => Promise<void>;
  loadRequirement: () => Promise<void>;
  reset: () => void;
}

const initial = {
  openTags: [],
  latePost: null,
  quietPost: false,
  serverOffsetMs: 0,
  openTagsLoaded: false,
  openTagsError: false,
  requiredTags: 0,
  maxTags: 3,
  nudgeDays: 7,
  isSyncing: false,
};

export const useTagStore = create<TagState>((set, get) => ({
  ...initial,

  syncOpenTags: async () => {
    if (get().isSyncing) return;
    set({ isSyncing: true });
    const requestedAt = Date.now();
    const [{ data, error }, late, quiet] = await Promise.all([
      getOpenTags(),
      getLatePost(),
      getQuietPost(),
    ]);
    // A failed late- or quiet-post read (or a server without it yet) means none: the camera keeps
    // waiting.
    if (late.error) console.log('[tagStore] getLatePost failed', late.error.message);
    if (quiet.error) console.log('[tagStore] getQuietPost failed', quiet.error.message);
    set({ latePost: late.data, quietPost: quiet.error ? false : quiet.data });
    if (error) {
      console.log('[tagStore] syncOpenTags failed', error.message);
      reportError(error, { flow: 'tags', action: 'syncOpenTags', extra: { rpc: 'get_open_tags' } });
      set({ openTagsError: true });
    } else if (data) {
      // The server clock rides on each row, so a read with no tags keeps the last known offset.
      const serverNow = data[0]?.server_now;
      set({
        openTags: data,
        serverOffsetMs: serverNow
          ? new Date(serverNow).getTime() - requestedAt
          : get().serverOffsetMs,
        openTagsLoaded: true,
        openTagsError: false,
      });
    }
    set({ isSyncing: false });
  },

  loadRequirement: async () => {
    const [rules, friends] = await Promise.all([getTagRules(), getTaggableFriends('', 100)]);
    if (rules.error || friends.error || !rules.data || !friends.data) {
      console.log(
        '[tagStore] loadRequirement failed',
        rules.error?.message ?? friends.error?.message
      );
      reportError(
        rules.error ?? friends.error ?? new Error('tag rules or friends came back empty'),
        {
          flow: 'tags',
          action: 'loadRequirement',
          extra: { failed: rules.error || !rules.data ? 'getTagRules' : 'getTaggableFriends' },
        }
      );
      return;
    }
    const available = friends.data.filter((f) => !f.has_open_tag).length;
    set({
      maxTags: Math.max(rules.data.tagCount, 1),
      nudgeDays: rules.data.nudgeDays,
      requiredTags: requiredTagCount(rules.data, available),
    });
  },

  reset: () => set(initial),
}));
