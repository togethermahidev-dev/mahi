/**
 * The Mahi card's QR code: a real code of the invite link, with the strongest error correction so
 * the logo in the middle never stops it reading.
 */
import { qrMatrix } from '../qrMatrix';
import { FINDER, qrPlan } from '../mahiCard';

describe('the invite link as a QR code', () => {
  const url = 'https://togethermahi.com/i/joe/K7M2QX';

  it('is a QR code: an odd number of modules across, a corner square at the top left', () => {
    const m = qrMatrix(url);
    expect(m.size % 2).toBe(1);
    // The strongest error correction needs a bigger code than the lowest would (29 across).
    expect(m.size).toBeGreaterThanOrEqual(37);
    // The corner square's outer ring is dark, the ring inside it light, its eye dark.
    expect(Boolean(m.get(0, 0))).toBe(true);
    expect(Boolean(m.get(0, FINDER - 1))).toBe(true);
    expect(Boolean(m.get(1, 1))).toBe(false);
    expect(Boolean(m.get(3, 3))).toBe(true);
  });

  it('a longer username makes a code at least as big; the same link always the same code', () => {
    const short = qrMatrix(url);
    const long = qrMatrix('https://togethermahi.com/i/a_much_longer_username_here/K7M2QX');
    expect(long.size).toBeGreaterThanOrEqual(short.size);
    const again = qrMatrix(url);
    for (let i = 0; i < short.size; i++) expect(again.get(i, i)).toBe(short.get(i, i));
  });

  it('leaves the logo far less than the 30% the code can lose', () => {
    const m = qrMatrix(url);
    const { logo } = qrPlan(m, 0.24);
    expect((logo.span * logo.span) / (m.size * m.size)).toBeLessThan(0.1);
  });
});
