import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { findPostOwner, findProfileId } from '@/api/links';
import { openMahiLink, parseMahiLink } from '@/lib/mahiLinks';
import { track } from '@/lib/analytics';
import { useAuthStore } from '@/store';
import { useToastStore } from '@/store/toastStore';

export interface MahiLinkRoutes {
  openPost: (ownerId: string, postId: string) => void;
  openProfile: (userId: string) => void;
  openOwnProfile: () => void;
}

/** The link Mahi was opened with is acted on once, even if the pages mount again. */
let openingLinkTaken = false;

/**
 * Post links (togethermahi.com/p/<id>) open that post, profile links (togethermahi.com/u/<username>)
 * open that profile: one that opened Mahi cold, or one that arrived while it was running. Only
 * reads and opens (src/lib/mahiLinks.ts); mounted once, beside the push routing, so someone is
 * signed in.
 */
export function useMahiLinks(routes: MahiLinkRoutes): void {
  const routesRef = useRef(routes);
  useEffect(() => {
    routesRef.current = routes;
  });

  useEffect(() => {
    const take = (url: string | null, cold: boolean) => {
      const link = parseMahiLink(url);
      if (!link) return;
      track('link_opened', { kind: link.kind, cold });
      void openMahiLink(link, {
        myId: useAuthStore.getState().user?.id ?? null,
        findPostOwner,
        findProfileId,
        openPost: (ownerId, postId) => routesRef.current.openPost(ownerId, postId),
        openProfile: (userId) => routesRef.current.openProfile(userId),
        openOwnProfile: () => routesRef.current.openOwnProfile(),
        say: (text) => useToastStore.getState().show(text),
      });
    };
    if (!openingLinkTaken) {
      openingLinkTaken = true;
      Linking.getInitialURL()
        .then((url) => take(url ?? null, true))
        .catch(() => {});
    }
    const sub = Linking.addEventListener('url', ({ url }) => take(url, false));
    return () => sub.remove();
  }, []);
}
