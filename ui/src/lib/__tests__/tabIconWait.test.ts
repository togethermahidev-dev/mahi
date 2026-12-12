import { nextTabIcons } from '../tabIconWait';

const drawn = { camera: 1, messages: 3, profile: 4 };
const titlesOnly = { camera: null, messages: null, profile: null };

describe('nextTabIcons — the Android tab bar never waits forever for its icons', () => {
  it('takes the drawn icons when they arrive first', () => {
    expect(nextTabIcons<object>(null, { kind: 'ready', icons: drawn })).toBe(drawn);
  });

  it('shows titles only when the wait runs out first', () => {
    expect(nextTabIcons<object>(null, { kind: 'timeout', titlesOnly })).toBe(titlesOnly);
  });

  // The bar never shows titles and then swaps icons in.
  it('keeps titles only when the icons land after the wait ran out', () => {
    expect(nextTabIcons<object>(titlesOnly, { kind: 'ready', icons: drawn })).toBe(titlesOnly);
  });

  it('ignores the timer once the icons are in', () => {
    expect(nextTabIcons<object>(drawn, { kind: 'timeout', titlesOnly })).toBe(drawn);
  });
});
