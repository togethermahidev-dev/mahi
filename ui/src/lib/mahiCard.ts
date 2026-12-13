/**
 * The Mahi card (owner, 2026-12-13: "the profiles share card with the copy link working too as
 * their mahi invite like how bump has"): your mate invite link as a QR code, with Mahi's logo in
 * the middle, on a Mahi-blue card that tilts with the phone. Drawn by src/components/MahiCard.tsx.
 *
 * Pure (no app or SDK imports) so it runs under the node-only jest harness: the QR library's
 * modules come in as a plain matrix (src/lib/qrMatrix.ts makes it).
 */

/** What the QR library hands back: the modules, a square of dark (truthy) and light. */
export interface QrMatrix {
  size: number;
  get(row: number, col: number): number | boolean;
}

/** Each corner square of a QR code is 7 modules across, with a 3-module eye (the QR standard). */
export const FINDER = 7;
const EYE = 3;

export interface QrPlan {
  /** Modules along each side. */
  count: number;
  /** Dark modules drawn as round dots: never inside a corner square or under the logo. */
  dots: { row: number; col: number }[];
  /** The top-left module of each of the three corner squares, drawn whole. */
  finders: { row: number; col: number }[];
  /** The square cleared in the middle for the logo: its first module and how many across. */
  logo: { start: number; span: number };
}

/**
 * Which modules to draw. `logoShare`: how much of the width the logo's square takes. The code is
 * made with the strongest error correction (30% may be covered), so a small square still reads.
 */
export function qrPlan(matrix: QrMatrix, logoShare: number): QrPlan {
  const count = matrix.size;
  const finders = [
    { row: 0, col: 0 },
    { row: 0, col: count - FINDER },
    { row: count - FINDER, col: 0 },
  ];
  // QR codes are an odd number of modules across: an odd square keeps the logo on the middle one.
  const rounded = Math.max(1, Math.round(count * logoShare));
  const span = rounded % 2 === count % 2 ? rounded : rounded + 1;
  const start = (count - span) / 2;
  const inFinder = (row: number, col: number) =>
    finders.some(
      (f) => row >= f.row && row < f.row + FINDER && col >= f.col && col < f.col + FINDER
    );
  const inLogo = (row: number, col: number) =>
    row >= start && row < start + span && col >= start && col < start + span;
  const dots: { row: number; col: number }[] = [];
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (matrix.get(row, col) && !inFinder(row, col) && !inLogo(row, col)) dots.push({ row, col });
    }
  }
  return { count, dots, finders, logo: { start, span } };
}

export interface QrShapes {
  /** One module's width, in points. */
  cell: number;
  /** Every dot as one SVG path (one element draws fast, however many dots). */
  dotsPath: string;
  /** Each corner square: a ring a module thick (drawn on its centre line) and the eye inside. */
  finders: {
    ring: { x: number; y: number; size: number; stroke: number };
    eye: { x: number; y: number; size: number };
  }[];
  /** Where the logo goes: a module inside its cleared square, so no dot touches it. */
  logo: { x: number; y: number; size: number };
}

/** A number short enough for an SVG path. */
function short(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The plan laid out at `size` points. `dotShare`: a dot's width as a share of a module. */
export function qrShapes(plan: QrPlan, size: number, dotShare: number): QrShapes {
  const cell = size / plan.count;
  const r = short((cell * dotShare) / 2);
  const dotsPath = plan.dots
    .map(({ row, col }) => {
      const cx = short((col + 0.5) * cell);
      const cy = short((row + 0.5) * cell);
      return `M${short(cx - r)},${cy}a${r},${r} 0 1,0 ${short(r * 2)},0a${r},${r} 0 1,0 ${short(-r * 2)},0`;
    })
    .join('');
  // The ring is drawn on its centre line, so it spans one module less; the eye is 3 modules.
  const ringSpan = (FINDER - 1) * cell;
  const eyeSpan = EYE * cell;
  const finders = plan.finders.map(({ row, col }) => ({
    ring: { x: col * cell + cell / 2, y: row * cell + cell / 2, size: ringSpan, stroke: cell },
    eye: { x: (col + 2) * cell, y: (row + 2) * cell, size: eyeSpan },
  }));
  const at = (plan.logo.start + 1) * cell;
  const logoSpan = (plan.logo.span - 2) * cell;
  return { cell, dotsPath, finders, logo: { x: at, y: at, size: logoSpan } };
}

/** How the phone is held (radians), from its motion sensor: front-back and side to side. */
export interface Attitude {
  beta: number;
  gamma: number;
}

const DEGREES = 180 / Math.PI;

/**
 * The card's turn in degrees for how the phone is held now against how it was held (`rest`):
 * tipping the phone's top away turns the card's top away (x), tipping it sideways turns it
 * sideways (y). Never more than `maxDeg` either way.
 */
export function cardTilt(now: Attitude, rest: Attitude, maxDeg: number): { x: number; y: number } {
  const clamp = (v: number) => Math.max(-maxDeg, Math.min(maxDeg, v));
  return {
    x: clamp(-(now.beta - rest.beta) * DEGREES),
    y: clamp((now.gamma - rest.gamma) * DEGREES),
  };
}

/** The resting hold moves a share of the way to the hold now, so a phone held still settles flat. */
export function followRest(rest: Attitude, now: Attitude, share: number): Attitude {
  return {
    beta: rest.beta + (now.beta - rest.beta) * share,
    gamma: rest.gamma + (now.gamma - rest.gamma) * share,
  };
}
