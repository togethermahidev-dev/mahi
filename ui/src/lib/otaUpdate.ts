/**
 * Over-the-air updates — the pure rules. The hook is hooks/useOtaUpdate.ts, the screens
 * components/OtaUpdate.tsx, when "Update ready" may appear lib/updateHold.ts.
 *
 * The app opens at once from the code it already has (app.config.js `fallbackToCacheTimeout: 0`)
 * and the launch check runs behind it.
 *   - The launch check still running as the app's code starts (within the launch window), or an
 *     update still downloading or downloaded-not-running, owns the launch: the full screen,
 *     Downloading → Applying → restart.
 *   - One found later (a slow check, or a check on coming back) never takes the screen or
 *     restarts on its own: it is offered as "Update ready", required or not.
 *   - Required: sent required (app.config.js `extra.update.mandatory`, read back from the
 *     update's manifest), a roll back, or the server's lowest update number for this version
 *     (`get_app_gate` → `min_update`, `min_update_version`).
 *   - Never a restart loop: after a restart in this run, or when the last update failed to start,
 *     nothing restarts by itself.
 */
import { UPDATE_TIMING } from '@/constants/updates';
import type { AppGate } from '@/lib/versionGate';

export type OtaStage = 'none' | 'downloading' | 'applying' | 'ready';

/** The `step` of the one `app_update` analytics event (lib/analytics.ts). */
export type UpdateStep =
  | 'downloading'
  | 'applying'
  | 'launch_timeout'
  | 'launch_quiet'
  | 'ready'
  | 'held'
  | 'check_failed'
  | 'download_failed'
  | 'restart_failed'
  | 'emergency_launch'
  | 'server_required_none';

/** What an update looks like to these rules (expo-updates' UpdateInfo). */
export interface UpdateLike {
  /** 'new' or 'rollback'. */
  type: string;
  updateId?: string;
  manifest?: unknown;
}

/** The parts of expo-updates' useUpdates() these rules read. */
export interface UpdatesSnapshot {
  isDownloading: boolean;
  isUpdatePending: boolean;
  isRestarting: boolean;
  /** The launch check (checkAutomatically ON_LOAD) has not finished yet. */
  isStartupProcedureRunning?: boolean;
  isChecking?: boolean;
  /** Restarts of the app's code since the phone started the app. */
  restartCount?: number;
  downloadedUpdate?: UpdateLike;
  availableUpdate?: UpdateLike;
}

const objectAt = (v: unknown, key: string): Record<string, unknown> | null => {
  const next = v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : null;
  return next && typeof next === 'object' ? (next as Record<string, unknown>) : null;
};

/** The update was sent required, or is a roll back. */
export function isRequired(update: UpdateLike | undefined): boolean {
  if (!update) return false;
  if (update.type === 'rollback') return true;
  const flags = objectAt(
    objectAt(objectAt(objectAt(update.manifest, 'extra'), 'expoClient'), 'extra'),
    'update'
  );
  return flags?.mandatory === true;
}

/**
 * The server requires a newer update for this bundle: the gate is on, names this app's version,
 * and this bundle's update number is below its lowest. Missing keys (an older server) or no gate
 * at all require nothing.
 */
export function serverRequires(
  gate: AppGate | null,
  app: { version: string; update: number }
): boolean {
  if (!gate || !gate.enabled) return false;
  const min = gate.min_update ?? null;
  const version = gate.min_update_version ?? null;
  if (min === null || version === null) return false;
  return version === app.version && app.update < min;
}

/** A downloaded update waiting to start — never the one already running. */
export function pendingIsNew(u: UpdatesSnapshot, runningId: string | null): boolean {
  if (!u.isUpdatePending) return false;
  const d = u.downloadedUpdate;
  return !(d?.type === 'new' && d.updateId && d.updateId === runningId);
}

/**
 * Decided ONCE, as the app's code starts: does an update own this launch? `waitedMs` is how long
 * the app had already been starting; `emergency` that the last update failed to start.
 */
export function launchPhase(
  u: UpdatesSnapshot,
  runningId: string | null,
  o: { waitedMs: number; emergency: boolean }
): boolean {
  if (o.emergency || (u.restartCount ?? 0) > 0) return false;
  if (u.isDownloading || pendingIsNew(u, runningId)) return true;
  const checking = Boolean(u.isStartupProcedureRunning || u.isChecking);
  return checking && o.waitedMs < UPDATE_TIMING.launchFindMaxMs;
}

/** The launch check has ended with nothing new to install. */
export function launchOver(u: UpdatesSnapshot, runningId: string | null): boolean {
  return (
    !u.isStartupProcedureRunning && !u.isChecking && !u.isDownloading && !pendingIsNew(u, runningId)
  );
}

export function otaStage(
  u: UpdatesSnapshot,
  o: {
    launch: boolean;
    runningId: string | null;
    restartFailed: boolean;
    timedOut: boolean;
    serverRequired: boolean;
  }
): OtaStage {
  if (o.restartFailed) return 'none';
  if (u.isRestarting) return 'applying';
  const pending = pendingIsNew(u, o.runningId);
  if (o.launch && !o.timedOut) {
    if (u.isDownloading) return 'downloading';
    if (pending) return isRequired(u.downloadedUpdate) || o.serverRequired ? 'applying' : 'ready';
    return 'none';
  }
  return pending ? 'ready' : 'none';
}

/**
 * The server requires an update, but the launch check has ended with none to install (none
 * published, or no signal): let them in (fail open) and report it once.
 */
export function serverRequiredButNothing(
  u: UpdatesSnapshot,
  runningId: string | null,
  serverRequired: boolean
): boolean {
  return serverRequired && !u.isRestarting && launchOver(u, runningId);
}

/**
 * Back at the front: check again after 30+ minutes away, or after a failed check or download (at
 * most every 5 minutes). expo-updates itself checks only at a full start.
 */
export function shouldCheckOnReturn(r: {
  awayMs: number;
  lastFailed: boolean;
  sinceLastTryMs: number;
}): boolean {
  if (r.lastFailed && r.sinceLastTryMs >= UPDATE_TIMING.retryGapMs) return true;
  return r.awayMs >= UPDATE_TIMING.recheckAwayMs;
}

/** Download progress (0–1) as a whole percent. */
export function progressPercent(progress: number | undefined): number {
  if (progress === undefined || !Number.isFinite(progress)) return 0;
  return Math.round(Math.min(1, Math.max(0, progress)) * 100);
}

/** The update this phone should run failed to start, and it fell back to the build's own code. */
export function emergencyLaunchFault(r: {
  isEmergencyLaunch: boolean;
  emergencyLaunchReason: string | null;
}): Error | null {
  if (!r.isEmergencyLaunch) return null;
  return new Error(r.emergencyLaunchReason || 'no reason given');
}
