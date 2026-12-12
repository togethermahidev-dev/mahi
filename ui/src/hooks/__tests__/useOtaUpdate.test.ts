/**
 * useOtaUpdate — at a full start an update downloads behind "Downloading update", then "Applying
 * update" and a restart by itself. Coming back after 30+ minutes it checks, downloads quietly and
 * offers "Update ready" only at a safe moment. Required by the update, a roll back or the server's
 * lowest update number. Never mid-task, never stuck.
 */
jest.mock('react', () => require('../../test/miniReact'));

type State = Record<string, unknown>;
const idle: State = {
  isChecking: false,
  isDownloading: false,
  isUpdatePending: false,
  isRestarting: false,
};
let mockState: State = { ...idle };
const mockReload = jest.fn();
const mockCheck = jest.fn();
const mockFetch = jest.fn();
const mockUpdates = {
  isEnabled: true,
  updateId: 'running',
  isEmergencyLaunch: false,
  emergencyLaunchReason: null as string | null,
  /** How long the app had been starting before its code ran (an older build's splash wait). */
  launchDuration: 0 as number | null,
};
jest.mock('expo-updates', () => ({
  useUpdates: () => mockState,
  get isEnabled() {
    return mockUpdates.isEnabled;
  },
  get launchDuration() {
    return mockUpdates.launchDuration;
  },
  get updateId() {
    return mockUpdates.updateId;
  },
  get isEmergencyLaunch() {
    return mockUpdates.isEmergencyLaunch;
  },
  get emergencyLaunchReason() {
    return mockUpdates.emergencyLaunchReason;
  },
  reloadAsync: () => mockReload(),
  checkForUpdateAsync: () => mockCheck(),
  fetchUpdateAsync: () => mockFetch(),
}));
let mockAppStateHandler: (s: string) => void = () => {};
const mockRN = {
  AppState: {
    currentState: 'active',
    addEventListener: (_e: string, h: (s: string) => void) => {
      mockAppStateHandler = h;
      return { remove: () => {} };
    },
  },
  Keyboard: { isVisible: () => false },
  TextInput: { State: { currentlyFocusedInput: (): unknown => null } },
};
jest.mock('react-native', () => mockRN);
const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({ track: (...a: unknown[]) => mockTrack(...a) }));
jest.mock('@/lib/posthog', () => ({ posthog: { flush: () => Promise.resolve() } }));
const mockReport = jest.fn();
jest.mock('@/lib/sentry', () => ({ reportError: (...a: unknown[]) => mockReport(...a) }));
jest.mock('@/lib/appBuild', () => ({ APP_VERSION: '1.0.0' }));
jest.mock('@/constants/ota', () => ({ OTA_NUMBER: 3 }));

import { useOtaUpdate } from '../useOtaUpdate';
import { act, renderHook } from '@/test/miniReact';
import { holdUpdate, resetUpdateHolds, setUpdateSpot } from '@/lib/updateHold';
import type { AppGate } from '@/lib/versionGate';
import { UPDATE_TIMING } from '@/constants/updates';

const update = (id: string, mandatory: boolean) => ({
  type: 'new',
  updateId: id,
  manifest: { extra: { expoClient: { extra: { update: { mandatory } } } } },
});
const required = (id: string) => update(id, true);
const optional = (id: string) => update(id, false);
const steps = () =>
  mockTrack.mock.calls.filter((c) => c[0] === 'app_update').map((c) => c[1].step);
const gate = (over: Partial<AppGate> = {}): AppGate => ({
  enabled: true,
  min_version: '1.0.0',
  min_build: null,
  store_url: null,
  message: null,
  min_update: 5,
  min_update_version: '1.0.0',
  ...over,
});

let gateNow: AppGate | null = null;
const render = () => renderHook(() => useOtaUpdate(gateNow));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockState = { ...idle };
  gateNow = null;
  mockUpdates.isEnabled = true;
  mockUpdates.isEmergencyLaunch = false;
  mockUpdates.emergencyLaunchReason = null;
  mockUpdates.launchDuration = 0;
  mockReload.mockResolvedValue(undefined);
  mockCheck.mockResolvedValue({ isAvailable: true });
  mockFetch.mockResolvedValue({});
  resetUpdateHolds();
  setUpdateSpot('app');
  mockRN.AppState.currentState = 'active';
  mockRN.Keyboard.isVisible = () => false;
  mockRN.TextInput.State.currentlyFocusedInput = () => null;
});
afterEach(() => jest.useRealTimers());

