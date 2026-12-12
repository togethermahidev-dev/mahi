/**
 * Mahi's own Instagram share (the local module ui/modules/mahi-social-share), looked up only when
 * this build has it.
 *
 * The module ships with version 1.0.0's first build. Nothing here touches it until
 * `requireOptionalNativeModule('MahiSocialShare')` (null instead of a throw) says it's there, so a
 * build without it just gets the phone's share sheet. Rules in src/lib/socialInvite.ts. Tested in
 * src/lib/__tests__/nativeLoaders.test.ts.
 */
import { requireOptionalNativeModule } from 'expo';
import type { StoryCard } from '@/lib/socialInvite';

export interface SocialShareNative {
  /**
   * iPhone: draws the invite card, puts it (and `link`, as text for a link sticker) on the
   * clipboard for Instagram, and opens the story composer at `url`. False when Instagram isn't on
   * the phone (nothing is copied then).
   */
  shareInstagramStory(url: string, link: string, card: StoryCard): Promise<boolean>;
  /** Android: Instagram's "send to" chat picker with `text` written. False when Instagram is missing. */
  shareInstagramDirect(text: string): Promise<boolean>;
}

let nativeModule: SocialShareNative | null | undefined;

/** The native module, or null on a build without it. Looked up once. */
export function loadSocialShare(): SocialShareNative | null {
  if (nativeModule === undefined) {
    try {
      nativeModule = requireOptionalNativeModule<SocialShareNative>('MahiSocialShare');
    } catch {
      nativeModule = null;
    }
  }
  return nativeModule;
}
