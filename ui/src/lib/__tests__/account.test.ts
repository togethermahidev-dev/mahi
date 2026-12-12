import {
  authErrorText,
  functionFailure,
  PASSWORD_CHANGED_SIGNED_IN_ELSEWHERE,
  PASSWORD_NOT_CHANGED_SIGNED_OUT,
  isPersonAuthAnswer,
  PASSWORD_CHANGED_NOTICE,
  resetFormError,
  WEAK_PASSWORD_MESSAGE,
  usernameProblem,
  displayNameProblem,
  USERNAME_RULE,
  dateOfBirthProblem,
  dateOfBirthIso,
  UNDER_AGE_MESSAGE,
} from '../account';

describe('resetFormError (new password step)', () => {
  it('asks for the whole code first', () => {
    expect(resetFormError({ code: '', password: 'Abcdef1!' })).toBe('Enter the 6-digit code.');
    expect(resetFormError({ code: '12345', password: 'Abcdef1!' })).toBe('Enter the 6-digit code.');
  });

  it('uses the sign-up strength rule for the new password', () => {
    expect(resetFormError({ code: '123456', password: '' })).toBe(WEAK_PASSWORD_MESSAGE);
    expect(resetFormError({ code: '123456', password: 'Abcdefgh' })).toBe(WEAK_PASSWORD_MESSAGE);
    expect(resetFormError({ code: '123456', password: 'Abcdefg1' })).toBeNull();
  });

  it('says the same thing the server says about a weak password', () => {
    expect(WEAK_PASSWORD_MESSAGE).toBe(
      'Use 8 or more characters with two of: a capital letter, a number, a symbol.'
    );
  });
});

describe('authErrorText (log in, reset and sign up never show raw server text)', () => {
  it('says plainly when the email and password do not match, with reset only when it exists', () => {
    expect(authErrorText('Invalid login credentials', 'login', { canReset: true })).toBe(
      'That email and password don’t match. Check them, or reset your password.'
    );
    expect(authErrorText('Invalid login credentials', 'login')).toBe(
      'That email and password don’t match. Check them and try again.'
    );
  });

  it('blames the connection, not the person, when the network fails', () => {
    for (const raw of [
      'Network request failed',
      'TypeError: Failed to fetch',
      'No connection. Check your internet and try again.',
    ]) {
      expect(authErrorText(raw, 'login')).toBe(
        'Couldn’t reach Mahi. Check your connection and try again.'
      );
    }
  });

  it('turns a bad or old code into one next step', () => {
    for (const raw of [
      'Invalid or expired code',
      'Your code has expired. Go back and ask for a new one.',
    ]) {
      expect(authErrorText(raw, 'check-code')).toBe(
        'That code didn’t work or has run out. Check the latest email, or send a new one.'
      );
    }
  });

  it('keeps the known, already-plain answers in the app’s words', () => {
    expect(authErrorText('Please wait a minute before asking for another code.', 'send-code')).toBe(
      'Wait a minute before asking for another code.'
    );
    expect(authErrorText('Too many codes requested. Please try again later.', 'send-code')).toBe(
      'Too many tries. Wait a while, then try again.'
    );
    expect(authErrorText('This email already has an account. Log in instead.', 'create')).toBe(
      'That email already has an account. Log in instead.'
    );
    expect(authErrorText('Valid email required', 'send-code')).toBe('Enter a valid email.');
    expect(
      authErrorText(
        'Use 8 or more characters with two of: a capital letter, a number, a symbol.',
        'reset'
      )
    ).toBe(WEAK_PASSWORD_MESSAGE);
  });

  it('never passes unknown server text through', () => {
    const raw = 'Profile save failed: duplicate key value violates unique constraint';
    expect(authErrorText(raw, 'create')).toBe('Couldn’t create your account. Try again.');
    expect(authErrorText(undefined, 'login')).toBe('Couldn’t log you in. Try again.');
    expect(authErrorText('Method not allowed', 'send-code')).toBe(
      'Couldn’t send the code. Try again.'
    );
    expect(authErrorText('', 'check-code')).toBe('Couldn’t check the code. Try again.');
    expect(authErrorText('boom', 'reset')).toBe('Couldn’t change your password. Try again.');
  });
});

describe('isPersonAuthAnswer (what the person typed or did, not a bug to report)', () => {
  it('is true for answers about what the person entered or how often they asked', () => {
    for (const raw of [
      'Invalid login credentials',
      'Invalid or expired code',
      'Your code has expired. Go back and ask for a new one.',
      'Please wait a minute before asking for another code.',
      'Too many codes requested. Please try again later.',
      'This email already has an account. Log in instead.',
      'Valid email required',
      'Use 8 or more characters with two of: a capital letter, a number, a symbol.',
      'Enter the 6-digit code.',
    ]) {
      expect(isPersonAuthAnswer(raw)).toBe(true);
    }
  });

  it('is false for a lost connection and for anything unknown, so those get reported', () => {
    for (const raw of [
      'Network request failed',
      'Profile save failed: duplicate key value violates unique constraint',
      'Method not allowed',
      '',
      undefined,
    ]) {
      expect(isPersonAuthAnswer(raw)).toBe(false);
    }
  });
});

describe('PASSWORD_CHANGED_NOTICE', () => {
  it('reads as good news with the next step', () => {
    expect(PASSWORD_CHANGED_NOTICE).toBe(
      'Your password is changed. Log in with your new password.'
    );
  });
});

