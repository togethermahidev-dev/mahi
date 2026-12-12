import { readFileSync } from 'fs';
import { join } from 'path';
import { choiceDraw, segmentSpoken, type ChoicePlace } from '../nativeChoices';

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

  it("is Apple's on an iPhone for list rows", () => {
    expect(choiceDraw({ place: 'list', platform: 'ios', hasNative: true })).toBe('apple');
  });

  // Black and white: a chosen goal is a solid black or white fill with reversed words. Apple's
  // toggle button only tints itself pale, so the iPhone keeps our pill.
  it('keeps our own goal chips on an iPhone', () => {
    expect(choiceDraw({ place: 'chip', platform: 'ios', hasNative: true })).toBe('ours');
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

// Android's screen reader must hear on the phone's segmented buttons what it heard on ours: the
// option's label and its hint, read as one ("label, hint", as React Native reads a hint there).
describe('what TalkBack reads on a camera segment', () => {
  it('is the label alone when there is no hint', () => {
    expect(segmentSpoken({ label: 'Photo' })).toBe('Photo');
  });

  it('prefers the spoken label over the words shown', () => {
    expect(segmentSpoken({ label: '1×', spoken: 'Normal lens, 1×' })).toBe('Normal lens, 1×');
  });

  it('adds the hint after the label', () => {
    expect(
      segmentSpoken({
        label: 'Video',
        hint: 'Tap the shutter to start and stop a video of up to 15 seconds.',
      })
    ).toBe('Video, Tap the shutter to start and stop a video of up to 15 seconds.');
  });
});

describe("the camera's segments on the phone's own control", () => {
  const src = join(__dirname, '..', '..');
  const component = readFileSync(join(src, 'components/NativeChoice.tsx'), 'utf8');
  const camera = readFileSync(join(src, 'screens/CameraScreen.tsx'), 'utf8');

  // Named, but not a stop of its own: TalkBack still moves straight to the buttons inside.
  it('sit in a radio group named for screen readers that takes no focus itself', () => {
    const group = component.match(/<View[^>]*accessibilityRole="radiogroup"[^>]*>/)?.[0] ?? '';
    expect(group).toMatch(/accessibilityLabel=\{groupLabel\}/);
    expect(group).toMatch(/accessible=\{false\}/);
  });

  // Our pill reached a little further up and down (SLOP_PILL); the phone's chip does too, and
  // keeps the pill's switch role, name and state for screen readers.
  it("give the location chip the old pill's extra touch room and its switch role", () => {
    expect(camera).toMatch(/<CameraChip[^>]*hitSlop=\{SLOP_PILL\}/);
    const press = component.match(/<Pressable[^>]*accessibilityRole="switch"[^>]*>/)?.[0] ?? '';
    expect(press).toMatch(/hitSlop=\{hitSlop\}/);
    expect(press).toMatch(/accessibilityLabel=\{spoken\}/);
    expect(press).toMatch(/checked: selected/);
  });

  // The chip takes no touches of its own (our Pressable does), so `enabled` only changes its look:
  // without it the location chip stopped looking dimmed while a post uploads.
  it('dim the location chip while it is disabled, and keep taps blocked by our press', () => {
    const chip = component.slice(component.indexOf('export function CameraChip'));
    expect(chip.match(/<FilterChip[^>]*>/)?.[0] ?? '').toMatch(/enabled=\{!disabled\}/);
    const press = chip.match(/<Pressable[^>]*>/)?.[0] ?? '';
    expect(press).toMatch(/disabled=\{disabled\}/);
  });

  it('pass each segment through segmentSpoken, so its hint is read', () => {
    expect(component).toMatch(/contentDescription: segmentSpoken\(s\)/);
  });

  it('are given the same group names and hints as our own pills', () => {
    expect(camera).toMatch(/groupLabel="Lens"/);
    expect(camera).toMatch(/groupLabel="Photo or video"/);
    expect(camera).toMatch(/hint: 'Tap the shutter for a photo\. Hold it to record a video\.'/);
    expect(camera).toMatch(
      /hint: 'Tap the shutter to start and stop a video of up to 15 seconds\.'/
    );
  });
});
