/**
 * Android's own sheets, toasts and menus (Material 3, drawn by Jetpack Compose through @expo/ui):
 * which one shows. The iPhone keeps what it has. A build without the phone's own controls keeps
 * our own, unchanged: OTA updates reach builds made before they were added.
 * Pure, so it runs under the node-only tests; the views are ToastHost and MessageHoldMenu.
 */
import { WAIT } from '@/constants/tokens';

/**
 * The toast: Material's snackbar on Android with the phone's own controls. iOS has no toast of
 * its own, so the iPhone keeps ours (in its own window above sheets).
 */
export function toastKind(platform: string, hasCompose: boolean): 'material' | 'ours' {
  return platform === 'android' && hasCompose ? 'material' : 'ours';
}

/**
 * How long the snackbar stays, in ms: as long as ours. Material's own times (4 s or 10 s) would
 * stretch most toasts, so it is shown until we close it. One with a button stays the most while a
 * screen reader is on, so it can be found by touch.
 */
export function toastStays(durationMs: number, hasAction: boolean, screenReader: boolean): number {
  return hasAction && screenReader ? Math.max(durationMs, WAIT.toastMax) : durationMs;
}

/** Holding a message: Apple's context menu, Material's menu, or our own sheet. */
export function holdMenuKind(
  platform: string,
  has: { swiftUI: boolean; compose: boolean }
): 'apple' | 'material' | 'ours' {
  if (platform === 'ios' && has.swiftUI) return 'apple';
  if (platform === 'android' && has.compose) return 'material';
  return 'ours';
}
