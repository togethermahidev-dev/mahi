import { readFileSync } from 'fs';
import { join } from 'path';
import { cleanPhoto } from '../cleanPhoto';
import { AVATAR_MAX_EDGE } from '../sharedPhoto';

const mockManipulate = jest.fn(async (uri: string) => ({
  uri: `${uri}.clean.jpg`,
  width: 800,
  height: 800,
}));
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: (...args: unknown[]) =>
    (mockManipulate as (...a: unknown[]) => unknown)(...args),
  SaveFormat: { JPEG: 'jpeg' },
}));

describe('cleanPhoto', () => {
  beforeEach(() => mockManipulate.mockClear());

  it('saves a small photo again too, so where it was taken never rides along', async () => {
    const out = await cleanPhoto(
      { uri: 'file:///pick', width: 800, height: 800 },
      AVATAR_MAX_EDGE,
      0.8
    );
    expect(mockManipulate).toHaveBeenCalledWith('file:///pick', [], {
      compress: 0.8,
      format: 'jpeg',
    });
    expect(out.uri).toBe('file:///pick.clean.jpg');
  });

  it('brings a big photo down while saving it', async () => {
    await cleanPhoto({ uri: 'file:///big', width: 3024, height: 3024 }, AVATAR_MAX_EDGE, 0.8);
    expect(mockManipulate).toHaveBeenCalledWith('file:///big', [{ resize: { height: 1080 } }], {
      compress: 0.8,
      format: 'jpeg',
    });
  });

  it('the profile photo never uploads the picked file itself', () => {
    const src = readFileSync(join(__dirname, '../../components/AvatarPicker.tsx'), 'utf8');
    expect(src).toMatch(/cleanPhoto\(/);
    expect(src).not.toMatch(/:\s*picked\.uri;/);
  });
});
