/**
 * Settings' controls (owner, 2026-12-12): the phone's own — Apple's (SwiftUI) on iPhone, Material 3
 * on Android — on a build that has them; ours everywhere else, unchanged, because OTA updates reach
 * builds made before the phone's controls were added.
 *
 * Pure rules, so they run under the node-only tests. The views (SegmentedControl, ThemeToggle,
 * SettingsPanel) ask the loaders in src/lib/expoUiModule.ts and draw ours when a loader has nothing.
 */
import type { SymbolViewProps } from 'expo-symbols';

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

type SFSymbolName = Extract<SymbolViewProps['name'], string>;
type MaterialSymbolName = NonNullable<Exclude<SymbolViewProps['name'], string>['android']>;

/** The marks in Settings' header and rows: Apple's, Material's, and ours where neither loads. */
export const SETTINGS_ICONS = {
  back: { ios: 'chevron.left', android: 'arrow_back', text: '‹' },
  close: { ios: 'xmark', android: 'close', text: '×' },
  chevron: { ios: 'chevron.right', android: 'chevron_right', text: '›' },
} as const satisfies Record<
  string,
  { ios: SFSymbolName; android: MaterialSymbolName; text: string }
>;

export type SettingsIcon = keyof typeof SETTINGS_ICONS;
