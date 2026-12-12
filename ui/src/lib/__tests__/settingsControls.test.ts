import { readFileSync } from 'fs';
import { join } from 'path';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  SETTINGS_MARKS,
  materialTextStyle,
  segmentedDraw,
  settingsControlDraw,
  shownChoice,
} from '../settingsControls';

// Owner, 2026-12-12: Settings' controls are the phone's own — Apple's on iPhone, Material 3 on
// Android — on a build that has them. Every other build (OTA updates reach older ones) keeps ours.
describe('who draws a Settings control', () => {
  it("is Apple's on an iPhone build with the phone's controls", () => {
    expect(settingsControlDraw({ platform: 'ios', nativeControls: true })).toBe('ios');
  });

  it("is Material's on an Android build with the phone's controls", () => {
    expect(settingsControlDraw({ platform: 'android', nativeControls: true })).toBe('android');
  });

  it("is ours on a build without the phone's controls", () => {
    expect(settingsControlDraw({ platform: 'ios', nativeControls: false })).toBe('ours');
    expect(settingsControlDraw({ platform: 'android', nativeControls: false })).toBe('ours');
  });

  it('is ours anywhere else', () => {
    expect(settingsControlDraw({ platform: 'web', nativeControls: true })).toBe('ours');
  });
});

describe('who draws a row of choices', () => {
  it("is the phone's when every option can be chosen", () => {
    expect(segmentedDraw({ platform: 'ios', nativeControls: true, optionOff: false })).toBe('ios');
    expect(segmentedDraw({ platform: 'android', nativeControls: true, optionOff: false })).toBe(
      'android'
    );
  });

  // Apple's segmented picker can't dim one option (Everyone while private), so that row stays
  // ours on iPhone: it never offers a choice the server would refuse.
  it('is ours on iPhone while one option cannot be chosen', () => {
    expect(segmentedDraw({ platform: 'ios', nativeControls: true, optionOff: true })).toBe('ours');
  });

  it("stays Material's on Android, which dims one option itself", () => {
    expect(segmentedDraw({ platform: 'android', nativeControls: true, optionOff: true })).toBe(
      'android'
    );
  });

  it("is ours on a build without the phone's controls", () => {
    expect(segmentedDraw({ platform: 'ios', nativeControls: false, optionOff: false })).toBe(
      'ours'
    );
  });
});

describe('what the phone’s control shows', () => {
  // Apple's picker and toggle keep their own copy of the choice and only follow the app when its
  // value changes. So the pick shows for one frame, then the saved value: a cancelled ask or a
  // refused save puts the control back where it was.
  it('is the pick while there is one', () => {
    expect(shownChoice(2, 0)).toBe(2);
    expect(shownChoice(false, true)).toBe(false);
  });

  it('is the saved value otherwise', () => {
    expect(shownChoice(null, 1)).toBe(1);
  });
});

describe("Settings' marks", () => {
  // The phone's icons come from ScreenIcons (back, close, chevron); these are ours where it has none.
  it('are our back, close and chevron characters where the phone has no icon', () => {
    expect(SETTINGS_MARKS).toEqual({ back: '‹', close: '×', chevron: '›' });
  });
});

describe("Material's words", () => {
  // Material's Text takes only some of a text style's keys; the rest would be passed and ignored.
  it('take only the face, size and letter spacing from the shared style', () => {
    const style = materialTextStyle(TYPOGRAPHY.captionMedium);
    expect(Object.keys(style).sort()).toEqual(['fontFamily', 'fontSize', 'letterSpacing']);
    expect(style).toEqual({
      fontFamily: TYPOGRAPHY.captionMedium.fontFamily,
      fontSize: TYPOGRAPHY.captionMedium.fontSize,
      letterSpacing: TYPOGRAPHY.captionMedium.letterSpacing,
    });
  });
});

// OTA updates reach builds without @expo/ui, where importing it throws at load. Settings' controls
// reach it only through the loaders in src/lib/expoUiModule.ts.
describe("Settings' controls load the phone's controls safely", () => {
  const files = ['SegmentedControl.tsx', 'ThemeToggle.tsx', 'SettingsPanel.tsx'].map((name) => [
    name,
    readFileSync(join(__dirname, '..', '..', 'components', name), 'utf8'),
  ]);

  it.each(files)('%s imports @expo/ui only for its types', (_name, source) => {
    const imports = source.match(/^import\s[^;]*?from\s+'@expo\/ui[^']*';/gms) ?? [];
    expect(imports.filter((line) => !/^import\s+type\s/.test(line))).toEqual([]);
    expect(source).not.toMatch(/require\(\s*'@expo\/ui/);
  });

  it.each(files.filter(([name]) => name !== 'SettingsPanel.tsx'))(
    "%s asks a loader for the phone's controls",
    (_name, source) => {
      expect(source).toMatch(/\bload(?:SwiftUI|Compose)\(\)/);
    }
  );

  it("SettingsPanel draws the phone's icons through ScreenIcons, not a loader of its own", () => {
    const panel = files.find(([name]) => name === 'SettingsPanel.tsx')?.[1] ?? '';
    expect(panel).toMatch(/<NativeIcon\b/);
    expect(panel).not.toMatch(/expo-symbols|loadExpoSymbols|SymbolView/);
  });

  it('SettingsPanel types no mark of its own outside the fallback', () => {
    const panel = files.find(([name]) => name === 'SettingsPanel.tsx')?.[1] ?? '';
    expect(panel).not.toMatch(/>[‹×›]</);
  });
});
