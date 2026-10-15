/**
 * Copy link uses expo-clipboard on build 14 and later, and React Native's own clipboard module on
 * older builds (an update reaches both). OTA safety: look for each native module first (null,
 * never a throw), and never offer the button on a build with neither.
 */
const turboGet = jest.fn();
jest.mock('react-native', () => ({
  TurboModuleRegistry: { get: (name: string) => turboGet(name) },
}));
const expoGet = jest.fn();
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => expoGet(name),
}));

function load(): typeof import('../copyLink') {
  let mod!: typeof import('../copyLink');
  jest.isolateModules(() => {
    mod = jest.requireActual('../copyLink');
  });
  return mod;
}

beforeEach(() => {
  turboGet.mockReset();
  expoGet.mockReset();
  expoGet.mockReturnValue(null);
});

describe('copy link', () => {
  it('looks for the native module by its name', () => {
    turboGet.mockReturnValue(null);
    load().canCopyLink();
    expect(turboGet).toHaveBeenCalledWith('Clipboard');
  });

  it('a build without the module: no button, and a copy does nothing', () => {
    turboGet.mockReturnValue(null);
    const m = load();
    expect(m.canCopyLink()).toBe(false);
    expect(m.copyLink('https://togethermahi.com/p/abc')).toBe(false);
  });

  it('a lookup that throws reads as no module', () => {
    turboGet.mockImplementation(() => {
      throw new Error('no registry');
    });
    const m = load();
    expect(m.canCopyLink()).toBe(false);
    expect(m.copyLink('x')).toBe(false);
  });

  it('copies the link with the module', () => {
    const setString = jest.fn();
    turboGet.mockReturnValue({ setString });
    const m = load();
    expect(m.canCopyLink()).toBe(true);
    expect(m.copyLink('https://togethermahi.com/p/abc')).toBe(true);
    expect(setString).toHaveBeenCalledWith('https://togethermahi.com/p/abc');
  });

  it('a copy that throws says it didn’t copy', () => {
    turboGet.mockReturnValue({
      setString: () => {
        throw new Error('pasteboard');
      },
    });
    expect(load().copyLink('x')).toBe(false);
  });

  it('asks the phone once, however often the sheet opens', () => {
    turboGet.mockReturnValue({ setString: jest.fn() });
    const m = load();
    m.canCopyLink();
    m.canCopyLink();
    m.copyLink('x');
    expect(turboGet).toHaveBeenCalledTimes(1);
  });

  it('build 14: copies with expo-clipboard and leaves the old module alone', () => {
    const setStringAsync = jest.fn(async () => true);
    expoGet.mockReturnValue({ setStringAsync });
    const setString = jest.fn();
    turboGet.mockReturnValue({ setString });
    const m = load();
    expect(expoGet).not.toHaveBeenCalled();
    expect(m.canCopyLink()).toBe(true);
    expect(m.copyLink('https://togethermahi.com/p/abc')).toBe(true);
    expect(expoGet).toHaveBeenCalledWith('ExpoClipboard');
    expect(setStringAsync).toHaveBeenCalledWith('https://togethermahi.com/p/abc', {});
    expect(setString).not.toHaveBeenCalled();
  });

  it('an expo-clipboard copy that is refused later is not reported as a crash', async () => {
    expoGet.mockReturnValue({ setStringAsync: jest.fn(async () => Promise.reject(new Error('no'))) });
    expect(load().copyLink('x')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
  });
});
