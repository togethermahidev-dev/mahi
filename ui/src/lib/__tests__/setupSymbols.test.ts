/**
 * The phone's own icons on the permissions screen (owner, 2026-12-13: "anything native is better"):
 * Apple's SF Symbols with their own effects on iPhone, Google's Material Symbols on Android. Mahi's
 * own picks: a zigzag, crosses and a dumbbell for a refusal, never another app's art.
 */
import fs from 'fs';
import path from 'path';
import { DOODLES, PERMISSION_ICONS, SETUP_SYMBOLS, glyphOf } from '../setupSymbols';

describe('setup symbols', () => {
  it('give each permission row an icon', () => {
    expect(PERMISSION_ICONS.notifications.ios).toBe('bell.fill');
    expect(PERMISSION_ICONS.contacts.ios).toBe('person.2.fill');
    expect(PERMISSION_ICONS.camera.ios).toBe('camera.fill');
  });

  it('burst a refusal into Mahi’s own doodles: zigzag, crosses, a dumbbell, a mark', () => {
    expect(DOODLES.map((d) => d.ios)).toEqual([
      'bolt.fill',
      'xmark',
      'dumbbell.fill',
      'exclamationmark',
      'xmark',
    ]);
  });

  it('carry the right Material character for each name (checked against the font map)', () => {
    const file = path.join(
      path.dirname(require.resolve('expo-symbols/package.json')),
      'build/android/symbols.json'
    );
    const codes = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>;
    const all = [...Object.values(SETUP_SYMBOLS), ...Object.values(PERMISSION_ICONS), ...DOODLES];
    for (const s of all) expect([s.android.name, s.android.codepoint]).toEqual([s.android.name, codes[s.android.name]]);
  });

  it('turn a Material symbol into the character the font draws', () => {
    expect(glyphOf(SETUP_SYMBOLS.warning)).toBe(String.fromCharCode(57346));
  });
});
