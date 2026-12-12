/**
 * The buttons under a push (switch `push-actions`, default off): a tag and its reminders offer
 * "Open camera", a missed tag "Post a workout", a push about a person "View profile".
 *
 * The server picks the set per kind of push (supabase/functions/send-push/categories.ts, sent as
 * `categoryId`); the phone registers the sets (src/lib/push.ts) and routes a pressed button here.
 * Every button only opens Mahi on a screen, like a tap: none writes anything, and none asks to
 * type a reply (security rule: pushes may only open or fill in).
 *
 * Pure. Tested in src/lib/__tests__/pushActions.test.ts, which also checks the server uses the
 * same set ids.
 */
import { pushDestination, type PushData, type PushDestination } from './pushRoute';

export type PushActionId = 'open-camera' | 'post-workout' | 'view-profile';

export interface PushCategory {
  id: string;
  actions: {
    identifier: PushActionId;
    buttonTitle: string;
    options: { opensAppToForeground: true };
  }[];
}

const OPENS = { opensAppToForeground: true } as const;

export const PUSH_CATEGORIES: readonly PushCategory[] = [
  {
    id: 'mahi.answer',
    actions: [{ identifier: 'open-camera', buttonTitle: 'Open camera', options: OPENS }],
  },
  {
    id: 'mahi.post',
    actions: [{ identifier: 'post-workout', buttonTitle: 'Post a workout', options: OPENS }],
  },
  {
    id: 'mahi.person',
    actions: [{ identifier: 'view-profile', buttonTitle: 'View profile', options: OPENS }],
  },
];

/**
 * Where a push opens for the button pressed (`actionId`). A plain tap, an unknown button, or any
 * button while the switch is off goes where a tap goes (pushDestination).
 */
export function pushActionDestination(
  data: PushData,
  actionId: string | undefined,
  actionsOn: boolean
): PushDestination {
  if (actionsOn) {
    if (actionId === 'open-camera' || actionId === 'post-workout') return 'camera';
    if (actionId === 'view-profile' && data.user_id) return 'profile';
  }
  return pushDestination(data);
}
