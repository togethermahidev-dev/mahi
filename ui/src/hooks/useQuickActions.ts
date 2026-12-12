import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as QuickActions from 'expo-quick-actions';
import { quickActionItems, quickActionToRun, type QuickAction } from '@/lib/quickActions';
import { isFlagOn, useFeatureFlag } from '@/hooks/useFeatureFlag';
import { reportError } from '@/lib/sentry';

export type QuickActionRoutes = Record<QuickAction, () => void>;

/**
 * The actions on a long press of Mahi's app icon (switch `quick-actions`): sets them while the
 * switch is on and clears them when it's off; a pressed one only opens its page, like a link.
 * On a build without the package the calls do nothing (expo-quick-actions checks for itself).
 * Mounted once, beside the push routing.
 */
export function useQuickActions(routes: QuickActionRoutes): void {
  const on = useFeatureFlag('quick-actions');
  const routesRef = useRef(routes);
  useEffect(() => {
    routesRef.current = routes;
  });

  useEffect(() => {
    QuickActions.setItems(quickActionItems(Platform.OS, on)).catch((err: unknown) =>
      reportError(err, { flow: 'startup', action: 'setQuickActions', level: 'warning' })
    );
  }, [on]);

  useEffect(() => {
    const run = (action: { id: string } | null | undefined) => {
      const page = quickActionToRun(action);
      if (page && isFlagOn('quick-actions')) routesRef.current[page]();
    };
    run(QuickActions.initial);
    const sub = QuickActions.addListener(run);
    return () => sub.remove();
  }, []);
}
