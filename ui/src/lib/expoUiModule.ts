/**
 * The phone's own controls (@expo/ui): Apple's SwiftUI views on iPhone, Material 3 (Jetpack
 * Compose) on Android, and the shared controls that draw one or the other — loaded only when this
 * build has them.
 *
 * OTA updates reach every installed build with the same runtime, including builds made before
 * @expo/ui was added. Importing any @expo/ui entry there would throw at load (its modules call
 * requireNativeModule('ExpoUI') / requireNativeView('ExpoUI', …) at the top level). So nothing
 * imports it at the top level: each loader checks for the native module first and only then
 * requires the package. Keep the app-drawn control as the fallback wherever a loader can return
 * null. Same pattern as `videoModule.ts`.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type * as SwiftUIPackage from '@expo/ui/swift-ui';
import type * as SwiftUIModifiersPackage from '@expo/ui/swift-ui/modifiers';
import type * as ComposePackage from '@expo/ui/jetpack-compose';
import type * as ComposeModifiersPackage from '@expo/ui/jetpack-compose/modifiers';
import type * as NativeControlsPackage from '@expo/ui';

export type SwiftUI = typeof SwiftUIPackage;
export type SwiftUIModifiers = typeof SwiftUIModifiersPackage;
export type Compose = typeof ComposePackage;
export type ComposeModifiers = typeof ComposeModifiersPackage;
/** The shared controls: one component, SwiftUI on iPhone and Material 3 on Android. */
export type NativeControls = typeof NativeControlsPackage;

let nativePresent: boolean | undefined;
let swiftLoaded: { ui: SwiftUI; modifiers: SwiftUIModifiers } | null | undefined;
let composeLoaded: { ui: Compose; modifiers: ComposeModifiers } | null | undefined;
let controlsLoaded: NativeControls | null | undefined;

/** True on an iPhone or Android build that has @expo/ui's native module ('ExpoUI'). */
export function hasNativeControls(): boolean {
  if (nativePresent === undefined) {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
      nativePresent = false;
    } else {
      try {
        nativePresent = requireOptionalNativeModule('ExpoUI') != null;
      } catch {
        nativePresent = false;
      }
    }
  }
  return nativePresent;
}

/**
 * True on an iPhone build that has @expo/ui's native module. iPhone only, as before Android had
 * native controls: the SwiftUI paths and their rule files ask this.
 */
export function hasNativeExpoUI(): boolean {
  return Platform.OS === 'ios' && hasNativeControls();
}

/** @expo/ui's SwiftUI views and modifiers (iPhone), or null without them. Required once. */
export function loadSwiftUI(): { ui: SwiftUI; modifiers: SwiftUIModifiers } | null {
  if (swiftLoaded !== undefined) return swiftLoaded;
  if (!hasNativeExpoUI()) return (swiftLoaded = null);
  try {
    swiftLoaded = {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ui: require('@expo/ui/swift-ui') as SwiftUI,
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      modifiers: require('@expo/ui/swift-ui/modifiers') as SwiftUIModifiers,
    };
  } catch {
    swiftLoaded = null;
  }
  return swiftLoaded;
}

/** @expo/ui's Material 3 views and modifiers (Android), or null without them. Required once. */
export function loadCompose(): { ui: Compose; modifiers: ComposeModifiers } | null {
  if (composeLoaded !== undefined) return composeLoaded;
  if (Platform.OS !== 'android' || !hasNativeControls()) return (composeLoaded = null);
  try {
    composeLoaded = {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ui: require('@expo/ui/jetpack-compose') as Compose,
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      modifiers: require('@expo/ui/jetpack-compose/modifiers') as ComposeModifiers,
    };
  } catch {
    composeLoaded = null;
  }
  return composeLoaded;
}

/**
 * The shared controls (Switch, Picker, Checkbox, BottomSheet, ListItem, …), each drawn by the
 * phone: SwiftUI on iPhone, Material 3 on Android. Null without the native module. Required once.
 */
export function loadNativeControls(): NativeControls | null {
  if (controlsLoaded !== undefined) return controlsLoaded;
  if (!hasNativeControls()) return (controlsLoaded = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    controlsLoaded = require('@expo/ui') as NativeControls;
  } catch {
    controlsLoaded = null;
  }
  return controlsLoaded;
}
