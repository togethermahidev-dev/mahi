import fs from 'fs';
import path from 'path';
import { materialFontSource } from '../materialFont';

const lib = path.join(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(lib, f), 'utf8');

// The Material font is ~1 MB: only Android's bundle may carry it.
describe('the Material Symbols font stays out of the iPhone bundle', () => {
  it('is required only by the Android-only file', () => {
    expect(read('materialFont.android.ts')).toContain('expo-symbols/androidWeights/regular');
    expect(read('materialFont.ts')).not.toContain('androidWeights');
    expect(read('symbolModule.ts')).not.toContain('androidWeights');
  });

  it('is null on every other phone', () => {
    expect(materialFontSource()).toBeNull();
  });
});
