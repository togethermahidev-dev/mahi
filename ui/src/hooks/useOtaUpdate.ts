/**
 * Over-the-air updates: which update screen shows, and when the app restarts. The rules are
 * lib/otaUpdate.ts, the screens components/OtaUpdate.tsx, when "Update ready" may appear
 * lib/updateHold.ts, the timings constants/updates.ts.
 *
 *   - At a full start the app opens at once and the launch check runs behind it. An update it
 *     finds within UPDATE_TIMING.launchFindMaxMs of opening — or one still downloading, or
 *     downloaded and not yet running — takes the full screen: "Downloading update" with its real
 *     progress, then "Applying update", and the app restarts by itself, only once that screen is
 *     actually on show. It lets the person in after UPDATE_TIMING.launchScreenMaxMs; the update
 *     then installs at the next start. The cover never goes up over a text field in use, a sign-up
 *     or onboarding step or an open sign-in sheet: that update downloads quietly and is offered as
 *     "Update ready" at the next safe moment.
 *   - Required (sent required, a roll back, or below the server's lowest update number) restarts
 *     by itself only at a full start. Found later, it is offered as "Update ready" with only
 *     "Restart now": nobody is restarted mid-use without a tap. The server requiring an update
 *     that can't be found lets the person in (reported once).
 *   - The only other check is when the app comes back to the front after 30+ minutes away (5+
 *     after a failed check or download). That download is quiet; "Update ready" is offered ~2 s
 *     after a return, only at a safe moment.
 *   - A restart that fails lets the person carry on. Failed checks and downloads go to analytics
 *     only — a lost signal is not a fault.
 *
 * Every step is the one `app_update` analytics event (`record`).
 */
/* eslint-disable react-hooks/refs -- on purpose: whether this launch owns the full screen is
   decided once, in the render where the cover would first go up, and kept in refs so it never
   flashes or comes back (a state change would show one frame of the wrong screen first). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, TextInput } from 'react-native';
import * as Updates from 'expo-updates';
import { UPDATE_TIMING } from '@/constants/updates';
import { OTA_NUMBER } from '@/constants/ota';
import {
  emergencyLaunchFault,
  isRequired,
  launchOver,
  launchPhase,
  otaStage,
  pendingIsNew,
  progressPercent,
  serverRequiredButNothing,
  serverRequires,
  shouldCheckOnReturn,
  type OtaStage,
  type UpdateStep,
  type UpdatesSnapshot,
} from '@/lib/otaUpdate';
import { canCoverAtLaunch, canShowUpdateNow } from '@/lib/updateHold';
import type { AppGate } from '@/lib/versionGate';
import { APP_VERSION } from '@/lib/appBuild';
import { track } from '@/lib/analytics';
import { posthog } from '@/lib/posthog';
import { reportError } from '@/lib/sentry';

function record(
  step: UpdateStep,
  extra: { required?: boolean; by_server?: boolean; held_minutes?: number } = {}
): void {
  track('app_update', { step, ...extra });
}

/** Someone is typing: a text field has focus, or the keyboard is up. */
function inputInUse(): boolean {
  const focused = (
    TextInput as unknown as { State?: { currentlyFocusedInput?: () => unknown } }
  ).State?.currentlyFocusedInput?.();
  return focused != null || (Keyboard.isVisible?.() ?? false);
}

/** Send the analytics waiting on the phone (at most a second), or the restart loses them. */
function flushAnalytics(): Promise<void> {
  const flushed = Promise.resolve()
    .then(() => posthog.flush())
    .catch(() => undefined);
  const timeout = new Promise<void>((resolve) =>
    setTimeout(resolve, UPDATE_TIMING.flushBeforeRestartMs)
  );
  return Promise.race([flushed.then(() => undefined), timeout]);
}

export interface OtaUpdateView {
  stage: OtaStage;
  /** "Update ready" has passed the safe-moment rule and is on show. */
  readyShown: boolean;
  percent: number;
  restart: () => void;
  /** The full screen reports it is on show (the Modal's onShow). */
  onScreenShown: () => void;
}

