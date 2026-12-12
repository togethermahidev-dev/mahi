/**
 * Forced-update decision. Pure so it is unit-tested; App.tsx supplies this
 * build's version and build number and the server's gate from `get_app_gate`.
 *
 * Fails open: no gate, a switched-off gate or an unreadable build number never blocks.
 */
import { isBelowVersion } from './appVersion';

export type AppGate = {
  enabled: boolean;
  min_version: string;
  min_build: number | null;
  store_url: string | null;
  message: string | null;
  /**
   * The lowest over-the-air update number (`OTA_NUMBER`) phones on `min_update_version` must run;
   * below it an available update is required (lib/otaUpdate.ts `serverRequires`). Older servers
   * leave both out: read as null, nothing required.
   */
  min_update?: number | null;
  min_update_version?: string | null;
};

export function gateVerdict(
  app: { version: string; build: number | null },
  gate: AppGate | null
): 'blocked' | 'passed' {
  if (!gate || !gate.enabled) return 'passed';
  if (isBelowVersion(app.version, gate.min_version)) return 'blocked';
  const sameVersion = !isBelowVersion(gate.min_version, app.version);
  if (sameVersion && gate.min_build !== null && app.build !== null && app.build < gate.min_build)
    return 'blocked';
  return 'passed';
}
