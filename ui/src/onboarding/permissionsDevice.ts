/**
 * The phone side of "Mahi needs a few permissions" (rules: src/lib/permissionRows.ts). Each row
 * reads and asks through the code the app already uses for it:
 * - Notifications: the push store (src/store/pushStore.ts), so an allowed phone's push token is
 *   saved to the account straight away, and the later "turn on notifications" page (PushPrimer)
 *   counts as answered and stays away.
 * - Contacts: src/lib/contactsModule.ts (no row on a build without the contacts module).
 * - Camera, then microphone: expo-camera, as the camera page asks.
 */
import { Camera } from 'expo-camera';
import * as Notifications from 'expo-notifications';
import { getPushPermission, markPushPrimerAnswered, requestPushPermission } from '@/lib/push';
import { loadContacts } from '@/lib/contactsModule';
import { track } from '@/lib/analytics';
import { reportError } from '@/lib/sentry';
import {
  bothReadings,
  notificationReading,
  phoneReading,
  type PermissionKey,
  type PhoneReading,
} from '@/lib/permissionRows';
import { usePushStore } from '@/store';

/** The rows this build can ask for. */
export function availablePermissions(): Record<PermissionKey, boolean> {
  return { notifications: true, contacts: loadContacts() != null, camera: true };
}

/** What the phone says now. Never shows the phone's box. */
export async function readPermission(key: PermissionKey): Promise<PhoneReading> {
  if (key === 'notifications') {
    const p = await Notifications.getPermissionsAsync();
    // expo-notifications 58 builds its enums in a form the lint import rule can't read.
    // eslint-disable-next-line import/namespace
    return notificationReading(p, p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL);
  }
  if (key === 'contacts') {
    const sdk = loadContacts();
    if (!sdk) return { answer: 'refused', canAskAgain: false };
    return phoneReading(await sdk.getPermissionsAsync());
  }
  const [camera, mic] = await Promise.all([
    Camera.getCameraPermissionsAsync(),
    Camera.getMicrophonePermissionsAsync(),
  ]);
  return bothReadings(phoneReading(camera), phoneReading(mic));
}

/**
 * Shows the phone's box (the camera row: the camera's, then the microphone's) and says how it was
 * answered. Anything but yes after asking is a no.
 */
export async function askPermission(key: PermissionKey): Promise<PhoneReading> {
  let reading: PhoneReading;
  if (key === 'notifications') {
    await askNotifications();
    reading = await readPermission(key);
  } else if (key === 'contacts') {
    const sdk = loadContacts();
    reading = sdk ? phoneReading(await sdk.requestPermissionsAsync()) : await readPermission(key);
  } else {
    const camera = await Camera.requestCameraPermissionsAsync();
    const mic = await Camera.requestMicrophonePermissionsAsync();
    reading = bothReadings(phoneReading(camera), phoneReading(mic));
  }
  return reading.answer === 'unasked' ? { answer: 'refused', canAskAgain: true } : reading;
}

/**
 * The phone's notifications box. The answer is read as soon as the box closes; saving this
 * phone's push token to the account runs in the background (it can be slow, and the screen must
 * never wait on it). Counts as the later notifications page's answer, so that page stays away.
 */
async function askNotifications(): Promise<void> {
  const push = usePushStore.getState();
  const first = !push.primerAnswered;
  if (first) await markPushPrimerAnswered();
  const granted = await requestPushPermission();
  usePushStore.setState({ permission: await getPushPermission(), primerAnswered: true });
  if (first) track('push_primer_answered', { choice: 'allow', granted });
  if (granted) {
    usePushStore
      .getState()
      .register()
      .catch((err) => reportError(err, { flow: 'setup', action: 'registerPush', level: 'warning' }));
  }
}