/** `gate`: the server's update gate (`get_app_gate`), null until read or when unreadable. */
export function useOtaUpdate(gate: AppGate | null): OtaUpdateView {
  const updates = Updates.useUpdates() as unknown as UpdatesSnapshot & {
    isChecking: boolean;
    downloadProgress?: number;
    checkError?: { message?: string };
    downloadError?: { message?: string };
    lastCheckForUpdateTimeSinceRestart?: Date;
  };
  const enabled = Updates.isEnabled;
  const runningId = Updates.updateId ?? null;
  const serverRequired = serverRequires(gate, { version: APP_VERSION, update: OTA_NUMBER });

  // Decided ONCE, as the app's code starts. Any wait before it (an older build's splash waiting
  // for the update) counts towards the launch window.
  const waitedMs = Updates.launchDuration ?? 0;
  const launchRef = useRef<boolean | null>(null);
  if (launchRef.current === null) {
    launchRef.current =
      enabled &&
      launchPhase(updates, runningId, { waitedMs, emergency: Updates.isEmergencyLaunch });
  }
  // The launch ends when its check finds nothing, or finds nothing in time.
  const [launchEnded, setLaunchEnded] = useState(false);
  // Once the full screen is up, it stays up (the window and the mid-task rule no longer matter).
  const claimed = useRef(false);
  // The launch update met someone mid-task: it downloads quietly instead.
  const quiet = useRef(false);
  let launch = Boolean(launchRef.current) && !launchEnded && !quiet.current;

  const [timedOut, setTimedOut] = useState(false);
  const [restartFailed, setRestartFailed] = useState(false);
  const [screenShown, setScreenShown] = useState(false);
  const [readyShown, setReadyShown] = useState(false);

  const stageFor = (asLaunch: boolean): OtaStage =>
    enabled
      ? otaStage(updates, { launch: asLaunch, runningId, restartFailed, timedOut, serverRequired })
      : 'none';
  let stage = stageFor(launch);
  // Never raise the cover over a text field in use or a sign-up / onboarding step: decided the
  // moment it would first go up, in this render, so it never flashes.
  const wouldCover = stage === 'downloading' || (stage === 'applying' && !updates.isRestarting);
  if (
    wouldCover &&
    launch &&
    !claimed.current &&
    !canCoverAtLaunch({ inputFocused: inputInUse() })
  ) {
    quiet.current = true;
    launch = false;
    stage = stageFor(false);
  }
  if (stage === 'downloading' || stage === 'applying') claimed.current = true;
  const wentQuiet = quiet.current;
  useEffect(() => {
    if (wentQuiet) record('launch_quiet');
  }, [wentQuiet]);
  const required =
    isRequired(updates.downloadedUpdate ?? updates.availableUpdate) || serverRequired;

  // The latest values, for timers and listeners.
  const now = useRef({ stage, required, serverRequired, isRestarting: false, busy: false, failed: false });
  now.current = {
    stage,
    required,
    serverRequired,
    isRestarting: updates.isRestarting,
    // Never raw isUpdatePending: after an update was installed it can stay true for the code
    // already running, which would switch the return check off for the whole session.
    busy: updates.isChecking || updates.isDownloading || pendingIsNew(updates, runningId),
    failed: Boolean(updates.checkError || updates.downloadError),
  };

  // The launch check ended with nothing to install: anything found later is quiet.
  const over = launch && launchOver(updates, runningId);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ends the launch once, after the render that saw it
    if (over) setLaunchEnded(true);
  }, [over]);

  // Nothing found within the launch window: the person is using the app by now.
  const launchAtStart = launchRef.current;
  useEffect(() => {
    if (!launchAtStart) return;
    const timer = setTimeout(
      () => {
        if (!claimed.current) setLaunchEnded(true);
      },
      Math.max(0, UPDATE_TIMING.launchFindMaxMs - waitedMs)
    );
    return () => clearTimeout(timer);
    // waitedMs is fixed for the life of the app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchAtStart]);

  // The server requires an update, but none came at launch: they are let in; reported once.
  const nothingToInstall = enabled && serverRequiredButNothing(updates, runningId, serverRequired);
  const reportedNothing = useRef(false);
  useEffect(() => {
    if (!nothingToInstall || reportedNothing.current) return;
    reportedNothing.current = true;
    record('server_required_none', { required: true, by_server: true });
  }, [nothingToInstall]);

  // "Downloading update", once, as it shows.
  const downloadingShown = stage === 'downloading';
  useEffect(() => {
    if (downloadingShown)
      record('downloading', {
        required: now.current.required,
        by_server: now.current.serverRequired,
      });
  }, [downloadingShown]);

  // The full screen never holds anyone for good.
  const covering = stage === 'downloading' || (stage === 'applying' && !updates.isRestarting);
  useEffect(() => {
    if (!covering) return;
    const timer = setTimeout(() => {
      setTimedOut(true);
      record('launch_timeout');
    }, UPDATE_TIMING.launchScreenMaxMs);
    return () => clearTimeout(timer);
  }, [covering]);

  // One restart at a time; one that has not happened after a few seconds counts as failed, so
  // "Applying update" never stays.
  const restarting = useRef(false);
  const shownRef = useRef(false);
  const restart = useCallback(() => {
    if (restarting.current) return;
    restarting.current = true;
    record('applying', { required: now.current.required, by_server: now.current.serverRequired });
    let ended = false;
    const fail = (e: unknown) => {
      if (ended) return;
      ended = true;
      // Let them out first, so a failing report can never trap them.
      restarting.current = false;
      setRestartFailed(true);
      shownRef.current = false;
      setReadyShown(false);
      record('restart_failed');
      reportError(e, { flow: 'updates', action: 'restart', level: 'warning' });
    };
    const giveUp = setTimeout(() => {
      if (!now.current.isRestarting) fail(new Error('the restart did not happen'));
    }, UPDATE_TIMING.restartGiveUpMs);
    flushAnalytics()
      .then(() => Updates.reloadAsync())
      .catch((e: unknown) => {
        clearTimeout(giveUp);
        fail(e);
      });
  }, []);

  // A required update at launch restarts by itself — once its screen is on show.
  const autoRestart = stage === 'applying' && screenShown && !updates.isRestarting;
  useEffect(() => {
    if (!autoRestart) return;
    const timer = setTimeout(restart, UPDATE_TIMING.restartDelayMs);
    return () => clearTimeout(timer);
  }, [autoRestart, restart]);

  // "Update ready" only at a safe moment (lib/updateHold.ts): judged ~2 s after a return (a
  // notification tap lands first) and once after start-up.
  const heldSince = useRef<number | null>(null);
  const judgeReady = useCallback(() => {
    if (now.current.stage !== 'ready' || shownRef.current) return;
    const safe = canShowUpdateNow({
      keyboardVisible: Keyboard.isVisible?.() ?? false,
      appActive: AppState.currentState === 'active',
    });
    if (safe) {
      const waited =
        heldSince.current === null ? 0 : Math.round((Date.now() - heldSince.current) / 60_000);
      heldSince.current = null;
      shownRef.current = true;
      setReadyShown(true);
      record('ready', {
        required: now.current.required,
        by_server: now.current.serverRequired,
        held_minutes: waited,
      });
      return;
    }
    if (heldSince.current === null) {
      heldSince.current = Date.now();
      record('held', { required: now.current.required });
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(judgeReady, UPDATE_TIMING.returnSettleMs);
    return () => clearTimeout(timer);
  }, [enabled, judgeReady]);

  // Coming back to the front: judge "Update ready", and check again after a long time away or a
  // failure. Only the background counts as away (Face ID, Control Centre and alerts only make the
  // app inactive).
  useEffect(() => {
    if (!enabled) return;
    let awaySince: number | null = null;
    let lastTry = Date.now(); // the launch check
    // Looks after a return: +2 s, then every 2 s up to +10 s, in case something short (a save)
    // overlapped the first.
    const lookTimes: number[] = [];
    for (
      let ms = UPDATE_TIMING.returnSettleMs;
      ms <= UPDATE_TIMING.returnLookForMs;
      ms += UPDATE_TIMING.returnLookAgainMs
    ) {
      lookTimes.push(ms);
    }
    let looks: ReturnType<typeof setTimeout>[] = [];
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        awaySince ??= Date.now();
        return;
      }
      if (state !== 'active' || awaySince === null) return;
      const at = Date.now();
      const awayMs = at - awaySince;
      awaySince = null;
      looks.forEach(clearTimeout);
      looks = lookTimes.map((ms) => setTimeout(judgeReady, ms));
      if (now.current.busy) return;
      if (
        !shouldCheckOnReturn({
          awayMs,
          lastFailed: now.current.failed,
          sinceLastTryMs: at - lastTry,
        })
      )
        return;
      lastTry = at;
      Updates.checkForUpdateAsync()
        .then((found) => (found.isAvailable ? Updates.fetchUpdateAsync() : null))
        .catch(() => {
          // Recorded from checkError / downloadError below.
        });
    });
    return () => {
      sub.remove();
      looks.forEach(clearTimeout);
    };
  }, [enabled, judgeReady]);

  // Failed checks and downloads: analytics only (a lost signal is not a fault).
  const checkFailed = updates.checkError?.message;
  const checkedAt = updates.lastCheckForUpdateTimeSinceRestart?.getTime();
  const downloadFailed = updates.downloadError?.message;
  useEffect(() => {
    if (checkFailed) record('check_failed');
  }, [checkFailed, checkedAt]);
  useEffect(() => {
    if (downloadFailed) record('download_failed');
  }, [downloadFailed]);

  // Once: the update this phone should run failed to start, so it fell back to the build's own
  // code. Reported — only a new update fixes it.
  useEffect(() => {
    const fault = emergencyLaunchFault({
      isEmergencyLaunch: Updates.isEmergencyLaunch,
      emergencyLaunchReason: Updates.emergencyLaunchReason,
    });
    if (!fault) return;
    record('emergency_launch');
    reportError(fault, { flow: 'updates', action: 'launchFallback' });
  }, []);

  const onScreenShown = useCallback(() => setScreenShown(true), [setScreenShown]);

  return {
    stage,
    readyShown: stage === 'ready' && readyShown,
    percent: progressPercent(updates.downloadProgress),
    restart,
    onScreenShown,
  };
}
