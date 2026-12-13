/**
 * Where a tapped push opens. The server sets `route` in each push's data (see
 * supabase/functions/send-push and the migrations that queue pushes). Pure, so it is unit-tested;
 * the hook is src/hooks/usePushRouting.ts.
 */

/** What the server puts in a push's `data`. */
export type PushData = {
  /** `notifications`: "@x wants to follow you" (private accounts); anything unknown lands there too. */
  route?: 'post' | 'profile' | 'camera' | 'conversation' | 'notifications';
  post_id?: string | null;
  user_id?: string;
  conversation_id?: string;
  notification_id?: string;
};

export type PushDestination = 'profile' | 'camera' | 'messages' | 'notifications';

const ROUTES: readonly NonNullable<PushData['route']>[] = [
  'post',
  'profile',
  'camera',
  'conversation',
  'notifications',
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_FIELDS = ['post_id', 'user_id', 'conversation_id', 'notification_id'] as const;

/**
 * A push's data as the app may use it (docs/security.md, links and hand-offs are untrusted): a
 * route from the fixed list and ids that are uuids. Anything else (a made-up route, an id that
 * isn't one, any other field) is dropped, so a forged push opens at most the notifications list.
 */
export function pushDataFrom(raw: unknown): PushData {
  if (!raw || typeof raw !== 'object') return {};
  const v = raw as Record<string, unknown>;
  const data: PushData = {};
  if (ROUTES.includes(v.route as NonNullable<PushData['route']>)) {
    data.route = v.route as PushData['route'];
  }
  for (const key of ID_FIELDS) {
    const id = v[key];
    if (typeof id === 'string' && UUID.test(id)) data[key] = id;
  }
  return data;
}

export function pushDestination(data: PushData): PushDestination {
  if (data.route === 'profile' && data.user_id) return 'profile';
  if (data.route === 'camera') return 'camera';
  if (data.route === 'conversation') return 'messages';
  return 'notifications';
}
