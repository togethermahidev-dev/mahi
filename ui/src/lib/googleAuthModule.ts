/**
 * Google sign-in (@react-native-google-signin/google-signin), loaded only when this build has it.
 *
 * The package ships in build 14. OTA updates also reach builds 10 to 13, which don't have it, and
 * the package calls `TurboModuleRegistry.getEnforcing('RNGoogleSignin')` as it loads, which throws
 * on a build without the module. So nothing imports it at the top level: `loadGoogleAuth()` asks
 * `TurboModuleRegistry.get('RNGoogleSignin')` first (null instead of throwing) and only then
 * requires the package. No module, or not an iPhone = no Google button. Same pattern as
 * diditModule.ts. Tested in src/lib/__tests__/nativeLoaders.test.ts.
 */
import { Platform, TurboModuleRegistry } from 'react-native';
import type * as GoogleSigninPackage from '@react-native-google-signin/google-signin';

export type GoogleAuthSdk = typeof GoogleSigninPackage;

/** The TurboModule name the package registers (its src/spec/NativeGoogleSignin.ts). */
const NATIVE_NAME = 'RNGoogleSignin';

let nativePresent: boolean | undefined;
let loaded: GoogleAuthSdk | null | undefined;

/** True on an iPhone build that has the Google sign-in native module. */
export function hasNativeGoogleAuth(): boolean {
  if (nativePresent === undefined) {
    try {
      nativePresent = Platform.OS === 'ios' && TurboModuleRegistry.get(NATIVE_NAME) != null;
    } catch {
      nativePresent = false;
    }
  }
  return nativePresent;
}

/** The Google sign-in package, or null without it. Required once, on first use. */
export function loadGoogleAuth(): GoogleAuthSdk | null {
  if (loaded !== undefined) return loaded;
  if (!hasNativeGoogleAuth()) {
    loaded = null;
    return loaded;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('@react-native-google-signin/google-signin') as GoogleAuthSdk;
  } catch {
    loaded = null;
  }
  return loaded;
}
