import { useTagStore } from '@/store';
import type { LatePost, OpenTag } from '@/api';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';

export interface UseOpenTagsResult {
  openTags: OpenTag[];
  /** server clock − device clock, from the last read. */
  serverOffsetMs: number;
  /** This session's first read has landed (until then, don't word anything from the tags). */
  loaded: boolean;
  /**
   * One late post is open after a missed tag (owner, 2026-11-11): the deadline missed and whose
   * tag it was. Null when not, and while the `late-posts` switch is off.
   */
  late: LatePost | null;
  /** One post without a tag is open after 3 days (owner, 2026-11-11); false while `quiet-posts` is off. */
  quiet: boolean;
}

/**
 * Tags waiting for the user's post. App.tsx reads them on sign-in and whenever the app comes to
 * the foreground; this only watches the store.
 */
export function useOpenTags(): UseOpenTagsResult {
  const openTags = useTagStore((s) => s.openTags);
  const serverOffsetMs = useTagStore((s) => s.serverOffsetMs);
  const loaded = useTagStore((s) => s.openTagsLoaded);
  const latePost = useTagStore((s) => s.latePost);
  const late = useFeatureFlag('late-posts') ? latePost : null;
  const quietPost = useTagStore((s) => s.quietPost);
  const quiet = useFeatureFlag('quiet-posts') && quietPost;
  return { openTags, serverOffsetMs, loaded, late, quiet };
}
