/**
 * Over-the-air updates: the timings and words of the "Downloading update / Applying update /
 * Update ready" screens (components/OtaUpdate.tsx, hooks/useOtaUpdate.ts, lib/otaUpdate.ts,
 * lib/updateHold.ts). One place, so nothing is typed twice.
 */

export const UPDATE_TIMING = Object.freeze({
  /** A required update restarts this long after "Applying update" is on show. */
  restartDelayMs: 400,
  /** Back after this long away: check for an update again. */
  recheckAwayMs: 30 * 60_000,
  /** After a failed check or download, try again on return at most this often. */
  retryGapMs: 5 * 60_000,
  /** A restart that has not happened by now counts as failed (the person is let back in). */
  restartGiveUpMs: 10_000,
  /** At most this long to send waiting analytics before a restart. */
  flushBeforeRestartMs: 1_000,
  /**
   * The longest "Downloading update" covers the app at a full start. After this the person is let
   * in; the update installs at the next start, or is offered when they come back.
   */
  launchScreenMaxMs: 45_000,
  /**
   * The launch check only takes the full screen if it finds an update this soon after the app
   * opened. A slower find would cover someone already using the app, so it waits for "Update
   * ready" instead.
   */
  launchFindMaxMs: 8_000,
  /** After coming back, wait this long before offering "Update ready" (a notification tap lands first). */
  returnSettleMs: 2_000,
  /** If something was busy at that first look, look again this often… */
  returnLookAgainMs: 2_000,
  /** …until this long after coming back; after that, the next return. */
  returnLookForMs: 10_000,
  /** Saving a post holds "Update ready" for at most this long. */
  holdSaveMaxMs: 2 * 60_000,
});

export const UPDATE_WORDS = Object.freeze({
  downloadTitle: 'Downloading update',
  downloadBody: 'Hang on while Mahi gets the latest version.',
  downloadProgress: (percent: number) => `Downloading update… ${percent}%`,
  applyingTitle: 'Applying update',
  applyingBody: 'Almost done. Mahi will restart in a moment.',
  readyTitle: 'Update ready',
  readyBody: 'A new version of Mahi has downloaded. Restart now to get the latest fixes.',
  restart: 'Restart now',
});
