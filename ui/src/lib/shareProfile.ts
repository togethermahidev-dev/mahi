/**
 * Settings → Share your profile / Copy profile link (switch `profile-links`). The phone's share
 * sheet and the same copy helper as a post, with the profile's own link
 * (togethermahi.com/u/<username>: Mahi opens it on a phone that has it, the website otherwise).
 * Tested in src/lib/__tests__/shareProfile.test.ts.
 */
import { Share } from 'react-native';
import { copyLink } from '@/lib/copyLink';
import { profileShareMessage, profileShareUrl } from '@/lib/mahiLinks';
import { useToastStore } from '@/store/toastStore';
import { track } from '@/lib/analytics';
import { reportError } from '@/lib/sentry';

/** Opens the share sheet with your profile link. True when it was shared. */
export async function shareProfile(username: string): Promise<boolean> {
  try {
    const result = await Share.share({ message: profileShareMessage(username) });
    if (result.action === Share.dismissedAction) return false;
    track('profile_shared', { via: 'share' });
    return true;
  } catch (e) {
    reportError(e, { flow: 'share', action: 'shareProfile' });
    useToastStore.getState().show('Couldn’t open sharing. Try again.');
    return false;
  }
}

/** Copies your profile link, and says whether it worked. */
export function copyProfileLink(username: string): boolean {
  const copied = copyLink(profileShareUrl(username));
  if (copied) track('profile_shared', { via: 'copy' });
  useToastStore.getState().show(copied ? 'Link copied' : 'Couldn’t copy the link. Try again.');
  return copied;
}
