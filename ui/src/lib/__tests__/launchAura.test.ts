/**
 * The launch glow after sign-in (owner, 2026-12-13: "our gradient into a motion aura northern
 * lights spin glow behind the mahi text"). It opens as the splash picture itself, soft glows in
 * the gradient's own blues swirl behind MAHI, bloom, and the screen lifts away onto the camera.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { auraFrame, auraTimeline, glowGrowth, glowPose, splashCover } from '@/lib/launchAura';
import { COLORS, LAUNCH_AURA } from '@/constants/tokens';

const timeline = auraTimeline();
const frame = (t: number) => auraFrame(t, timeline.glowIn, timeline.bloom);

describe('auraTimeline — the beats', () => {
  it('lasts about as long as the old shutter, a little longer, never over 2.2 seconds', () => {
    expect(timeline.totalMs).toBeGreaterThanOrEqual(1600);
    expect(timeline.totalMs).toBeLessThanOrEqual(2200);
  });

  it('runs one clock evenly: its legs add up to the whole and each beat sits at its share', () => {
    const [toReveal, toGlowIn, toBloom, toEnd] = timeline.legs;
    expect(toReveal + toGlowIn + toBloom + toEnd).toBe(timeline.totalMs);
    expect(timeline.reveal).toBeCloseTo(toReveal / timeline.totalMs, 9);
    expect(timeline.glowIn).toBeCloseTo((toReveal + toGlowIn) / timeline.totalMs, 9);
    expect(timeline.bloom).toBeCloseTo((toReveal + toGlowIn + toBloom) / timeline.totalMs, 9);
    for (const leg of timeline.legs) expect(leg).toBeGreaterThan(0);
  });

  it('mounts the camera early, under a screen that still covers it whole', () => {
    expect(timeline.reveal).toBeGreaterThan(0);
    expect(timeline.reveal).toBeLessThan(timeline.glowIn);
    expect(frame(timeline.reveal).lift).toBe(0);
  });

  it('blooms once the glows are in, then lifts away until the end', () => {
    expect(timeline.glowIn).toBeLessThan(timeline.bloom);
    expect(timeline.bloom).toBeLessThan(1);
    expect(frame(timeline.bloom).lift).toBe(0);
  });

  it('with Reduce Motion, is a plain short fade', () => {
    expect(LAUNCH_AURA.reducedMs).toBeGreaterThan(0);
    expect(LAUNCH_AURA.reducedMs).toBeLessThanOrEqual(300);
  });
});

describe('auraFrame — how far each part has gone', () => {
  it('opens as the splash itself: no glow, no bloom, nothing lifted', () => {
    expect(frame(0)).toEqual({ aura: 0, rise: 0, lift: 0 });
  });

  it('has the glows fully in by their beat, and keeps them in', () => {
    expect(frame(timeline.glowIn).aura).toBe(1);
    expect(frame(1).aura).toBe(1);
  });

  it('peaks at the bloom and is gone at the end', () => {
    expect(frame(timeline.glowIn).rise).toBe(0);
    expect(frame(timeline.bloom).rise).toBe(1);
    expect(frame(1).lift).toBe(1);
  });

  it('never jumps: every part moves smoothly from one frame to the next', () => {
    let last = frame(0);
    for (let i = 1; i <= 1000; i++) {
      const next = frame(i / 1000);
      expect(Math.abs(next.aura - last.aura)).toBeLessThan(0.01);
      expect(Math.abs(next.rise - last.rise)).toBeLessThan(0.01);
      expect(Math.abs(next.lift - last.lift)).toBeLessThan(0.01);
      last = next;
    }
  });
});

describe('glowGrowth — the glows swell at the bloom and as the screen lifts away', () => {
  it('starts at their own size, grows by the bloom, and most as it lifts away', () => {
    const { bloomScale, liftScale } = LAUNCH_AURA;
    expect(glowGrowth(0, 0, bloomScale, liftScale)).toBe(1);
    expect(glowGrowth(1, 0, bloomScale, liftScale)).toBeCloseTo(bloomScale, 9);
    expect(glowGrowth(1, 1, bloomScale, liftScale)).toBeCloseTo(liftScale, 9);
    expect(liftScale).toBeGreaterThan(bloomScale);
    expect(bloomScale).toBeGreaterThan(1);
  });
});

describe('glowPose — one glow drifting round the letters', () => {
  const pose = (t: number) => glowPose(t, 80, 0.25, -0.3, 0.1, 1.5, 0.08, 0.15);

  it('starts at its own place on its orbit', () => {
    const angle = 0.1 * Math.PI * 2;
    expect(pose(0).x).toBeCloseTo(80 * Math.cos(angle), 9);
    expect(pose(0).y).toBeCloseTo(80 * Math.sin(angle), 9);
    expect(pose(0).turn).toBeCloseTo(angle, 9);
  });

  it('is carried round by its own turns over the intro, and spins by its own', () => {
    const angle = (0.1 + 0.25) * Math.PI * 2;
    expect(pose(1).x).toBeCloseTo(80 * Math.cos(angle), 9);
    expect(pose(1).y).toBeCloseTo(80 * Math.sin(angle), 9);
    expect(pose(1).turn - pose(0).turn).toBeCloseTo(-0.3 * Math.PI * 2, 9);
  });

  it('breathes its size and light, never past the set amounts', () => {
    for (let i = 0; i <= 200; i++) {
      const { breath, light } = pose(i / 200);
      expect(Math.abs(breath - 1)).toBeLessThanOrEqual(0.08 + 1e-9);
      expect(Math.abs(light - 1)).toBeLessThanOrEqual(0.15 + 1e-9);
    }
  });
});

describe('the glows', () => {
  const { glows, core, falloff, flicker } = LAUNCH_AURA;

  it("take only the splash gradient's own blues and a little white", () => {
    const tones: string[] = [COLORS.splashBlue, COLORS.splashSky, COLORS.splashAqua, COLORS.white];
    for (const glow of glows) expect(tones).toContain(glow.color);
    expect(core.color).toBe(COLORS.white);
    expect(glows.length).toBeGreaterThanOrEqual(4);
  });

  it('each move at their own speed, some the other way: never one spinner', () => {
    expect(new Set(glows.map((g) => g.spinTurns)).size).toBe(glows.length);
    expect(new Set(glows.map((g) => g.orbitTurns)).size).toBe(glows.length);
    expect(glows.some((g) => g.spinTurns < 0) && glows.some((g) => g.spinTurns > 0)).toBe(true);
    expect(glows.some((g) => g.orbitTurns < 0) && glows.some((g) => g.orbitTurns > 0)).toBe(true);
  });

  it('turn slowly: under half a turn over the whole intro', () => {
    for (const glow of glows) {
      expect(Math.abs(glow.spinTurns)).toBeLessThan(0.5);
      expect(Math.abs(glow.orbitTurns)).toBeLessThan(0.5);
    }
  });

  it('are large and soft: wider than the letters, light fading from the middle to nothing', () => {
    const letters = LAUNCH_AURA.wordmark.width / LAUNCH_AURA.picture.width;
    for (const glow of glows) expect(glow.size).toBeGreaterThan(letters);
    expect(falloff[0]).toEqual({ offset: 0, alpha: 1 });
    expect(falloff[falloff.length - 1]).toEqual({ offset: 1, alpha: 0 });
    for (let i = 1; i < falloff.length; i++) {
      expect(falloff[i].offset).toBeGreaterThan(falloff[i - 1].offset);
      expect(falloff[i].alpha).toBeLessThan(falloff[i - 1].alpha);
    }
  });

  it('never shine past fully opaque, even at their brightest breath', () => {
    for (const glow of glows) expect(glow.alpha * (1 + flicker)).toBeLessThanOrEqual(1);
    expect(core.alpha).toBeLessThanOrEqual(1);
  });
});

describe('splashCover — the splash picture filling the screen, and where its letters land', () => {
  it('fills an iPhone 15 Pro as the splash does, with the letters in the middle', () => {
    const cover = splashCover({ width: 393, height: 852 });
    expect(cover.scale).toBeCloseTo(852 / 2796, 9);
    expect(cover.wordmark.width).toBeCloseTo(LAUNCH_AURA.wordmark.width * cover.scale, 9);
    expect(cover.wordmark.height).toBeCloseTo(LAUNCH_AURA.wordmark.height * cover.scale, 9);
    expect(Math.abs(cover.centre.x - 393 / 2)).toBeLessThan(1);
    expect(Math.abs(cover.centre.y - 852 / 2)).toBeLessThan(1);
  });

  it('on a shorter screen fills the width and crops the top and bottom', () => {
    const cover = splashCover({ width: 375, height: 667 });
    const scale = 375 / 1290;
    expect(cover.scale).toBeCloseTo(scale, 9);
    expect(cover.wordmark.left).toBeCloseTo(LAUNCH_AURA.wordmark.x * scale, 9);
    expect(cover.wordmark.top).toBeCloseTo(
      (667 - 2796 * scale) / 2 + LAUNCH_AURA.wordmark.y * scale,
      9
    );
  });

  it('on a taller screen fills the height and crops the sides', () => {
    const cover = splashCover({ width: 412, height: 915 });
    const scale = 915 / 2796;
    expect(cover.scale).toBeCloseTo(scale, 9);
    expect(cover.wordmark.left).toBeCloseTo(
      (412 - 1290 * scale) / 2 + LAUNCH_AURA.wordmark.x * scale,
      9
    );
    expect(cover.wordmark.top).toBeCloseTo(LAUNCH_AURA.wordmark.y * scale, 9);
  });

  // A PNG's width and height sit at bytes 16 and 20 of its header.
  const pngSize = (name: string) => {
    const file = readFileSync(join(__dirname, '..', '..', '..', 'assets', name));
    return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
  };

  it("knows the splash picture's real size, and the letters' cut-out is the box it names", () => {
    const { picture, wordmark } = LAUNCH_AURA;
    expect(pngSize('splash.png')).toEqual(picture);
    expect(pngSize('splash-wordmark.png')).toEqual({
      width: wordmark.width,
      height: wordmark.height,
    });
    expect(wordmark.x + wordmark.width).toBeLessThanOrEqual(picture.width);
    expect(wordmark.y + wordmark.height).toBeLessThanOrEqual(picture.height);
  });
});

describe('on the UI thread', () => {
  // The screen reads these every frame inside its animated styles.
  it('every function read each frame is marked to run there', () => {
    for (const fn of [auraFrame, glowGrowth, glowPose]) {
      expect(fn.toString()).toContain("'worklet'");
    }
  });
});
