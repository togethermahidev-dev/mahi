/**
 * The phone's own icons, loaded only when this build has what they need.
 *
 * iPhone: Apple's icon view (expo-symbols). OTA updates reach every installed build with the same
 * runtime, including build 10, which was built before expo-symbols was added. Its view file calls
 * requireNativeViewManager('SymbolModule') at load, so nothing imports it at the top level:
 * `loadExpoSymbols()` checks for the native module first and only then requires the package. Same
 * pattern as src/lib/videoModule.ts.
 *
 * Android: expo-symbols has no native part there. Material Symbols are a font that ships inside
 * the update and is loaded by expo-font's native loader, so the probe is that loader.
 */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type * as ExpoSymbolsPackage from 'expo-symbols';
import type * as ExpoFontPackage from 'expo-font';

export type ExpoSymbols = typeof ExpoSymbolsPackage;

let nativePresent: boolean | undefined;
let fontLoaderPresent: boolean | undefined;
let loaded: ExpoSymbols | null | undefined;

/** True when this build has expo-symbols' native module (the native name is 'SymbolModule'). */
export function hasNativeSymbols(): boolean {
  if (nativePresent === undefined) {
    try {
      nativePresent = requireOptionalNativeModule('SymbolModule') != null;
    } catch {
      nativePresent = false;
    }
  }
  return nativePresent;
}

/** True when this build has expo-font's native loader (what draws Material Symbols on Android). */
export function hasFontLoader(): boolean {
  if (fontLoaderPresent === undefined) {
    try {
      fontLoaderPresent = requireOptionalNativeModule('ExpoFontLoader') != null;
    } catch {
      fontLoaderPresent = false;
    }
  }
  return fontLoaderPresent;
}

/** expo-symbols, or null on a build without what it needs. Required once, on first use. */
export function loadExpoSymbols(): ExpoSymbols | null {
  if (loaded !== undefined) return loaded;
  const ready = Platform.OS === 'android' ? hasFontLoader() : hasNativeSymbols();
  if (!ready) {
    loaded = null;
    return loaded;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('expo-symbols') as ExpoSymbols;
  } catch {
    loaded = null;
  }
  return loaded;
}

let fontLoading: Promise<void> | null = null;

/**
 * Android: the Material Symbols font family when it is loaded, else null (and loading starts).
 * The tab bar loads it before it shows, so screens under it find it ready.
 */
function materialFontFamily(): string | null {
  if (Platform.OS !== 'android' || !loadExpoSymbols()) return null;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const weight = require('expo-symbols/androidWeights/regular').default as {
      name: string;
      font: number;
    };
    const font = require('expo-font') as typeof ExpoFontPackage;
    /* eslint-enable @typescript-eslint/no-require-imports */
    if (font.isLoaded(weight.name)) return weight.name;
    fontLoading ??= font.loadAsync({ [weight.name]: weight.font }).catch(() => undefined);
    return null;
  } catch {
    return null;
  }
}

/** The Material Symbols font family once loaded (Android), else null. Re-renders when it lands. */
export function useMaterialFont(enabled: boolean): string | null {
  const [family, setFamily] = useState(() => (enabled ? materialFontFamily() : null));
  useEffect(() => {
    if (!enabled || family) return;
    let live = true;
    materialFontFamily(); // starts loading if it hasn't
    (fontLoading ?? Promise.resolve()).then(() => {
      if (live) setFamily(materialFontFamily());
    });
    return () => {
      live = false;
    };
  }, [enabled, family]);
  return enabled ? family : null;
}