describe('at a full start', () => {
  it('shows "Downloading update" with its progress while the launch download runs', () => {
    mockState = { ...idle, isDownloading: true, downloadProgress: 0.42 };
    const { result } = render();
    expect(result.current.stage).toBe('downloading');
    expect(result.current.percent).toBe(42);
  });

  it('then "Applying update", and restarts by itself once the screen is on show', async () => {
    mockState = { ...idle, isDownloading: true };
    const { result, rerender } = render();
    await act(() => result.current.onScreenShown());
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    rerender();
    expect(result.current.stage).toBe('applying');
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.restartDelayMs));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('never restarts before the screen has actually appeared', async () => {
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    render();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.restartGiveUpMs));
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('ignores the update already running (no second restart)', () => {
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('running') };
    expect(render().result.current.stage).toBe('none');
  });

  it('lets them in after the time limit, without restarting', async () => {
    mockState = { ...idle, isDownloading: true };
    const { result } = render();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.launchScreenMaxMs));
    expect(result.current.stage).toBe('none');
    expect(steps()).toContain('launch_timeout');
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('a restart that fails lets them carry on, and is reported', async () => {
    mockReload.mockRejectedValue(new Error('no'));
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    const { result } = render();
    await act(() => result.current.onScreenShown());
    await act(() =>
      jest.advanceTimersByTime(UPDATE_TIMING.restartDelayMs + UPDATE_TIMING.flushBeforeRestartMs)
    );
    expect(result.current.stage).toBe('none');
    expect(steps()).toContain('restart_failed');
    expect(mockReport).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ flow: 'updates', action: 'restart' })
    );
  });

  it('a check still running after a long wait before the app started stays quiet', () => {
    mockUpdates.launchDuration = UPDATE_TIMING.launchFindMaxMs;
    mockState = { ...idle, isStartupProcedureRunning: true, isChecking: true };
    const { result, rerender } = render();
    mockState = { ...idle, isStartupProcedureRunning: true, isDownloading: true };
    rerender();
    expect(result.current.stage).toBe('none');
  });

  it('an optional update downloaded at launch is offered, never restarted by itself', async () => {
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: optional('next') };
    const { result } = render();
    await act(() => result.current.onScreenShown());
    expect(result.current.stage).toBe('ready');
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnSettleMs));
    expect(result.current.readyShown).toBe(true);
    expect(mockReload).not.toHaveBeenCalled();
  });
});

