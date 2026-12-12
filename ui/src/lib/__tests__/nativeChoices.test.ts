import { readFileSync } from 'fs';
import { join } from 'path';
import { choiceDraw, type ChoicePlace } from '../nativeChoices';

// One-off choices (owner, 2026-12-12: "replace hand-drawn controls with native iOS and Material
// Android"): the reason and checklist on Delete account, Public / Private after sign-up, the
// fitness goal chips, the camera's Photo / Video, lens and location pills, and the points bar.
describe('who draws a choice', () => {
  const places: ChoicePlace[] = ['list', 'chip', 'camera', 'progress'];

  it('is our own on a build without the native controls (OTA on an older build), on both phones', () => {
    for (const place of places) {
      expect(choiceDraw({ place, platform: 'ios', hasNative: false })).toBe('ours');
      expect(choiceDraw({ place, platform: 'android', hasNative: false })).toBe('ours');
    }
  });

  it("is Apple's on an iPhone for list rows and chips", () => {
    expect(choiceDraw({ place: 'list', platform: 'ios', hasNative: true })).toBe('apple');
    expect(choiceDraw({ place: 'chip', platform: 'ios', hasNative: true })).toBe('apple');
  });

  it("is Material's on Android for list rows, chips and the camera's pills", () => {
    expect(choiceDraw({ place: 'list', platform: 'android', hasNative: true })).toBe('material');
    expect(choiceDraw({ place: 'chip', platform: 'android', hasNative: true })).toBe('material');
    expect(choiceDraw({ place: 'camera', platform: 'android', hasNative: true })).toBe('material');
  });

  // The plan: the camera's glass pills keep their look on iOS (Liquid Glass over the live picture).
  it("keeps the camera's glass pills on an iPhone", () => {
    expect(choiceDraw({ place: 'camera', platform: 'ios', hasNative: true })).toBe('ours');
  });

  // The bar fills each time the profile opens; Material's bar can't animate its fill from here,
  // so it would jump on Android. Ours stays on both phones.
  it('keeps our own points bar', () => {
    expect(choiceDraw({ place: 'progress', platform: 'ios', hasNative: true })).toBe('ours');
    expect(choiceDraw({ place: 'progress', platform: 'android', hasNative: true })).toBe('ours');
  });

  it('is our own on the web', () => {
    for (const place of places) {
      expect(choiceDraw({ place, platform: 'web', hasNative: true })).toBe('ours');
    }
  });
});

// OTA updates reach builds without the native module: the controls are only ever required
// through the loaders, never imported at the top of a file.
describe('the native choice controls', () => {
  const src = join(__dirname, '..', '..');
  const files = [
    'components/NativeChoice.tsx',
    'components/DeleteAccountSheet.tsx',
    'components/PrivacyChoiceStep.tsx',
    'components/CreateAccountSheet.tsx',
    'screens/CameraScreen.tsx',
  ];

  it.each(files)('%s only imports types from @expo/ui at the top', (file) => {
    const text = readFileSync(join(src, file), 'utf8');
    const valueImports = text.match(/^import\s+(?!type\b)[^;]*from\s+['"]@expo\/ui[^'"]*['"]/gm);
    expect(valueImports).toBeNull();
  });

  // Material's host moves its content clear of the keyboard by itself, so a mark in the Delete
  // account rows would jump while you type your reason. Apple's hosts are held by the
  // safe-area rule in touchAndLayoutRules.test.ts.
  it("keep Material's hosts still when the keyboard opens", () => {
    const text = readFileSync(join(src, 'components/NativeChoice.tsx'), 'utf8');
    const hosts = text.match(/<MaterialHost\b[^>]*>/g) ?? [];
    expect(hosts.length).toBeGreaterThan(0);
    for (const tag of hosts) expect(tag).toMatch(/ignoreSafeAreaKeyboardInsets/);
  });

  it('ask who draws them', () => {
    const text = readFileSync(join(src, 'components/NativeChoice.tsx'), 'utf8');
    expect(text).toMatch(/choiceDraw\(/);
  });
});
