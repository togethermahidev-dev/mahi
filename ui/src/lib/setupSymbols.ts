/**
 * The phone's own icons on the permissions screen (owner, 2026-12-13: "anything native is better
 * to add in rather than hardcode"): Apple's SF Symbols on iPhone, drawn with Apple's own symbol
 * effects (bounce, wiggle, draw-on), and Google's Material Symbols on Android (the font the app's
 * other icons use, src/lib/sfSymbols.ts). Each Material character sits beside its name, checked
 * against the font map in the tests. src/onboarding/PhoneSymbol.tsx draws them.
 *
 * Mahi's own picks: a zigzag, crosses, a dumbbell and a mark for a refusal; never another app's art.
 */
import type { AndroidSymbol } from 'expo-symbols';
import type { PermissionKey } from '@/lib/permissionRows';
import type { MaterialSymbol, SFSymbolName } from '@/lib/sfSymbols';

export interface SetupSymbol {
  ios: SFSymbolName;
  android: MaterialSymbol;
}

const s = (ios: SFSymbolName, name: AndroidSymbol, codepoint: number): SetupSymbol => ({
  ios,
  android: { name, codepoint },
});

export const PERMISSION_ICONS: Record<PermissionKey, SetupSymbol> = {
  notifications: s('bell.fill', 'notifications', 59380),
  contacts: s('person.2.fill', 'group', 59375),
  camera: s('camera.fill', 'photo_camera', 58386),
};

export const SETUP_SYMBOLS = {
  /** Beside a refused switch, in red. */
  warning: s('exclamationmark.triangle.fill', 'warning', 57346),
  /** Under the phone's box: the middle arrow, and the two leaning in from either side. */
  arrowUp: s('arrow.up', 'arrow_upward', 58840),
  arrowInFromLeft: s('arrow.up.right', 'north_east', 61921),
  arrowInFromRight: s('arrow.up.left', 'north_west', 61922),
} as const;

/** The doodle burst round a refused switch, one per spot in SETUP_PERMISSIONS.doodleSpots. */
export const DOODLES: readonly SetupSymbol[] = [
  s('bolt.fill', 'bolt', 59915),
  s('xmark', 'close', 58829),
  s('dumbbell.fill', 'fitness_center', 60227),
  s('exclamationmark', 'priority_high', 58949),
  s('xmark', 'close', 58829),
];

/** The character the Material Symbols font draws for a symbol. */
export function glyphOf(symbol: SetupSymbol): string {
  return String.fromCharCode(symbol.android.codepoint);
}

/** Apple's draw-on effect (the arrows drawing themselves) needs iOS 26; elsewhere they rise in. */
export function drawOnAvailable(platform: string, version: string | number): boolean {
  return platform === 'ios' && parseInt(String(version), 10) >= 26;
}
