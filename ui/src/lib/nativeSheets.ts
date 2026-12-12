/**
 * Android's own sheets, toasts and menus (Material 3, drawn by Jetpack Compose through @expo/ui):
 * which one shows. The iPhone keeps what it has. A build without the phone's own controls keeps
 * our own, unchanged: OTA updates reach builds made before they were added.
 * Pure, so it runs under the node-only tests; the views are ToastHost and MessageHoldMenu.
 */
import { NATIVE_SHEETS } from '@/constants/tokens';

export type SnackbarLength = 'short' | 'long';

/**
 * The toast: Material's snackbar on Android with the phone's own controls. iOS has no toast of
 * its own, so the iPhone keeps ours (in its own window above sheets).
 */
export function toastKind(platform: string, hasCompose: boolean): 'material' | 'ours' {
  return platform === 'android' && hasCompose ? 'material' : 'ours';
}

/**
 * How long the snackbar stays. Material's times are fixed, so a toast takes the shortest that is
 * never sooner than ours would go (src/lib/toast.ts: long enough to read).
 */
export function snackbarDuration(durationMs: number): SnackbarLength {
  return durationMs <= NATIVE_SHEETS.snackbarShortMs ? 'short' : 'long';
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
