/**
 * One-off choices drawn by the phone (owner, 2026-12-12: "replace hand-drawn controls with native
 * iOS and Material Android"): who draws each one.
 * - 'apple': SwiftUI on an iPhone build that has the native controls.
 * - 'material': Material 3 on an Android build that has them.
 * - 'ours': the app-drawn control, unchanged. Every build without the native module (OTA updates
 *   reach those too), the web, the camera's glass pills on an iPhone (they keep their Liquid Glass
 *   look over the live picture), the goal chips on an iPhone (a chosen goal is a solid black or
 *   white fill; Apple's toggle button only tints itself pale), and the points bar on both phones
 *   (it fills each time the profile opens; Material's bar can't animate its fill from here, so it
 *   would jump).
 * Places: 'list' = radio and checkbox rows (Delete account, Public / Private); 'chip' = the fitness
 * goal chips; 'camera' = Photo / Video, lens and location over the camera; 'progress' = the points
 * bar. Pure, so it runs under the node-only tests; the views are src/components/NativeChoice.tsx.
 */
export type ChoicePlace = 'list' | 'chip' | 'camera' | 'progress';
export type ChoiceDraw = 'apple' | 'material' | 'ours';

export function choiceDraw({
  place,
  platform,
  hasNative,
}: {
  place: ChoicePlace;
  platform: string;
  hasNative: boolean;
}): ChoiceDraw {
  if (!hasNative || place === 'progress') return 'ours';
  if (platform === 'android') return 'material';
  if (platform === 'ios') return place === 'list' ? 'apple' : 'ours';
  return 'ours';
}

/**
 * What Android's screen reader reads on one of the phone's segmented buttons: the spoken label
 * (or the words shown), then the hint, as React Native reads a label and hint there.
 */
export function segmentSpoken({
  label,
  spoken,
  hint,
}: {
  label: string;
  spoken?: string;
  hint?: string;
}): string {
  const name = spoken ?? label;
  return hint ? `${name}, ${hint}` : name;
}
