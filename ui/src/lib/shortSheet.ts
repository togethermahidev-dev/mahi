/**
 * A short sheet at the bottom of the screen: which one shows. Owner, 2026-10-10, on Invite a
 * friend: "The sheet have like a weird overlay does it use the native sheet?" It did not: the grey
 * layer was part of the sheet and slid up with it.
 * - 'apple': Apple's own sheet (its dimming, grab handle and swipe down), on an iPhone build that
 *   has it (11 and later), for a sheet that asks for it, with the switch on.
 * - 'material': Material 3's own bottom sheet on Android, on the same terms (a build that has the
 *   phone's own controls).
 * - 'ours': the grey fades in on its own and only the card slides up. Build 10, Android builds
 *   without the phone's own controls, the switch off, and any sheet that hasn't been proven on a
 *   phone as the native one yet: one with a text field (the keyboard must never cover it) and the
 *   invite you accept.
 * Pure, so it runs under the node-only tests; the view is src/components/ShortSheet.tsx.
 */
export type ShortSheetKind = 'apple' | 'material' | 'ours';

export function shortSheetKind({
  wantsNative,
  switchOn,
  platform,
  hasNative,
}: {
  wantsNative: boolean;
  switchOn: boolean;
  /** Platform.OS. */
  platform: string;
  /** This build has the phone's own controls (@expo/ui). */
  hasNative: boolean;
}): ShortSheetKind {
  if (!(wantsNative && switchOn && hasNative)) return 'ours';
  if (platform === 'ios') return 'apple';
  if (platform === 'android') return 'material';
  return 'ours';
}
