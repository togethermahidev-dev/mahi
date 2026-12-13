/**
 * Push notifications — device side only (permission, Expo token, taps).
 * The server decides what to send and when; see supabase/functions/send-push.
 * When Mahi asks for the permission is decided in ./pushPrimer.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { reportError } from '@/lib/sentry';
import { PUSH_CATEGORIES } from './pushActions';
import type { PushPermission } from './pushPrimer';
import { pushDataFrom, type PushData } from './pushRoute';

// Device-wide, not per account: the phone's permission belongs to the phone.
const PRIMER_ANSWERED_KEY = '@mahi:push_primer_answered';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function isGranted(status: Notifications.NotificationPermissionsStatus): boolean {
  // expo-notifications 58 builds its enums in a form the lint import rule can't read; they are exported (types check them).
  // eslint-disable-next-line import/namespace
  return status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

/** What the phone says about notifications for Mahi — never prompts. */
export async function getPushPermission(): Promise<PushPermission> {
  const status = await Notifications.getPermissionsAsync();
  if (isGranted(status)) return 'granted';
  return status.canAskAgain ? 'undetermined' : 'denied';
}

/** Shows the OS prompt. Resolves true when pushes are allowed. */
export async function requestPushPermission(): Promise<boolean> {
  return isGranted(await Notifications.requestPermissionsAsync());
}

/** Whether Mahi's notifications page has been answered on this device (Turn on, Not now, or Android's back). */
export async function wasPushPrimerAnswered(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(PRIMER_ANSWERED_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function markPushPrimerAnswered(): Promise<void> {
  try {
    await AsyncStorage.setItem(PRIMER_ANSWERED_KEY, '1');
  } catch {
    // Only means the page may show once more.
  }
}

/** This device's Expo push token, or null without permission or on failure. */
export async function getPushToken(): Promise<string | null> {
  try {
    if ((await getPushPermission()) !== 'granted') return null;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        // expo-notifications 58 builds its enums in a form the lint import rule can't read; they are exported (types check them).
        // eslint-disable-next-line import/namespace
        importance: Notifications.AndroidImportance.MAX,
      });
    }
    return (await Notifications.getExpoPushTokenAsync()).data;
  } catch (err) {
    console.log('[push] token unavailable', err);
    reportError(err, { flow: 'push', action: 'getToken', extra: { platform: Platform.OS } });
    return null;
  }
}

export function pushPlatform(): 'ios' | 'android' {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

/** Fires when the OS rotates this device's push token. Returns an unsubscribe. */
export function onPushTokenChange(cb: () => void): () => void {
  const sub = Notifications.addPushTokenListener(() => cb());
  return () => sub.remove();
}

/**
 * Registers the buttons under Mahi's pushes (switch `push-actions` on) or takes them away (off).
 * Only on a build whose notifications module has button sets; never throws.
 */
export async function setPushActions(on: boolean): Promise<void> {
  try {
    if (!requireOptionalNativeModule('ExpoNotificationCategoriesModule')) return;
    for (const category of PUSH_CATEGORIES) {
      if (on) await Notifications.setNotificationCategoryAsync(category.id, category.actions);
      else await Notifications.deleteNotificationCategoryAsync(category.id);
    }
  } catch (err) {
    reportError(err, { flow: 'push', action: 'setPushActions', level: 'warning', extra: { on } });
  }
}

/**
 * Fires when the user taps a push or one of its buttons (`actionId`, see src/lib/pushActions.ts) —
 * including the one that launched the app. The data is checked first (pushDataFrom: a known route,
 * ids that are uuids). Returns an unsubscribe.
 */
export function onPushOpened(cb: (data: PushData, actionId: string) => void): () => void {
  const seen = new Set<string>();
  const handle = (response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    const id = response.notification.request.identifier;
    if (seen.has(id)) return;
    seen.add(id);
    cb(pushDataFrom(response.notification.request.content.data), response.actionIdentifier);
  };
  Notifications.getLastNotificationResponseAsync()
    .then(handle)
    .catch((err) => reportError(err, { flow: 'push', action: 'lastOpened', level: 'warning' }));
  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  return () => sub.remove();
}
