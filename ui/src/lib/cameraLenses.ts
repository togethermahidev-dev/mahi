// ─── Lens selection (0.5× ultra-wide) ─────────────────────────────────────────
// expo-camera exposes `selectedLens` (string, iOS only) for picking a physical lens, and `zoom`
// (0..1) on both platforms. There is NO true sub-1× zoom: zoom only narrows the field of view, so
// 0.5× (ultra-wide) is achievable ONLY by selecting the ultra-wide lens. On Android the lens list
// comes back empty, so the finder returns null and the caller hides the control.
//
// The camera reports its lenses two ways: camera 57 (builds up to 14) as device-type names
// ('builtInUltraWideCamera'), camera 58 as records whose `deviceType`
// ('AVCaptureDeviceTypeBuiltInUltraWideCamera') is what `selectedLens` takes. `lensIds` reads both.

/** One lens as the camera reports it: a name (camera 57) or a record (camera 58). */
export type ReportedLens = string | { deviceType?: unknown; localizedName?: unknown };

/** The ids `selectedLens` takes, from the camera's lens list in either form. */
export function lensIds(lenses: readonly ReportedLens[] | null | undefined): string[] {
  const ids: string[] = [];
  for (const lens of lenses ?? []) {
    if (typeof lens === 'string') ids.push(lens);
    else if (lens && typeof lens === 'object' && typeof lens.deviceType === 'string') {
      ids.push(lens.deviceType);
    }
  }
  return ids;
}

/** The ultra-wide lens's id, or null when the phone has none (and always on Android). */
export function findUltraWideLens(lenses: readonly string[]): string | null {
  // Case-insensitive substring, so both the bare type and the AVCaptureDeviceType-prefixed one match.
  return lenses.find((l) => l.toLowerCase().includes('ultrawide')) ?? null;
}
