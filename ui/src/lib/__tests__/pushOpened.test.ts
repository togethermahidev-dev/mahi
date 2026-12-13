/**
 * A tapped push reaches the app's screens only after its data is checked (S-062): ids that are
 * not ids never get as far as opening a profile or marking a notification read.
 */
import { onPushOpened } from '@/lib/push';

type Response = {
  actionIdentifier: string;
  notification: { request: { identifier: string; content: { data: unknown } } };
};
let tapped: ((r: Response) => void) | undefined;

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  addNotificationResponseReceivedListener: (cb: (r: Response) => void) => {
    tapped = cb;
    return { remove: jest.fn() };
  },
}));
jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));
jest.mock('@/lib/sentry', () => ({ reportError: jest.fn() }));

const response = (id: string, data: unknown): Response => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { request: { identifier: id, content: { data } } },
});

it('hands on only a known route and real ids', () => {
  const cb = jest.fn();
  const stop = onPushOpened(cb);
  const user = '0b8e2f5a-3c1d-4e6f-9a7b-1c2d3e4f5a6b';
  tapped?.(response('n1', { route: 'profile', user_id: user, notification_id: 'not-an-id' }));
  tapped?.(response('n2', { route: 'evil', user_id: 'javascript:alert(1)' }));
  expect(cb.mock.calls).toEqual([
    [{ route: 'profile', user_id: user }, 'expo.modules.notifications.actions.DEFAULT'],
    [{}, 'expo.modules.notifications.actions.DEFAULT'],
  ]);
  stop();
});
