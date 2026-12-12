import { join } from 'path';
import {
  emergencyLaunchFault,
  isRequired,
  launchOver,
  launchPhase,
  otaStage,
  pendingIsNew,
  progressPercent,
  serverRequires,
  serverRequiredButNothing,
  shouldCheckOnReturn,
  type UpdateLike,
  type UpdatesSnapshot,
} from '../otaUpdate';
import type { AppGate } from '../versionGate';
import { UPDATE_TIMING } from '@/constants/updates';

const RUNNING = 'running-id';
const manifestWith = (update: unknown) => ({ extra: { expoClient: { extra: { update } } } });
const newUpdate = (id: string, update: unknown = { mandatory: true }) => ({
  type: 'new',
  updateId: id,
  manifest: manifestWith(update),
});
const optional = (id: string) => newUpdate(id, { mandatory: false });
const idle: UpdatesSnapshot = { isDownloading: false, isUpdatePending: false, isRestarting: false };
const pending = (update: UpdateLike = newUpdate('next')): UpdatesSnapshot => ({
  ...idle,
  isUpdatePending: true,
  downloadedUpdate: update,
});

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
const app = { version: '1.0.0', update: 3 };

describe('isRequired (set when the update was sent)', () => {
  it('reads the mandatory flag from the update', () => {
    expect(isRequired(newUpdate('a'))).toBe(true);
    expect(isRequired(optional('a'))).toBe(false);
    expect(isRequired(newUpdate('a', null))).toBe(false);
    expect(isRequired({ type: 'new', manifest: {} })).toBe(false);
    expect(isRequired(undefined)).toBe(false);
  });
  it('treats a roll back as required', () => {
    expect(isRequired({ type: 'rollback' })).toBe(true);
  });
});

describe('serverRequires (the server names a lowest update number)', () => {
  it('requires an update when this bundle is below the lowest update for this version', () => {
    expect(serverRequires(gate(), app)).toBe(true);
  });
  it('lets the lowest update and newer ones through', () => {
    expect(serverRequires(gate(), { version: '1.0.0', update: 5 })).toBe(false);
    expect(serverRequires(gate(), { version: '1.0.0', update: 9 })).toBe(false);
  });
  it('only counts for the version it names', () => {
    expect(serverRequires(gate({ min_update_version: '1.1.0' }), app)).toBe(false);
  });
  it('never requires while the gate is switched off', () => {
    expect(serverRequires(gate({ enabled: false }), app)).toBe(false);
  });
  it('fails open when the gate is missing, or an older server leaves the keys out', () => {
    expect(serverRequires(null, app)).toBe(false);
    const old = gate();
    delete old.min_update;
    delete old.min_update_version;
    expect(serverRequires(old, app)).toBe(false);
    expect(serverRequires(gate({ min_update: null }), app)).toBe(false);
    expect(serverRequires(gate({ min_update_version: null }), app)).toBe(false);
  });
});

describe('pendingIsNew', () => {
  it('ignores a "downloaded" update that is the one already running', () => {
    expect(pendingIsNew(pending(newUpdate(RUNNING)), RUNNING)).toBe(false);
  });
  it('is true for a downloaded update that is not running yet', () => {
    expect(pendingIsNew(pending(), RUNNING)).toBe(true);
  });
  it('is false when nothing is waiting', () => {
    expect(pendingIsNew(idle, RUNNING)).toBe(false);
  });
});

