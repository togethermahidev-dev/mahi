import {
  signUpSteps,
  stepAfter,
  stepBefore,
  optionalStep,
  typedDob,
  dobDigits,
  dobFromDigits,
  dobShown,
  ukNumber,
  ukLocal,
  isFullDob,
} from '../signUpSteps';

describe('sign-up steps', () => {
  // Owner, 2026-12-13: one question per full screen, the field ready to type in; the last screen
  // explains that doing your Mahi holds you accountable (no rest days asked), then creates the account.
  it('email sign-up asks one thing per screen, in order', () => {
    expect(signUpSteps(false)).toEqual([
      'email',
      'password',
      'code',
      'name',
      'birthday',
      'number',
      'username',
      'displayName',
      'goals',
      'accountable',
    ]);
  });

  it('an Apple or Google account skips email, password and code', () => {
    expect(signUpSteps(true)).toEqual([
      'name',
      'birthday',
      'number',
      'username',
      'displayName',
      'goals',
      'accountable',
    ]);
  });

  it('moves forward and back one screen at a time, and stops at the ends', () => {
    const steps = signUpSteps(false);
    expect(stepAfter(steps, 'email')).toBe('password');
    expect(stepAfter(steps, 'displayName')).toBe('goals');
    expect(stepAfter(steps, 'goals')).toBe('accountable');
    expect(stepAfter(steps, 'accountable')).toBeNull();
    expect(stepBefore(steps, 'password')).toBe('email');
    expect(stepBefore(steps, 'email')).toBeNull();
    expect(stepBefore(signUpSteps(true), 'name')).toBeNull();
  });

  it('only the number and the display name can be skipped', () => {
    const skippable = signUpSteps(false).filter(optionalStep);
    expect(skippable).toEqual(['number', 'displayName']);
  });
});

describe('the typed date of birth', () => {
  it('keeps digits only, at most 8', () => {
    expect(typedDob('12/05/1990')).toBe('12051990');
    expect(typedDob('1205199012')).toBe('12051990');
    expect(typedDob('ab1c')).toBe('1');
  });

  // A separator appears only once the digit after it is typed, so a backspace always removes a
  // digit (a trailing " / " would swallow it).
  it('shows DD / MM / YYYY as it is typed', () => {
    expect(dobShown('')).toBe('');
    expect(dobShown('1')).toBe('1');
    expect(dobShown('12')).toBe('12');
    expect(dobShown('120')).toBe('12 / 0');
    expect(dobShown('1205')).toBe('12 / 05');
    expect(dobShown('12051')).toBe('12 / 05 / 1');
    expect(dobShown('12051990')).toBe('12 / 05 / 1990');
  });

  it('a backspace on the shown text removes the last digit', () => {
    const shown = dobShown('120');
    expect(typedDob(shown.slice(0, -1))).toBe('12');
  });

  it('splits the digits into day, month and year, and back again', () => {
    expect(dobDigits({ dd: '12', mm: '05', yyyy: '1990' })).toBe('12051990');
    expect(dobDigits({ dd: '', mm: '', yyyy: '' })).toBe('');
    expect(dobFromDigits('12051990')).toEqual({ dd: '12', mm: '05', yyyy: '1990' });
    expect(dobFromDigits('1205')).toEqual({ dd: '12', mm: '05', yyyy: '' });
  });
});

// Like Bump's: "+44" sits apart and only the rest is typed (Mahi is UK only, decision #275).
describe('the phone number', () => {
  it('saves what is typed or autofilled as one +44 number', () => {
    expect(ukNumber('7400 123456')).toBe('+447400123456');
    expect(ukNumber('07762 112900')).toBe('+447762112900');
    expect(ukNumber('+44 7762 112900')).toBe('+447762112900');
    expect(ukNumber('0044 7762 112900')).toBe('+447762112900');
  });

  it('saves nothing when nothing is typed', () => {
    expect(ukNumber('')).toBeNull();
    expect(ukNumber('  ')).toBeNull();
  });
});

describe('screens that move on by themselves', () => {
  // Like Bump's age screen: the number pad has no return key, so a full date moves on.
  it('knows when the whole date of birth is typed', () => {
    expect(isFullDob('1205199')).toBe(false);
    expect(isFullDob('12051990')).toBe(true);
  });

  it('keeps only the part after +44 in the phone field', () => {
    expect(ukLocal('+44 7400')).toBe('7400');
    expect(ukLocal('07762 112900')).toBe('7762 112900');
    expect(ukLocal('+44 ')).toBe('');
    expect(ukLocal('+44 0')).toBe('');
    expect(ukLocal('7')).toBe('7');
  });
});
