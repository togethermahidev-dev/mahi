/**
 * The launch glow after sign-in (owner, 2026-12-13): it opens as the splash picture, soft glows in
 * the gradient's own blues swirl behind MAHI, bloom, and the screen lifts away onto the camera.
 * Its beats, the glows' paths and where the picture's letters land; pure so it can be unit-tested.
 * The screen is src/screens/InAppAnimationScreen.tsx; the values are LAUNCH_AURA in tokens.ts.
 *
 * The functions read every frame are worklets that take numbers only (a plain function, or an
 * object captured from the JS side, has crashed the app on launch before).
 */
import { LAUNCH_AURA } from '@/constants/tokens';

const TURN = Math.PI * 2;

export interface AuraTimeline {
  /** Where each beat falls on the one clock, which runs evenly from 0 to 1 over totalMs. */
  reveal: number;
  glowIn: number;
  bloom: number;
  /** The clock's legs (ms): to the reveal, to the glows being in, to the bloom, to the end. */
  legs: [number, number, number, number];
  totalMs: number;
}

/** The beats as shares of the clock, and the legs the clock runs between them. */
export function auraTimeline(
  beats: { revealMs: number; glowInMs: number; bloomMs: number; totalMs: number } = LAUNCH_AURA
): AuraTimeline {
  const { revealMs, glowInMs, bloomMs, totalMs } = beats;
  return {
    reveal: revealMs / totalMs,
    glowIn: glowInMs / totalMs,
    bloom: bloomMs / totalMs,
    legs: [revealMs, glowInMs - revealMs, bloomMs - glowInMs, totalMs - bloomMs],
    totalMs,
  };
}

/** How far t is from start to end, held between 0 and 1, eased in and out. */
function ease(t: number, start: number, end: number): number {
  'worklet';
  const p = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return (1 - Math.cos(p * Math.PI)) / 2;
}

/**
 * How far each part has gone at clock t: the glows coming in (aura), the bloom (rise) and the
 * screen lifting away onto the camera (lift). Each runs 0 to 1, eased so nothing jumps.
 */
export function auraFrame(
  t: number,
  glowIn: number,
  bloom: number
): { aura: number; rise: number; lift: number } {
  'worklet';
  return { aura: ease(t, 0, glowIn), rise: ease(t, glowIn, bloom), lift: ease(t, bloom, 1) };
}

/** How much bigger the glows are: they swell to bloomScale at the bloom, liftScale as it lifts. */
export function glowGrowth(
  rise: number,
  lift: number,
  bloomScale: number,
  liftScale: number
): number {
  'worklet';
  return 1 + (bloomScale - 1) * rise + (liftScale - bloomScale) * lift;
}

/**
 * One glow at clock t: where it is on its orbit round the letters (x, y from their middle), how
 * far it has turned on itself (radians), and its breathing size and light (around 1).
 */
export function glowPose(
  t: number,
  orbit: number,
  orbitTurns: number,
  spinTurns: number,
  phase: number,
  breaths: number,
  breathe: number,
  flicker: number
): { x: number; y: number; turn: number; breath: number; light: number } {
  'worklet';
  const angle = (phase + orbitTurns * t) * TURN;
  const wave = (phase + breaths * t) * TURN;
  return {
    x: orbit * Math.cos(angle),
    y: orbit * Math.sin(angle),
    turn: (phase + spinTurns * t) * TURN,
    breath: 1 + breathe * Math.sin(wave),
    light: 1 + flicker * Math.cos(wave),
  };
}

/**
 * The splash picture filling a screen the way the phone's splash shows it (cover: as small as it
 * can be while filling the screen, centred, the overflow cropped), and where its MAHI letters
 * land on that screen, so the letters can be laid exactly over the picture's own.
 */
export function splashCover(
  page: { width: number; height: number },
  picture: { width: number; height: number } = LAUNCH_AURA.picture,
  box: { x: number; y: number; width: number; height: number } = LAUNCH_AURA.wordmark
): {
  scale: number;
  wordmark: { left: number; top: number; width: number; height: number };
  centre: { x: number; y: number };
} {
  const scale = Math.max(page.width / picture.width, page.height / picture.height);
  const left = (page.width - picture.width * scale) / 2 + box.x * scale;
  const top = (page.height - picture.height * scale) / 2 + box.y * scale;
  const width = box.width * scale;
  const height = box.height * scale;
  return {
    scale,
    wordmark: { left, top, width, height },
    centre: { x: left + width / 2, y: top + height / 2 },
  };
}
