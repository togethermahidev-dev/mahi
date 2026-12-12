import { holdMenuKind, toastKind, toastStays } from '../nativeSheets';
import { WAIT } from '@/constants/tokens';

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

// Material's own times (4 s or 10 s) would stretch a 5 s toast to 10 s. The snackbar is shown
// until we close it, at our own times, as ours (src/lib/toast.ts: long enough to read).
describe('how long the snackbar stays', () => {
  it('as long as ours: by its length', () => {
    expect(toastStays(WAIT.toastMin, false, false)).toBe(WAIT.toastMin);
    expect(toastStays(6000, false, true)).toBe(6000);
  });

  it('one with a button stays its own time without a screen reader', () => {
    expect(toastStays(WAIT.toastAction, true, false)).toBe(WAIT.toastAction);
  });

  it('one with a button stays the most with a screen reader on, so it can be found by touch', () => {
    expect(toastStays(WAIT.toastAction, true, true)).toBe(WAIT.toastMax);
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