describe('launchPhase (decided once, as the app starts)', () => {
  const fresh = { waitedMs: 0, emergency: false };
  it('a download already running takes the full screen', () => {
    expect(launchPhase({ ...idle, isDownloading: true }, RUNNING, fresh)).toBe(true);
  });
  it('a new update already downloaded takes the full screen', () => {
    expect(launchPhase(pending(), RUNNING, fresh)).toBe(true);
  });
  it('the launch check still running right after a quick start owns the launch', () => {
    expect(launchPhase({ ...idle, isStartupProcedureRunning: true }, RUNNING, fresh)).toBe(true);
    expect(launchPhase({ ...idle, isChecking: true }, RUNNING, fresh)).toBe(true);
  });
  it('a check still running after the launch window stays quiet', () => {
    const late = { waitedMs: UPDATE_TIMING.launchFindMaxMs, emergency: false };
    expect(launchPhase({ ...idle, isChecking: true }, RUNNING, late)).toBe(false);
  });
  it('nothing happening stays quiet', () => {
    expect(launchPhase(idle, RUNNING, fresh)).toBe(false);
    expect(launchPhase(pending(newUpdate(RUNNING)), RUNNING, fresh)).toBe(false);
  });
  it('never after a restart in this run, or after an update failed to start (no restart loop)', () => {
    expect(launchPhase({ ...pending(), restartCount: 1 }, RUNNING, fresh)).toBe(false);
    expect(launchPhase(pending(), RUNNING, { waitedMs: 0, emergency: true })).toBe(false);
  });
});

describe('launchOver', () => {
  it('is over once nothing is starting, checking, downloading or waiting', () => {
    expect(launchOver(idle, RUNNING)).toBe(true);
    expect(launchOver(pending(newUpdate(RUNNING)), RUNNING)).toBe(true);
  });
  it('is not over while any of those is still going', () => {
    expect(launchOver({ ...idle, isStartupProcedureRunning: true }, RUNNING)).toBe(false);
    expect(launchOver({ ...idle, isChecking: true }, RUNNING)).toBe(false);
    expect(launchOver({ ...idle, isDownloading: true }, RUNNING)).toBe(false);
    expect(launchOver(pending(), RUNNING)).toBe(false);
  });
});

describe('otaStage', () => {
  const base = {
    launch: true,
    runningId: RUNNING,
    restartFailed: false,
    timedOut: false,
    serverRequired: false,
  };

  it('downloading at launch shows "Downloading update"', () => {
    expect(otaStage({ ...idle, isDownloading: true }, base)).toBe('downloading');
  });
  it('a required update downloaded at launch shows "Applying update"', () => {
    expect(otaStage(pending(), base)).toBe('applying');
    expect(otaStage(pending({ type: 'rollback' }), base)).toBe('applying');
  });
  it('an optional one downloaded at launch is offered as "Update ready"', () => {
    expect(otaStage(pending(optional('next')), base)).toBe('ready');
  });
  it('the server can require an update sent as optional', () => {
    expect(otaStage(pending(optional('next')), { ...base, serverRequired: true })).toBe('applying');
  });
  it('never applies the update already running', () => {
    expect(otaStage(pending(newUpdate(RUNNING)), base)).toBe('none');
  });
  it('one found later downloads quietly and is offered — even required, never a restart without a tap', () => {
    const later = { ...base, launch: false, serverRequired: true };
    expect(otaStage({ ...idle, isDownloading: true }, later)).toBe('none');
    expect(otaStage(pending(), later)).toBe('ready');
  });
  it('after the time limit the full screen lets them in; the update is then only offered', () => {
    const late = { ...base, timedOut: true };
    expect(otaStage({ ...idle, isDownloading: true }, late)).toBe('none');
    expect(otaStage(pending(), late)).toBe('ready');
  });
  it('a restart under way shows "Applying update"', () => {
    expect(otaStage({ ...idle, isRestarting: true }, { ...base, launch: false })).toBe('applying');
  });
  it('a failed restart lets the person carry on', () => {
    expect(otaStage(pending(), { ...base, restartFailed: true })).toBe('none');
    expect(otaStage({ ...idle, isRestarting: true }, { ...base, restartFailed: true })).toBe(
      'none'
    );
  });
});

