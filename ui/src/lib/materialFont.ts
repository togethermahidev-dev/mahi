/**
 * The Material Symbols font (about 1 MB) is Android's only: this stub is what iPhone and the tests
 * load, so the font never enters their bundle. The real one is materialFont.android.ts.
 */
export interface MaterialFontSource {
  name: string;
  font: number;
}

export function materialFontSource(): MaterialFontSource | null {
  return null;
}
