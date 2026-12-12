import { holdMenuKind, snackbarDuration, toastKind } from '../nativeSheets';
import { NATIVE_SHEETS, WAIT } from '@/constants/tokens';

// Android draws Material 3's own toast and menus where the build has the phone's own controls;
// the iPhone keeps what it has. A build without them keeps our own, unchanged (OTA updates reach
// builds made before the phone's own controls were added).
describe('which toast shows', () => {
  it("is Material's snackbar on Android with the phone's own controls", () => {
    expect(toastKind('android', true)).toBe('material');
  });

  it('is our own toast on an Android build without them', () => {
    expect(toastKind('android', false)).toBe('ours');
  });

  // iOS has no toast of its own to use.
  it('is our own toast on iPhone, with or without them', () => {
    expect(toastKind('ios', true)).toBe('ours');
    expect(toastKind('ios', false)).toBe('ours');
  });
});

describe('how long the snackbar stays', () => {
  it('a short one where ours would stay the least', () => {
    expect(snackbarDuration(WAIT.toastMin)).toBe('short');
    expect(NATIVE_SHEETS.snackbarShortMs).toBe(WAIT.toastMin);
  });

  it('a long one for anything longer, a toast with a button included', () => {
    expect(snackbarDuration(WAIT.toastMin + 1)).toBe('long');
    expect(snackbarDuration(WAIT.toastAction)).toBe('long');
    expect(snackbarDuration(WAIT.toastMax)).toBe('long');
  });

  // Long enough to read, as ours: Material's times are fixed, so it takes the next one up.
  it('never goes sooner than ours would', () => {
    for (const ms of [WAIT.toastMin, 5000, 6000, WAIT.toastAction, WAIT.toastMax]) {
      const kind = snackbarDuration(ms);
      const stays = kind === 'short' ? NATIVE_SHEETS.snackbarShortMs : NATIVE_SHEETS.snackbarLongMs;
      expect(stays).toBeGreaterThanOrEqual(ms);
    }
  });
});

describe('which menu a held message shows', () => {
  it("is Apple's context menu on iPhone with SwiftUI", () => {
    expect(holdMenuKind('ios', { swiftUI: true, compose: false })).toBe('apple');
  });

  it("is Material's menu on Android with Compose", () => {
    expect(holdMenuKind('android', { swiftUI: false, compose: true })).toBe('material');
  });

  it('is our own sheet on a build without either (build 10, older Android builds)', () => {
    expect(holdMenuKind('ios', { swiftUI: false, compose: false })).toBe('ours');
    expect(holdMenuKind('android', { swiftUI: false, compose: false })).toBe('ours');
    expect(holdMenuKind('web', { swiftUI: true, compose: true })).toBe('ours');
  });
});
