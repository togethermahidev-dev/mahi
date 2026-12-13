/**
 * Copy link, for the share sheet.
 *
 * Build 14 and later copy with expo-clipboard (decision #180). Older builds only have React
 * Native's own clipboard module (native name `Clipboard`), which is deprecated: React Native says
 * it "has been extracted from react-native core and will be removed in a future release". An
 * update reaches both, so each is looked for in turn; nothing else knows how a link is copied.
 *
 * OTA updates reach builds that may not have a module, so neither is imported directly:
 * `requireOptionalNativeModule` and `TurboModuleRegistry.get` answer null instead of throwing.
 * Neither module = no Copy link button. Same pattern as screensModule.ts. Tested in
 * src/lib/__tests__/copyLink.test.ts.
 */
import { requireOptionalNativeModule } from 'expo';
import { TurboModuleRegistry, type TurboModule } from 'react-native';

/** expo-clipboard's native module (build 14+). Its options arrive flat: iPhone reads `localOnly`
 * and `expiresAt` (ms), Android ignores both. */
type ExpoClipboard = { setStringAsync: (text: string, options: object) => Promise<boolean> };

/** How a copy is kept: `expiresInMs` keeps it on this phone only and removes it after that long
 * (iPhone; an older build or Android copies it plainly). */
export type CopyOptions = { expiresInMs?: number };

/** The module React Native registers natively (RCTClipboard / ClipboardModule), older builds. */
interface ClipboardModule extends TurboModule {
  setString: (content: string) => void;
}

type Copier = (url: string, options: CopyOptions) => void;

let copier: Copier | null | undefined;

function findCopier(): Copier | null {
  if (copier !== undefined) return copier;
  copier = null;
  try {
    const expo = requireOptionalNativeModule<ExpoClipboard>('ExpoClipboard');
    if (expo) {
      // The phone answers later; a refusal then is not worth more than the toast already shown.
      copier = (url, { expiresInMs }) =>
        void expo
          .setStringAsync(
            url,
            expiresInMs ? { localOnly: true, expiresAt: Date.now() + expiresInMs } : {}
          )
          .catch(() => undefined);
      return copier;
    }
  } catch {
    // Read as no module.
  }
  try {
    const native = TurboModuleRegistry.get<ClipboardModule>('Clipboard');
    if (native) copier = (url) => native.setString(url);
  } catch {
    // Read as no module.
  }
  return copier;
}

/** True on a build that can copy: the share sheet shows Copy link only then. */
export function canCopyLink(): boolean {
  return findCopier() != null;
}

/** Put a link on the phone's clipboard. False when it couldn't (no module, or the phone refused). */
export function copyLink(url: string, options: CopyOptions = {}): boolean {
  const copy = findCopier();
  if (!copy) return false;
  try {
    copy(url, options);
    return true;
  } catch {
    return false;
  }
}
