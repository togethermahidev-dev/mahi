import {
  signUpSteps,
  stepAfter,
  stepBefore,
  stepKeyboard,
  typedAge,
  isFullAge,
  ageProblem,
  ukNumber,
  ukLocal,
  aboutChanges,
} from '../signUpSteps';
import { UNDER_AGE_MESSAGE } from '../account';

describe('sign-up steps', () => {
  // Owner, 2026-12-13, like Bump's: name, username, age, email, then the emailed code (no
  // password). The display name, phone number and goals are the first setup step ('about').
  it('email sign-up asks one thing per screen and ends with the emailed code', () => {
    expect(signUpSteps(false)).toEqual(['name', 'username', 'age', 'email', 'code']);
  });

  it('has no password, birthday or accountable screen', () => {
    for (const social of [false, true]) {
      const steps: string[] = signUpSteps(social);
      for (const gone of ['password', 'birthday', 'accountable']) {
        expect(steps).not.toContain(gone);
      }
    }
  });

  it('an Apple or Google account skips the email and the code', () => {
    expect(signUpSteps(true)).toEqual(['name', 'username', 'age']);
  });

  it('moves forward and back one screen at a time, and stops at the ends', () => {
    const steps = signUpSteps(false);
    expect(stepAfter(steps, 'name')).toBe('username');
    expect(stepAfter(steps, 'age')).toBe('email');
    expect(stepAfter(steps, 'email')).toBe('code');
    expect(stepAfter(steps, 'code')).toBeNull();
    expect(stepAfter(signUpSteps(true), 'age')).toBeNull();
    expect(stepBefore(steps, 'code')).toBe('email');
    expect(stepBefore(steps, 'name')).toBeNull();
  });

  // Like Bump's: the keyboard stays up and changes with each screen.
  it('changes the keyboard with each screen', () => {
    expect(signUpSteps(false).map(stepKeyboard)).toEqual([
      'letters',
      'letters',
      'number',
      'email',
      'code',
    ]);
  });
});

describe('the age', () => {
  it('keeps digits only, at most 2', () => {
    expect(typedAge('25')).toBe('25');
    expect(typedAge('2a5')).toBe('25');
    expect(typedAge('123')).toBe('12');
    expect(typedAge(' ')).toBe('');
  });

  // The number pad has no return key: two digits move on by themselves.
  it('is whole at two digits', () => {
    expect(isFullAge('1')).toBe(false);
    expect(isFullAge('13')).toBe(true);
  });

  // The server refuses anyone under 13 too (complete-signup gets the age).
  it('asks for an age, and refuses anyone under 13', () => {
    expect(ageProblem('')).toBe('Enter your age.');
    expect(ageProblem('12')).toBe(UNDER_AGE_MESSAGE);
    expect(ageProblem('09')).toBe(UNDER_AGE_MESSAGE);
    expect(ageProblem('13')).toBeNull();
    expect(ageProblem('67')).toBeNull();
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

  it('keeps only the part after +44 in the phone field', () => {
    expect(ukLocal('+44 7400')).toBe('7400');
    expect(ukLocal('07762 112900')).toBe('7762 112900');
    expect(ukLocal('+44 ')).toBe('');
    expect(ukLocal('+44 0')).toBe('');
    expect(ukLocal('7')).toBe('7');
  });
});

// The 'about' setup step (after the account is made): display name and number optional, goals
// required (they feed the sign-up dashboards).
describe('the about step', () => {
  it('saves what was given, and nothing for what was left empty', () => {
    expect(
      aboutChanges({ displayName: ' Sam ', contactNumber: '07700 900123', goals: ['Build muscle'] })
    ).toEqual({
      display_name: 'Sam',
      contact_number: '+447700900123',
      fitness_goals: ['Build muscle'],
    });
    expect(aboutChanges({ displayName: '', contactNumber: '', goals: ['Flexibility'] })).toEqual({
      display_name: null,
      contact_number: null,
      fitness_goals: ['Flexibility'],
    });
  });
});