describe('a quick start (the app opens at once)', () => {
  const checking = { ...idle, isStartupProcedureRunning: true, isChecking: true };

  it('shows nothing while the launch check runs, then the full screen when it finds an update', async () => {
    mockState = checking;
    const { result, rerender } = render();
    expect(result.current.stage).toBe('none');
    mockState = {
      ...idle,
      isStartupProcedureRunning: true,
      isDownloading: true,
      downloadProgress: 0.1,
    };
    rerender();
    expect(result.current.stage).toBe('downloading');
    expect(result.current.percent).toBe(10);
    await act(() => result.current.onScreenShown());
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    rerender();
    expect(result.current.stage).toBe('applying');
    await act(() =>
      jest.advanceTimersByTime(UPDATE_TIMING.restartDelayMs + UPDATE_TIMING.flushBeforeRestartMs)
    );
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('a launch check that finds nothing ends the launch: a later download stays quiet', () => {
    mockState = checking;
    const { result, rerender } = render();
    mockState = { ...idle };
    rerender();
    mockState = { ...idle, isDownloading: true };
    rerender();
    expect(result.current.stage).toBe('none');
  });

  it('an update found later than the launch window waits for "Update ready"', async () => {
    mockState = checking;
    const { result, rerender } = render();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.launchFindMaxMs));
    mockState = { ...idle, isStartupProcedureRunning: true, isDownloading: true };
    rerender();
    expect(result.current.stage).toBe('none');
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    rerender();
    expect(result.current.stage).toBe('ready');
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('a download already under way when the window ends keeps its screen', async () => {
    mockState = checking;
    const { result, rerender } = render();
    mockState = { ...idle, isStartupProcedureRunning: true, isDownloading: true };
    rerender();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.launchFindMaxMs));
    expect(result.current.stage).toBe('downloading');
  });

  it('never restarts by itself after an update failed to start (no restart loop)', async () => {
    mockUpdates.isEmergencyLaunch = true;
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    const { result } = render();
    await act(() => result.current.onScreenShown());
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.restartGiveUpMs));
    expect(result.current.stage).toBe('ready');
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('never takes the full screen again after a restart in this run', () => {
    mockState = {
      ...idle,
      restartCount: 1,
      isUpdatePending: true,
      downloadedUpdate: required('next'),
    };
    expect(render().result.current.stage).toBe('ready');
  });

  describe('never covers someone mid-task', () => {
    const findsUpdate = (rerender: () => void) => {
      mockState = { ...idle, isStartupProcedureRunning: true, isDownloading: true };
      rerender();
    };

    it('a text field in use: no full screen, the update waits for "Update ready"', () => {
      mockRN.TextInput.State.currentlyFocusedInput = () => ({});
      mockState = checking;
      const { result, rerender } = render();
      findsUpdate(rerender);
      expect(result.current.stage).toBe('none');
      // The field closing does not bring the cover back.
      mockRN.TextInput.State.currentlyFocusedInput = () => null;
      rerender();
      expect(result.current.stage).toBe('none');
      mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
      rerender();
      expect(result.current.stage).toBe('ready');
      expect(mockReload).not.toHaveBeenCalled();
      expect(steps()).toContain('launch_quiet');
    });

    it.each(['signup', 'onboarding'] as const)('on a %s step: no full screen', (spot) => {
      setUpdateSpot(spot);
      mockState = checking;
      const { result, rerender } = render();
      findsUpdate(rerender);
      expect(result.current.stage).toBe('none');
    });

    it('with a sign-in sheet open: no full screen', () => {
      setUpdateSpot('welcome');
      holdUpdate('signin');
      mockState = checking;
      const { result, rerender } = render();
      findsUpdate(rerender);
      expect(result.current.stage).toBe('none');
    });

    it('the signed-out welcome screen, nothing typed: the full screen as usual', () => {
      setUpdateSpot('welcome');
      mockState = checking;
      const { result, rerender } = render();
      findsUpdate(rerender);
      expect(result.current.stage).toBe('downloading');
    });

    it('once the full screen is up, it stays up', () => {
      mockState = checking;
      const { result, rerender } = render();
      findsUpdate(rerender);
      expect(result.current.stage).toBe('downloading');
      setUpdateSpot('signup');
      rerender();
      expect(result.current.stage).toBe('downloading');
    });
  });
});

describe('required by the server (lowest update number)', () => {
  it('an update sent optional is applied at launch when this bundle is below the lowest', async () => {
    gateNow = gate();
    mockState = { ...idle, isDownloading: true };
    const { result, rerender } = render();
    await act(() => result.current.onScreenShown());
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: optional('next') };
    rerender();
    expect(result.current.stage).toBe('applying');
    await act(() =>
      jest.advanceTimersByTime(UPDATE_TIMING.restartDelayMs + UPDATE_TIMING.flushBeforeRestartMs)
    );
    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      'app_update',
      expect.objectContaining({ step: 'applying', required: true, by_server: true })
    );
  });

  it('the gate arriving after the download still makes it required', () => {
    mockState = { ...idle, isDownloading: true };
    const { result, rerender } = render();
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: optional('next') };
    rerender();
    expect(result.current.stage).toBe('ready');
    gateNow = gate();
    rerender();
    expect(result.current.stage).toBe('applying');
  });

  it('a bundle at or above the lowest is not required by the server', () => {
    gateNow = gate({ min_update: 3 });
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: optional('next') };
    expect(render().result.current.stage).toBe('ready');
  });

  it('found later (on a return), it is still only offered: never a restart without a tap', async () => {
    gateNow = gate();
    const { result, rerender } = render();
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: optional('next') };
    rerender();
    expect(result.current.stage).toBe('ready');
    await act(() => mockAppStateHandler('background'));
    await act(() => mockAppStateHandler('active'));
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnSettleMs));
    expect(result.current.readyShown).toBe(true);
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('nothing to download: lets them in, reported to analytics once', () => {
    gateNow = gate();
    mockState = { ...idle, isStartupProcedureRunning: true, isChecking: true };
    const { result, rerender } = render();
    expect(steps()).not.toContain('server_required_none');
    mockState = { ...idle };
    rerender();
    rerender();
    expect(result.current.stage).toBe('none');
    expect(steps().filter((s) => s === 'server_required_none')).toHaveLength(1);
    expect(mockReport).not.toHaveBeenCalled();
  });
});