describe('serverRequiredButNothing (fail open)', () => {
  it('is true when the server requires an update but the launch check found none', () => {
    expect(serverRequiredButNothing(idle, RUNNING, true)).toBe(true);
    expect(serverRequiredButNothing(pending(newUpdate(RUNNING)), RUNNING, true)).toBe(true);
  });
  it('waits while the check or a download is still going, or an update is waiting', () => {
    expect(serverRequiredButNothing({ ...idle, isStartupProcedureRunning: true }, RUNNING, true)).toBe(
      false
    );
    expect(serverRequiredButNothing({ ...idle, isDownloading: true }, RUNNING, true)).toBe(false);
    expect(serverRequiredButNothing(pending(), RUNNING, true)).toBe(false);
  });
  it('is false when the server requires nothing', () => {
    expect(serverRequiredButNothing(idle, RUNNING, false)).toBe(false);
  });
});

describe('shouldCheckOnReturn', () => {
  it('checks after 30 minutes away', () => {
    expect(
      shouldCheckOnReturn({ awayMs: UPDATE_TIMING.recheckAwayMs, lastFailed: false, sinceLastTryMs: 0 })
    ).toBe(true);
    expect(
      shouldCheckOnReturn({
        awayMs: UPDATE_TIMING.recheckAwayMs - 1,
        lastFailed: false,
        sinceLastTryMs: UPDATE_TIMING.recheckAwayMs,
      })
    ).toBe(false);
  });
  it('after a failure, tries again on return at most every 5 minutes', () => {
    expect(
      shouldCheckOnReturn({ awayMs: 1000, lastFailed: true, sinceLastTryMs: UPDATE_TIMING.retryGapMs })
    ).toBe(true);
    expect(
      shouldCheckOnReturn({
        awayMs: 1000,
        lastFailed: true,
        sinceLastTryMs: UPDATE_TIMING.retryGapMs - 1,
      })
    ).toBe(false);
  });
});

describe('progressPercent', () => {
  it('is a whole percent, clamped', () => {
    expect(progressPercent(undefined)).toBe(0);
    expect(progressPercent(0.426)).toBe(43);
    expect(progressPercent(2)).toBe(100);
    expect(progressPercent(-1)).toBe(0);
    expect(progressPercent(Number.NaN)).toBe(0);
  });
});

describe('emergencyLaunchFault', () => {
  it('reports an update that failed to start, with its reason', () => {
    expect(emergencyLaunchFault({ isEmergencyLaunch: false, emergencyLaunchReason: null })).toBe(
      null
    );
    expect(
      emergencyLaunchFault({ isEmergencyLaunch: true, emergencyLaunchReason: 'bad bundle' })?.message
    ).toBe('bad bundle');
    expect(
      emergencyLaunchFault({ isEmergencyLaunch: true, emergencyLaunchReason: null })?.message
    ).toBe('no reason given');
  });
});

describe('app.config.js update settings', () => {
  const configPath = join(__dirname, '..', '..', '..', 'app.config.js');
  type Config = {
    updates: { checkAutomatically: string; fallbackToCacheTimeout: number };
    extra: { update?: { mandatory: boolean } };
  };
  const load = (optionalFlag?: string): Config => {
    const before = process.env.MAHI_UPDATE_OPTIONAL;
    if (optionalFlag === undefined) delete process.env.MAHI_UPDATE_OPTIONAL;
    else process.env.MAHI_UPDATE_OPTIONAL = optionalFlag;
    let config: Config | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      config = require(configPath) as Config;
    });
    if (before === undefined) delete process.env.MAHI_UPDATE_OPTIONAL;
    else process.env.MAHI_UPDATE_OPTIONAL = before;
    return config as Config;
  };

  it('opens at once and checks behind the app', () => {
    const { updates } = load();
    expect(updates.fallbackToCacheTimeout).toBe(0);
    expect(updates.checkAutomatically).toBe('ON_LOAD');
  });
  it('sends every update required unless sent with MAHI_UPDATE_OPTIONAL=1', () => {
    expect(load().extra.update).toEqual({ mandatory: true });
    expect(load('1').extra.update).toEqual({ mandatory: false });
    expect(load('0').extra.update).toEqual({ mandatory: true });
  });
});
