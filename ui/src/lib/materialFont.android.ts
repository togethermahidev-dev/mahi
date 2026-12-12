/**
 * Android only (the bundler picks this over materialFont.ts): the Material Symbols font, regular
 * weight, that expo-symbols draws with. Kept here so iPhone's bundle never carries it.
 */
import regular from 'expo-symbols/androidWeights/regular';
import type { MaterialFontSource } from './materialFont';

export type { MaterialFontSource } from './materialFont';

export function materialFontSource(): MaterialFontSource | null {
  return regular;
}
