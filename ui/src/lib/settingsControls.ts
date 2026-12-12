/**
 * Settings' controls (owner, 2026-12-12): the phone's own — Apple's (SwiftUI) on iPhone, Material 3
 * on Android — on a build that has them; ours everywhere else, unchanged, because OTA updates reach
 * builds made before the phone's controls were added.
 *
 * Pure rules, so they run under the node-only tests. The views (SegmentedControl, ThemeToggle,
 * SettingsPanel) ask the loaders in src/lib/expoUiModule.ts and draw ours when a loader has nothing.
 */
export type SettingsDraw = 'ios' | 'android' | 'ours';

/** Who draws a Settings control: the phone (where this build has its controls) or the app. */
export function settingsControlDraw({
  platform,
  nativeControls,
}: {
  platform: string;
  nativeControls: boolean;
}): SettingsDraw {
  if (!nativeControls) return 'ours';
  if (platform === 'ios') return 'ios';
  if (platform === 'android') return 'android';
  return 'ours';
}

/**
 * Who draws a row of choices (Privacy controls). Apple's segmented picker can't dim one option, so
 * while one can't be chosen (Everyone while private) that row stays ours on iPhone: it never offers
 * a choice the server would refuse. Material's segmented buttons dim one option themselves.
 */
export function segmentedDraw({
  platform,
  nativeControls,
  optionOff,
}: {
  platform: string;
  nativeControls: boolean;
  optionOff: boolean;
}): SettingsDraw {
  const draw = settingsControlDraw({ platform, nativeControls });
  return draw === 'ios' && optionOff ? 'ours' : draw;
}

/**
 * What the phone's control shows. Apple's picker and toggle keep their own copy of the choice and
 * only follow the app when its value changes, so the pick shows for one frame and then the saved
 * value: a cancelled ask or a refused save puts the control back where it was.
 */
export function shownChoice<T>(picked: T | null, saved: T): T {
  return picked ?? saved;
}

/** Our back, close and chevron characters, where the phone has no icon (ScreenIcons' NativeIcon). */
export const SETTINGS_MARKS = { back: '‹', close: '×', chevron: '›' } as const;

export type SettingsMark = keyof typeof SETTINGS_MARKS;

/**
 * The keys of a text style Material's Text takes; any other key would be passed and ignored. No
 * weight: in Mahi the face carries the weight (fonts.test.ts).
 */
const MATERIAL_TEXT_KEYS = ['fontFamily', 'fontSize', 'letterSpacing'] as const;
type MaterialTextKey = (typeof MATERIAL_TEXT_KEYS)[number];

/** A shared text style (TYPOGRAPHY.x) cut to the keys Material's Text takes. */
export function materialTextStyle<S extends object>(
  style: S
): Pick<S, Extract<keyof S, MaterialTextKey>> {
  const picked: Record<string, unknown> = {};
  for (const key of MATERIAL_TEXT_KEYS) {
    if (key in style) picked[key] = (style as Record<string, unknown>)[key];
  }
  return picked as Pick<S, Extract<keyof S, MaterialTextKey>>;
}