describe('coming back to the app', () => {
  const goAway = () => act(() => mockAppStateHandler('background'));
  const comeBack = () => act(() => mockAppStateHandler('active'));

  it('checks for an update after 30+ minutes away, not before', async () => {
    render();
    await goAway();
    jest.advanceTimersByTime(UPDATE_TIMING.recheckAwayMs - 1000);
    await comeBack();
    expect(mockCheck).not.toHaveBeenCalled();
    await goAway();
    jest.advanceTimersByTime(UPDATE_TIMING.recheckAwayMs);
    await comeBack();
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('after a failed check, tries again after 5 minutes away', async () => {
    mockState = { ...idle, checkError: { message: 'Failed to connect' } };
    render();
    jest.advanceTimersByTime(UPDATE_TIMING.retryGapMs);
    await goAway();
    await comeBack();
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  it('still checks on return when the running update reads as "pending"', async () => {
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('running') };
    render();
    await goAway();
    jest.advanceTimersByTime(UPDATE_TIMING.recheckAwayMs);
    await comeBack();
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  it('never checks while they are using the app', () => {
    render();
    jest.advanceTimersByTime(UPDATE_TIMING.recheckAwayMs * 4);
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it('offers "Update ready" 2 s after they come back, at a safe moment', async () => {
    const { result, rerender } = render();
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    rerender();
    expect(result.current.stage).toBe('ready');
    expect(result.current.readyShown).toBe(false); // never pops up mid-session
    await goAway();
    await comeBack();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnSettleMs));
    expect(result.current.readyShown).toBe(true);
    expect(mockReload).not.toHaveBeenCalled(); // only their tap restarts
  });

  it('looks again for a few seconds when something was briefly busy at +2 s', async () => {
    const { result, rerender } = render();
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    rerender();
    const release = holdUpdate('save');
    await goAway();
    await comeBack();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnSettleMs));
    expect(result.current.readyShown).toBe(false);
    release();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnLookAgainMs));
    expect(result.current.readyShown).toBe(true);
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnLookForMs));
    expect(steps().filter((s) => s === 'ready')).toHaveLength(1);
  });

  it('holds it during onboarding, while a post is being made, or with the keyboard up', async () => {
    const { result, rerender } = render();
    mockState = { ...idle, isUpdatePending: true, downloadedUpdate: required('next') };
    rerender();

    setUpdateSpot('onboarding');
    await goAway();
    await comeBack();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnLookForMs));
    expect(result.current.readyShown).toBe(false);

    setUpdateSpot('app');
    const release = holdUpdate('save');
    await goAway();
    await comeBack();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnLookForMs));
    expect(result.current.readyShown).toBe(false);
    release();

    mockRN.Keyboard.isVisible = () => true;
    await goAway();
    await comeBack();
    await act(() => jest.advanceTimersByTime(UPDATE_TIMING.returnLookForMs));
    expect(result.current.readyShown).toBe(false);
    expect(steps()).toContain('held');
  });

  it('"Restart now" restarts once, however often it is tapped', async () => {
    const { result } = render();
    await act(() => {
      result.current.restart();
      result.current.restart();
      jest.advanceTimersByTime(UPDATE_TIMING.flushBeforeRestartMs);
    });
    expect(mockReload).toHaveBeenCalledTimes(1);
  });
});

describe('reporting', () => {
  it('a failed check or download goes to analytics only, never as an error', () => {
    mockState = {
      ...idle,
      checkError: { message: 'Failed to connect' },
      downloadError: { message: 'timed out' },
    };
    render();
    expect(steps()).toEqual(expect.arrayContaining(['check_failed', 'download_failed']));
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('an update that failed to start (fell back to the build’s own code) is reported once', () => {
    mockUpdates.isEmergencyLaunch = true;
    mockUpdates.emergencyLaunchReason = 'crashed';
    render();
    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(mockReport).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'crashed' }),
      expect.objectContaining({ flow: 'updates', action: 'launchFallback' })
    );
  });

  it('does nothing at all when updates are off (a development build)', () => {
    mockUpdates.isEnabled = false;
    gateNow = gate();
    mockState = { ...idle, isDownloading: true };
    expect(render().result.current.stage).toBe('none');
    expect(steps()).toEqual([]);
  });
});
