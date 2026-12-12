import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { isCameraLink } from '@/lib/liveTag';
import { onPushOpened, setPushActions } from '@/lib/push';
import { pushActionDestination } from '@/lib/pushActions';
import type { PushData } from '@/lib/pushRoute';
import { isFlagOn, useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useNotificationsStore } from '@/store';
import { track } from '@/lib/analytics';

export interface PushRoutes {
  openProfile: (userId: string) => void;
  openNotifications: () => void;
  openCamera: () => void;
  openMessages: () => void;
}

/**
 * Sends a tapped push to the screen it is about, and marks its notification read. A tap on the
 * Live Activity or the home-screen widget (mahi://camera) opens the camera too. With the switch
 * `push-actions` on, pushes carry buttons (src/lib/pushActions.ts) and a pressed button opens its
 * screen; buttons only open, never write.
 */
export function usePushRouting(routes: PushRoutes): void {
  const routesRef = useRef(routes);
  useEffect(() => {
    routesRef.current = routes;
  });

  const actionsOn = useFeatureFlag('push-actions');
  useEffect(() => {
    void setPushActions(actionsOn);
  }, [actionsOn]);

  useEffect(
    () =>
      onPushOpened((data: PushData, actionId: string) => {
        track('push_opened', { route: data.route ?? 'post' });
        if (data.notification_id) {
          useNotificationsStore.getState().markRead(data.notification_id);
        }
        const to = pushActionDestination(data, actionId, isFlagOn('push-actions'));
        if (to === 'profile' && data.user_id) routesRef.current.openProfile(data.user_id);
        else if (to === 'camera') routesRef.current.openCamera();
        else if (to === 'messages') routesRef.current.openMessages();
        else routesRef.current.openNotifications();
      }),
    []
  );

  useEffect(() => {
    const take = (url: string | null) => {
      if (isCameraLink(url)) routesRef.current.openCamera();
    };
    Linking.getInitialURL()
      .then((url) => take(url ?? null))
      .catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => take(url));
    return () => sub.remove();
  }, []);
}
