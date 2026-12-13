import {
  authErrorText,
  functionFailure,
  isPersonAuthAnswer,
  usernameProblem,
  displayNameProblem,
  USERNAME_RULE,
  UNDER_AGE_MESSAGE,
} from '../account';

describe('authErrorText (log in and sign up never show raw server text)', () => {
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
  });

  it('never passes unknown server text through', () => {
    const raw = 'Profile save failed: duplicate key value violates unique constraint';
    expect(authErrorText(raw, 'create')).toBe('Couldn’t create your account. Try again.');
    expect(authErrorText(undefined, 'login')).toBe('Couldn’t log you in. Try again.');
    expect(authErrorText('Method not allowed', 'send-code')).toBe(
      'Couldn’t send the code. Try again.'
    );
    expect(authErrorText('', 'check-code')).toBe('Couldn’t check the code. Try again.');
  });
});

describe('isPersonAuthAnswer (what the person typed or did, not a bug to report)', () => {
  it('is true for answers about what the person entered or how often they asked', () => {
    for (const raw of [
      'Invalid or expired code',
      'Your code has expired. Go back and ask for a new one.',
      'Please wait a minute before asking for another code.',
      'Too many codes requested. Please try again later.',
      'This email already has an account. Log in instead.',
      'Valid email required',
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

describe('there is no password (the emailed code is the way in)', () => {
  it('has no words left for a password, a reset or a date of birth', () => {
    for (const raw of [
      'Invalid login credentials',
      'Use 8 or more characters with two of: a capital letter, a number, a symbol.',
      'Enter a valid date of birth.',
      'Enter your date of birth.',
    ]) {
      expect(authErrorText(raw, 'login')).toBe('Couldn’t log you in. Try again.');
      expect(isPersonAuthAnswer(raw)).toBe(false);
    }
  });

  it('a log-in code that is wrong, or for an email with no account, gets the same words', () => {
    expect(authErrorText('Invalid or expired code', 'check-code')).toBe(
      'That code didn’t work or has run out. Check the latest email, or send a new one.'
    );
  });

  it('reads only the message from a server function’s refusal', () => {
    expect(functionFailure({ error: 'x', passwordChanged: true, signedOut: true })).toEqual({
      message: 'x',
    });
    expect(functionFailure({})).toEqual({ message: 'Something went wrong. Please try again.' });
  });
});

describe('authErrorText: the age answer from complete-signup', () => {
  it('keeps the under-13 words', () => {
    expect(UNDER_AGE_MESSAGE).toBe('You need to be 13 or older to use Mahi.');
    expect(authErrorText('You need to be 13 or older to use Mahi.', 'create')).toBe(
      UNDER_AGE_MESSAGE
    );
    expect(isPersonAuthAnswer('You need to be 13 or older to use Mahi.')).toBe(true);
  });
});
