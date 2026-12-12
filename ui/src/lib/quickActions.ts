/**
 * The actions on a long press of Mahi's app icon: Post a workout (the camera), Find mates (Find
 * friends in your contacts, over the Camera page) and Messages. Each only opens a page, like the
 * other ways into Mahi from outside (src/lib/appActions.ts).
 *
 * Not wired yet: the phone side needs a package added in the next native build, then a hook that
 * sets these items when its switch is on and runs `quickActionToRun` on the one pressed.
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
