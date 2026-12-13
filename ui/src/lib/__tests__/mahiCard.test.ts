/**
 * The Mahi card (owner, 2026-12-13: "the profiles share card with the copy link working too as
 * their mahi invite like how bump has"): a QR code of your mate invite link with Mahi's logo in the
 * middle, which tilts with the phone.
 */
import { FINDER, cardTilt, followRest, qrPlan, qrShapes, type QrMatrix } from '../mahiCard';

/** A stand-in for what the QR library hands back: every module dark, or a pattern. */
function matrix(size: number, dark: (row: number, col: number) => boolean = () => true): QrMatrix {
  return { size, get: (row, col) => (dark(row, col) ? 1 : 0) };
}

describe('the QR code on the card', () => {
  it('keeps the three corner squares whole, drawn apart from the dots', () => {
    const plan = qrPlan(matrix(25), 0.2);
    expect(plan.finders).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 25 - FINDER },
      { row: 25 - FINDER, col: 0 },
    ]);
    const inCorner = plan.dots.filter(({ row, col }) =>
      plan.finders.some(
        (f) => row >= f.row && row < f.row + FINDER && col >= f.col && col < f.col + FINDER
      )
    );
    expect(inCorner).toEqual([]);
  });

  it('clears an odd square in the middle for the logo, and draws no dot under it', () => {
    const plan = qrPlan(matrix(25), 0.2);
    expect(plan.logo.span % 2).toBe(1);
    expect(plan.logo.start * 2 + plan.logo.span).toBe(25);
    const { start, span } = plan.logo;
    const under = plan.dots.filter(
      ({ row, col }) => row >= start && row < start + span && col >= start && col < start + span
    );
    expect(under).toEqual([]);
  });

  it('draws a dot for every other dark module, and none for a light one', () => {
    const plan = qrPlan(
      matrix(25, (r, c) => (r + c) % 2 === 0),
      0.2
    );
    expect(plan.dots.length).toBeGreaterThan(0);
    for (const { row, col } of plan.dots) expect((row + col) % 2).toBe(0);
    const all = qrPlan(matrix(25), 0.2);
    const blocked = 3 * FINDER * FINDER + all.logo.span * all.logo.span;
    expect(all.dots.length).toBe(25 * 25 - blocked);
  });

  it('lays the plan out at the size it is drawn', () => {
    const plan = qrPlan(matrix(25), 0.2);
    const shapes = qrShapes(plan, 250, 0.8);
    expect(shapes.cell).toBe(10);
    // The corner squares: a ring a module thick (drawn on its centre line), and a 3-module eye.
    expect(shapes.finders[0]).toEqual({
      ring: { x: 5, y: 5, size: 60, stroke: 10 },
      eye: { x: 20, y: 20, size: 30 },
    });
    expect(shapes.finders[1]!.ring.x).toBe(185);
    // The logo sits a module inside its cleared square.
    expect(shapes.logo).toEqual({
      x: (plan.logo.start + 1) * 10,
      y: (plan.logo.start + 1) * 10,
      size: (plan.logo.span - 2) * 10,
    });
    // One path for every dot: a round dot 80% of a module across.
    expect(shapes.dotsPath.match(/M/g)).toHaveLength(plan.dots.length);
    expect(shapes.dotsPath.startsWith('M')).toBe(true);
    expect(shapes.dotsPath).toContain('a4,4 0 1,0 8,0');
  });
});

describe('the card tilting with the phone', () => {
  const rest = { beta: 0.2, gamma: -0.1 };

  it('lies flat while the phone is held as it was', () => {
    const { x, y } = cardTilt(rest, rest, 10);
    expect(Math.abs(x)).toBe(0);
    expect(Math.abs(y)).toBe(0);
  });

  it('turns the way the phone turns, in degrees', () => {
    const turn = (5 * Math.PI) / 180;
    const tilted = cardTilt({ beta: rest.beta + turn, gamma: rest.gamma + turn }, rest, 10);
    expect(tilted.x).toBeCloseTo(-5);
    expect(tilted.y).toBeCloseTo(5);
  });

  it('never turns further than the most it may', () => {
    expect(cardTilt({ beta: 3, gamma: -3 }, rest, 10)).toEqual({ x: -10, y: -10 });
  });

  it('settles to how the phone is now held, a little each reading', () => {
    const next = followRest(rest, { beta: 1.2, gamma: 0.9 }, 0.1);
    expect(next.beta).toBeCloseTo(0.3);
    expect(next.gamma).toBeCloseTo(0);
  });
});
