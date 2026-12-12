/**
 * The actions on a long press of Mahi's app icon: Post a workout (the camera), Find mates (Find
 * friends in your contacts, over the Camera page) and Messages. Each only opens a page, like the
 * other ways into Mahi from outside (src/lib/appActions.ts).
 *
 * Set on the phone by src/hooks/useQuickActions.ts (package expo-quick-actions, build 1.0.0+;
 * switch `quick-actions`), which runs `quickActionToRun` on the one pressed.
 *
 * Pure. Tested in src/lib/__tests__/quickActions.test.ts.
 */

export type QuickAction = 'camera' | 'find-mates' | 'messages';

export const QUICK_ACTIONS: readonly { id: QuickAction; title: string; icon: string }[] = [
  { id: 'camera', title: 'Post a workout', icon: 'symbol:camera' },
  { id: 'find-mates', title: 'Find mates', icon: 'symbol:person.2' },
  { id: 'messages', title: 'Messages', icon: 'symbol:bubble.left' },
];

const IDS = new Set<string>(QUICK_ACTIONS.map((a) => a.id));

/** The page a pressed icon action opens, or null for anything else. */
export function quickActionToRun(action: { id: string } | null | undefined): QuickAction | null {
  return action && IDS.has(action.id) ? (action.id as QuickAction) : null;
}

/** The items to set on the app icon: none with the switch off; Apple symbols only on iPhone. */
export function quickActionItems(
  platform: string,
  on: boolean
): { id: QuickAction; title: string; icon: string | null }[] {
  if (!on) return [];
  return QUICK_ACTIONS.map((a) => ({ ...a, icon: platform === 'ios' ? a.icon : null }));
}