describe('usernameProblem', () => {
  it('is null for 3 to 30 letters, numbers, dots or underscores (any case, spaces round it)', () => {
    expect(usernameProblem('joe')).toBeNull();
    expect(usernameProblem('  Joe.Smith_1 ')).toBeNull();
    expect(usernameProblem('a'.repeat(30))).toBeNull();
  });

  it('says the rule for anything else, the same rule the server keeps', () => {
    for (const bad of ['jo', 'joe smith', 'joe-smith', 'jo​e', 'a'.repeat(31), 'joé']) {
      expect(usernameProblem(bad)).toBe(USERNAME_RULE);
    }
  });

  it('is null for an empty field: "required" is said on its own', () => {
    expect(usernameProblem('')).toBeNull();
  });
});

describe('displayNameProblem', () => {
  it('a name that says Mahi on its own is kept for Mahi itself', () => {
    expect(displayNameProblem('Mahi Team')).toBe('That name is kept for Mahi itself.');
    expect(displayNameProblem('mahi')).toBe('That name is kept for Mahi itself.');
  });

  it('a name that only starts with the letters is fine', () => {
    expect(displayNameProblem('Mahinder')).toBeNull();
    expect(displayNameProblem('')).toBeNull();
  });
});

describe('a reset that changed the password but could not sign out every phone', () => {
  it('says the password is changed, never "couldn’t change your password"', () => {
    const text = authErrorText(
      'Couldn’t change your password. Ask for a new code and try again.',
      'reset',
      {
        passwordChanged: true,
      }
    );
    expect(text).toBe(PASSWORD_CHANGED_SIGNED_IN_ELSEWHERE);
    expect(text).toMatch(/password is changed/);
    expect(text).not.toMatch(/couldn’t change/i);
  });

  it('a reset that failed before changing anything keeps the plain fallback', () => {
    expect(authErrorText('Couldn’t change your password.', 'reset')).toBe(
      authErrorText(undefined, 'reset')
    );
  });

  it('reads the flag from the server function’s answer, and only a real true counts', () => {
    expect(functionFailure({ error: 'x', passwordChanged: true })).toEqual({
      message: 'x',
      passwordChanged: true,
      signedOut: false,
    });
    expect(functionFailure({ error: 'x', passwordChanged: 'true' }).passwordChanged).toBe(false);
    expect(functionFailure({})).toEqual({
      message: 'Something went wrong. Please try again.',
      passwordChanged: false,
      signedOut: false,
    });
  });
});

describe('a reset that logged every phone out but could not change the password', () => {
  it('says the password was not changed, every phone was logged out, and to try again', () => {
    const text = authErrorText('Your password was not changed…', 'reset', { signedOut: true });
    expect(text).toBe(PASSWORD_NOT_CHANGED_SIGNED_OUT);
    expect(text).toMatch(/password was not changed/i);
    expect(text).toMatch(/logged out/i);
    expect(text).toMatch(/new code/i);
  });

  it('reads the flag from the server function’s answer, and only a real true counts', () => {
    expect(functionFailure({ error: 'x', signedOut: true }).signedOut).toBe(true);
    expect(functionFailure({ error: 'x', signedOut: 'true' }).signedOut).toBe(false);
  });
});

describe('dateOfBirthProblem (sign-up: 13 or older)', () => {
  const today = new Date(2026, 11, 12); // 12 December 2026, on the phone's own calendar
  const dob = (dd: string, mm: string, yyyy: string) => ({ dd, mm, yyyy });

  it('lets in someone 13 today or older', () => {
    expect(dateOfBirthProblem(dob('12', '12', '2013'), today)).toBeNull();
    expect(dateOfBirthProblem(dob('01', '01', '1990'), today)).toBeNull();
  });

  it('refuses someone a day short of 13, in plain words', () => {
    expect(UNDER_AGE_MESSAGE).toBe('You need to be 13 or older to use Mahi.');
    expect(dateOfBirthProblem(dob('13', '12', '2013'), today)).toBe(UNDER_AGE_MESSAGE);
    expect(dateOfBirthProblem(dob('01', '06', '2020'), today)).toBe(UNDER_AGE_MESSAGE);
  });

  it('asks for a real date when it is missing, not a real day or in the future', () => {
    const ask = 'Enter a valid date of birth.';
    expect(dateOfBirthProblem(dob('', '', ''), today)).toBe(ask);
    expect(dateOfBirthProblem(dob('01', '01', '201'), today)).toBe(ask);
    expect(dateOfBirthProblem(dob('30', '02', '2001'), today)).toBe(ask);
    expect(dateOfBirthProblem(dob('01', '01', '2027'), today)).toBe(ask);
  });

  it('writes the date the way the server reads it', () => {
    expect(dateOfBirthIso(dob('3', '2', '2001'))).toBe('2001-02-03');
  });
});

describe('authErrorText: the age answers from complete-signup', () => {
  it('keeps the under-13 words and asks for a real date', () => {
    expect(authErrorText('You need to be 13 or older to use Mahi.', 'create')).toBe(
      UNDER_AGE_MESSAGE
    );
    expect(authErrorText('Enter a valid date of birth.', 'create')).toBe(
      'Enter a valid date of birth.'
    );
    expect(isPersonAuthAnswer('You need to be 13 or older to use Mahi.')).toBe(true);
  });

  it('asks for the date of birth when the server says it was missing', () => {
    expect(authErrorText('Enter your date of birth.', 'create')).toBe('Enter your date of birth.');
    expect(isPersonAuthAnswer('Enter your date of birth.')).toBe(true);
  });
});
