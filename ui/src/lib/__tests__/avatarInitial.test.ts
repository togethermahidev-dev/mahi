import { avatarInitial } from '../avatarInitial';

describe('the letter a profile picture shows when there is no photo', () => {
  it('is the first letter of the name, as a capital', () => {
    expect(avatarInitial('sam')).toBe('S');
    expect(avatarInitial('Ali Khan')).toBe('A');
    expect(avatarInitial('élodie')).toBe('É');
  });

  it('skips spaces in front of the name', () => {
    expect(avatarInitial('  kim')).toBe('K');
  });

  it('keeps a character with no capital as it is', () => {
    expect(avatarInitial('7even')).toBe('7');
    expect(avatarInitial('—')).toBe('—');
  });

  it('keeps an emoji whole, never half of one', () => {
    expect(avatarInitial('😀 joe')).toBe('😀');
  });

  it('is a question mark when there is no name to take it from', () => {
    expect(avatarInitial('')).toBe('?');
    expect(avatarInitial('   ')).toBe('?');
    expect(avatarInitial(null)).toBe('?');
    expect(avatarInitial(undefined)).toBe('?');
  });
});
