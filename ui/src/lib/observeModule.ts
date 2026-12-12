/**
 * Start-up timing (expo-observe), loaded only when this build has it.
 *
 * The package calls requireNativeModule('ExpoObserve') and, through expo-app-metrics,
 * requireNativeModule('ExpoAppMetrics') at its top level, so requiring it on a build without them
 * throws at load. Nothing imports it at the top level: `loadObserve()` checks for both native
 * modules first and only then requires the package. No module = the app exactly as before.
 *
 * What it sends: how long the app takes to open and to become usable, from release builds only
 * (debug builds never send). No account id, name or other personal data is passed to it.
 * Same pattern as contactsModule.ts. Tested in src/lib/__tests__/nativeLoaders.test.ts.
 */
import { createElement, type ComponentType, type ReactElement } from 'react';
import { requireOptionalNativeModule } from 'expo';

/** The parts of the package Mahi uses (typed here so this file builds without it). */
export interface ObserveSdk {
  Observe: { configure: (config: { errorHandlingEnabled?: boolean }) => void };
  // Returns a component taking the same props (typed as the same component for the caller).
  ObserveRoot: { wrap: <C>(component: C) => C };
  ObserveInteractiveMarker: ComponentType<Record<string, never>>;
}

let nativePresent: boolean | undefined;
let loaded: ObserveSdk | null | undefined;

/** True on a build that has expo-observe's native modules. */
export function hasNativeObserve(): boolean {
  if (nativePresent === undefined) {
    try {
      nativePresent =
        requireOptionalNativeModule('ExpoObserve') != null &&
        requireOptionalNativeModule('ExpoAppMetrics') != null;
    } catch {
      nativePresent = false;
    }
  }
  return nativePresent;
}

/** expo-observe, or null without it. Required once, on first use. */
export function loadObserve(): ObserveSdk | null {
  if (loaded !== undefined) return loaded;
  if (!hasNativeObserve()) {
    loaded = null;
    return loaded;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('expo-observe') as ObserveSdk;
  } catch {
    loaded = null;
  }
  return loaded;
}

/**
 * The app's root, timed from launch to first drawing; unchanged on a build without the module.
 * Called once, at module scope, before anything is drawn (configure must run before mount).
 * Error recording is off: crashes go to the crash reporter only, so no error message (which can
 * hold what someone typed) travels with the timings.
 */
export function withObserveRoot<C extends ComponentType<never>>(component: C): C {
  const sdk = loadObserve();
  if (!sdk) return component;
  try {
    sdk.Observe.configure({ errorHandlingEnabled: false });
  } catch {
    // Timings with the package's default settings are still fine.
  }
  return sdk.ObserveRoot.wrap(component);
}

/**
 * Drawn once the first real screen is up (welcome, sign-up, the camera or the update screen):
 * marks the moment the app became usable. Only the first one per launch counts.
 */
export function ObserveReady(): ReactElement | null {
  const sdk = loadObserve();
  return sdk ? createElement(sdk.ObserveInteractiveMarker, null) : null;
}
