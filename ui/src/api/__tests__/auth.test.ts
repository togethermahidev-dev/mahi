const getSession = jest.fn();
const signOut = jest.fn();
const signInWithPassword = jest.fn();
const verifyOtp = jest.fn();
const reportError = jest.fn();
const rpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...a: unknown[]) => getSession(...a),
      signOut: (...a: unknown[]) => signOut(...a),
      signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
      verifyOtp: (...a: unknown[]) => verifyOtp(...a),
    },
    rpc: (...a: unknown[]) => rpc(...a),
  },
}));
jest.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://x.test', supabaseAnonKey: 'anon' } }));
jest.mock('@/lib/sentry', () => ({ reportError: (...a: unknown[]) => reportError(...a) }));
jest.mock('@/api/push', () => ({ unregisterPushToken: jest.fn() }));

import {
  completeSignup,
  deleteAccount,
  isLogInNeeded,
  logInWithCode,
  loginWithCode,
  saveAppleToken,
  sendCode,
  signInWithToken,
} from '@/api/auth';

const RID = '6f1c2a9e-3b4d-4e5f-8a7b-1c2d3e4f5a6b';
const mockRequestIdFor = jest.fn((..._a: unknown[]): string | null => null);
const mockSendOTP = jest.fn(async (..._a: unknown[]) => ({ requestId: RID }));
jest.mock('@/lib/otp', () => ({
  requestIdFor: (...a: unknown[]) => mockRequestIdFor(...a),
  sendOTP: (...a: unknown[]) => mockSendOTP(...a),
}));

const fetchMock = jest.fn();
beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});
beforeEach(() => {
  fetchMock.mockReset();
  reportError.mockReset();
  signOut.mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockResolvedValue({ error: null });
  getSession.mockReset().mockResolvedValue({
    data: { session: { access_token: 'tok', user: { id: 'u1', email: 'me@x.test' } } },
  });
  signInWithPassword.mockReset().mockResolvedValue({
    data: { session: { access_token: 'fresh', user: { id: 'u1' } }, user: { id: 'u1' } },
    error: null,
  });
  verifyOtp.mockReset().mockResolvedValue({
    data: { session: { access_token: 'new', user: { id: 'u9' } }, user: { id: 'u9' } },
    error: null,
  });
});

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe('saveAppleToken', () => {
  it("sends Apple's code to apple-token as the signed-in person", async () => {
    fetchMock.mockResolvedValue(reply(200, { saved: true }));
    await saveAppleToken('apple-code');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://x.test/functions/v1/apple-token',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok', apikey: 'anon' }),
        body: JSON.stringify({ code: 'apple-code' }),
      })
    );
    expect(reportError).not.toHaveBeenCalled();
  });

  it('a refusal is reported as a warning and never thrown', async () => {
    fetchMock.mockResolvedValue(reply(503, { error: 'not set up' }));
    await expect(saveAppleToken('apple-code')).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ flow: 'auth', action: 'appleSaveToken', level: 'warning' })
    );
  });

  it('no connection is reported as a warning and never thrown', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(saveAppleToken('apple-code')).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('no code or no session: nothing is sent', async () => {
    await saveAppleToken(null);
    getSession.mockResolvedValue({ data: { session: null } });
    await saveAppleToken('apple-code');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('deleteAccount and Apple', () => {
  it.each(['revoked', 'skip', undefined])('apple %s: deleted, nothing reported', async (apple) => {
    fetchMock.mockResolvedValue(reply(200, { deleted: true, apple }));
    expect(await deleteAccount()).toEqual({ error: null });
    expect(reportError).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it.each(['failed', 'not_configured'])('apple %s: still deleted, reported', async (apple) => {
    fetchMock.mockResolvedValue(reply(200, { deleted: true, apple }));
    expect(await deleteAccount()).toEqual({ error: null });
    expect(reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ flow: 'account', action: 'appleRevoke', level: 'warning' })
    );
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it("a refused deletion keeps the server's words and doesn't sign out", async () => {
    fetchMock.mockResolvedValue(
      reply(500, { error: 'Couldn’t delete your photos. Please try again.' })
    );
    expect((await deleteAccount()).error?.message).toBe(
      'Couldn’t delete your photos. Please try again.'
    );
    expect(signOut).not.toHaveBeenCalled();
  });
});

// Owner, 2026-10-13: a reason on the way out. It waits with the account on the server and is
// kept, with nothing that says who, once the account is gone.
describe('deleteAccount and analytics', () => {
  it.each(['erased', undefined])('analytics %s: deleted, nothing reported', async (analytics) => {
    fetchMock.mockResolvedValue(reply(200, { deleted: true, apple: 'skip', analytics }));
    expect(await deleteAccount()).toEqual({ error: null });
    expect(reportError).not.toHaveBeenCalled();
  });

  it.each(['failed', 'not_configured'])(
    'analytics %s: still deleted, reported',
    async (analytics) => {
      fetchMock.mockResolvedValue(reply(200, { deleted: true, apple: 'skip', analytics }));
      expect(await deleteAccount()).toEqual({ error: null });
      expect(reportError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ flow: 'account', action: 'analyticsErase', level: 'warning' })
      );
    }
  );
});

describe('deleteAccount with a reason', () => {
  it('leaves the reason with the account first, then deletes', async () => {
    fetchMock.mockResolvedValue(reply(200, { deleted: true }));
    expect(await deleteAccount({ reason: 'other', note: 'It got boring' })).toEqual({
      error: null,
    });
    expect(rpc).toHaveBeenCalledWith('set_account_deletion_reason', {
      p_reason: 'other',
      p_note: 'It got boring',
    });
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://x.test/functions/v1/delete-account',
      expect.objectContaining({ method: 'POST' })
    );
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('a reason the server refuses never stops the deletion: reported as a warning', async () => {
    rpc.mockResolvedValue({ error: { message: 'unknown reason', code: '22023' } });
    fetchMock.mockResolvedValue(reply(200, { deleted: true }));
    expect(await deleteAccount({ reason: 'privacy', note: null })).toEqual({ error: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ flow: 'account', action: 'setDeletionReason', level: 'warning' })
    );
  });

  // Sentry knows which account an error came from, so the warning must not say why they left:
  // that would tie the reason to the person after all.
  it('the warning never carries the reason or their words', async () => {
    rpc.mockResolvedValue({ error: { message: 'boom' } });
    fetchMock.mockResolvedValue(reply(200, { deleted: true }));
    await deleteAccount({ reason: 'privacy', note: null });
    await deleteAccount({ reason: 'other', note: 'It got boring' });
    expect(reportError).toHaveBeenCalledTimes(2);
    const sent = JSON.stringify(reportError.mock.calls.map((call) => call[1]));
    expect(sent).not.toContain('privacy');
    expect(sent).not.toContain('other');
    expect(sent).not.toContain('boring');
  });

  it('nor does a lost connection while leaving it', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    fetchMock.mockResolvedValue(reply(200, { deleted: true }));
    expect(await deleteAccount({ reason: 'privacy', note: null })).toEqual({ error: null });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('with no reason (the one-step pop-up) nothing is left: the account is just deleted', async () => {
    fetchMock.mockResolvedValue(reply(200, { deleted: true }));
    expect(await deleteAccount()).toEqual({ error: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('signed out: nothing is sent at all', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    expect((await deleteAccount({ reason: 'privacy', note: null })).error?.message).toBe(
      'Log in again, then try again.'
    );
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// S-044: the server deletes only with a sign-in from the last few minutes. There is no password
// (owner, 2026-12-13): an email account confirms with a code emailed to it, which signs it in
// again right before deleting.
describe('deleteAccount confirms it’s you first', () => {
  // login-with-code answers the token; delete-account then deletes.
  const codeThenDelete = () =>
    fetchMock
      .mockResolvedValueOnce(reply(200, { token_hash: 'hash-del' }))
      .mockResolvedValueOnce(reply(200, { deleted: true }));
  const sameAccount = () =>
    verifyOtp.mockResolvedValue({
      data: { session: { access_token: 'fresh', user: { id: 'u1' } }, user: { id: 'u1' } },
      error: null,
    });

  it('checks the emailed code, signs in again with it and deletes with the fresh sign-in', async () => {
    codeThenDelete();
    sameAccount();
    expect(await deleteAccount({ reason: 'privacy', note: null }, { code: '123456' })).toEqual({
      error: null,
    });
    const [loginUrl, loginInit] = fetchMock.mock.calls[0];
    expect(loginUrl).toBe('https://x.test/functions/v1/login-with-code');
    expect(JSON.parse(loginInit.body)).toEqual({ email: 'me@x.test', code: '123456' });
  });

  it('sends the request id of the code: the one given, else the last one sent to the email', async () => {
    codeThenDelete();
    sameAccount();
    await deleteAccount(undefined, { code: '123456', requestId: RID });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'me@x.test',
      code: '123456',
      request_id: RID,
    });
    fetchMock.mockReset();
    codeThenDelete();
    mockRequestIdFor.mockReturnValueOnce('last-id');
    await deleteAccount(undefined, { code: '123456' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).request_id).toBe('last-id');
    expect(mockRequestIdFor).toHaveBeenCalledWith('me@x.test', 'login');
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-del', type: 'email' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://x.test/functions/v1/delete-account',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer fresh' }),
      })
    );
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('a wrong code deletes nothing and leaves no reason', async () => {
    fetchMock.mockResolvedValue(reply(400, { error: 'Invalid or expired code.' }));
    const result = await deleteAccount({ reason: 'privacy', note: null }, { code: '000000' });
    expect(result.wrongCode).toBe(true);
    expect(result.error?.message).toMatch(/Nothing was deleted/);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('a code check that can’t be made deletes nothing either', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const result = await deleteAccount({ reason: 'privacy', note: null }, { code: '123456' });
    expect(result.error?.message).toMatch(/Nothing was deleted/);
    expect(result.wrongCode).toBeFalsy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a code that signs in a different account deletes nothing', async () => {
    codeThenDelete();
    expect((await deleteAccount(undefined, { code: '123456' })).error?.message).toMatch(
      /Nothing was deleted/
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('after Apple or Google again, deletes only the same account', async () => {
    fetchMock.mockResolvedValue(reply(200, { deleted: true }));
    expect(await deleteAccount({ reason: 'privacy', note: null }, { userId: 'u1' })).toEqual({
      error: null,
    });
    fetchMock.mockClear();
    const other = await deleteAccount(
      { reason: 'privacy', note: null },
      { userId: 'someone-else' }
    );
    expect(other.error?.message).toMatch(/Nothing was deleted/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the server asking for a newer sign-in is passed on, and nothing is signed out', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { token_hash: 'hash-del' })).mockResolvedValueOnce(
      reply(403, {
        error: 'For your safety, confirm it’s you again, then try again.',
        code: 'reauth_required',
      })
    );
    sameAccount();
    const result = await deleteAccount({ reason: 'privacy', note: null }, { code: '123456' });
    expect(result.reauthRequired).toBe(true);
    expect(result.error?.message).toMatch(/confirm it’s you/);
    expect(signOut).not.toHaveBeenCalled();
  });
});

// No password (owner, 2026-12-13): the right emailed code makes the account, and the server
// answers with a one-time sign-in token that the app trades for the session.
describe('completeSignup', () => {
  it('sends the email, the code, the age and that the terms were agreed: no password', async () => {
    fetchMock.mockResolvedValue(reply(200, { token_hash: 'hash-1' }));
    expect(await completeSignup('me@x.test', '123456', 25)).toEqual({ tokenHash: 'hash-1', token_hash: 'hash-1' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://x.test/functions/v1/complete-signup');
    expect(JSON.parse(init.body)).toEqual({
      email: 'me@x.test',
      code: '123456',
      age: 25,
      terms_accepted: true,
    });
  });

  it("an under-13 refusal is thrown with the server's words", async () => {
    fetchMock.mockResolvedValue(
      reply(400, { code: 'under_13', error: 'You need to be 13 or older to use Mahi.' })
    );
    await expect(completeSignup('me@x.test', '123456', 12)).rejects.toThrow(
      'You need to be 13 or older to use Mahi.'
    );
  });

  it('an answer without a sign-in token is an error, never a silent half sign-up', async () => {
    fetchMock.mockResolvedValue(reply(200, { ok: true }));
    await expect(completeSignup('me@x.test', '123456', 25)).rejects.toThrow();
  });

  it('no connection says so', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(completeSignup('me@x.test', '123456', 25)).rejects.toThrow(/No connection/);
  });
});

// The server's answers (the final contract): a made account that couldn't sign in, an email that
// already has an account, and the limits.
describe('completeSignup: the answers that need their own next step', () => {
  it('"log_in_needed" (the account is made, sign-in failed) is passed on by its code', async () => {
    fetchMock.mockResolvedValue(
      reply(500, { code: 'log_in_needed', error: 'Your account is made. Log in to carry on.' })
    );
    const refused = await completeSignup('me@x.test', '123456', 25).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(Error);
    expect(isLogInNeeded(refused)).toBe(true);
    expect(isLogInNeeded(new Error('Couldn’t create your account.'))).toBe(false);
  });

  it('a 409 says the email already has an account, whatever its words', async () => {
    fetchMock.mockResolvedValue(reply(409, { error: 'Conflict' }));
    await expect(completeSignup('me@x.test', '123456', 25)).rejects.toThrow(
      /already has an account/
    );
  });
});

describe('the limits (429)', () => {
  it('log-in with a code says too many tries, whatever its words', async () => {
    fetchMock.mockResolvedValue(reply(429, { error: 'Slow down' }));
    await expect(loginWithCode('me@x.test', '123456')).rejects.toThrow(/Too many tries/);
  });

  it('deleting with a code says too many tries and that nothing was deleted', async () => {
    fetchMock.mockResolvedValue(reply(429, { error: 'Slow down' }));
    const result = await deleteAccount(undefined, { code: '123456' });
    expect(result.error?.message).toMatch(/Too many tries/);
    expect(result.error?.message).toMatch(/Nothing was deleted/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('loginWithCode', () => {
  it('sends the email and the code, and gets the one-time sign-in token', async () => {
    fetchMock.mockResolvedValue(reply(200, { token_hash: 'hash-2' }));
    expect(await loginWithCode(' Me@X.test ', '654321')).toEqual({ tokenHash: 'hash-2', token_hash: 'hash-2' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://x.test/functions/v1/login-with-code');
    expect(JSON.parse(init.body)).toEqual({ email: 'me@x.test', code: '654321' });
  });

  it("a refusal is thrown with the server's one answer", async () => {
    fetchMock.mockResolvedValue(reply(400, { error: 'Invalid or expired code.' }));
    await expect(loginWithCode('me@x.test', '000000')).rejects.toThrow('Invalid or expired code.');
  });
});

// The API the sign-up screens use (review 2026-12-13): each code belongs to its request, and the
// profile is made in the same call as the account.
describe('sendCode', () => {
  it('asks for a code of the kind given and resolves its request id', async () => {
    expect(await sendCode('me@x.test', 'login')).toEqual({ requestId: RID });
    expect(mockSendOTP).toHaveBeenCalledWith('me@x.test', 'login');
  });
});

describe('logInWithCode', () => {
  it('sends the email, the code and the request id, and resolves the token', async () => {
    fetchMock.mockResolvedValue(reply(200, { token_hash: 'hash-3' }));
    expect(await logInWithCode({ email: ' Me@X.test ', code: '654321', requestId: RID })).toEqual(
      expect.objectContaining({ tokenHash: 'hash-3' })
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'me@x.test',
      code: '654321',
      request_id: RID,
    });
  });

  it('the old loginWithCode sends the last request id sent to that email', async () => {
    fetchMock.mockResolvedValue(reply(200, { token_hash: 'hash-4' }));
    mockRequestIdFor.mockReturnValueOnce(RID);
    expect(await loginWithCode('me@x.test', '654321')).toEqual(
      expect.objectContaining({ token_hash: 'hash-4' })
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).request_id).toBe(RID);
  });
});

describe('completeSignup with the profile', () => {
  const input = {
    email: ' Me@X.test ',
    code: '123456',
    requestId: RID,
    age: 25,
    termsAccepted: true,
    profile: { username: 'sam_lee', firstName: 'Sam', lastName: 'Lee' },
  };

  it('sends the code, its request id, the age, the terms and the profile; resolves the token', async () => {
    fetchMock.mockResolvedValue(reply(200, { token_hash: 'hash-5' }));
    expect(await completeSignup(input)).toEqual(expect.objectContaining({ tokenHash: 'hash-5' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'me@x.test',
      code: '123456',
      request_id: RID,
      age: 25,
      terms_accepted: true,
      profile: { username: 'sam_lee', first_name: 'Sam', last_name: 'Lee' },
    });
  });

  it('a taken username and an email with an account each carry their own code', async () => {
    fetchMock.mockResolvedValueOnce(reply(409, { code: 'username_taken', error: 'Taken' }));
    expect(await completeSignup(input).catch((e: { code?: string }) => e.code)).toBe(
      'username_taken'
    );
    fetchMock.mockResolvedValueOnce(reply(409, { error: 'Conflict' }));
    expect(await completeSignup(input).catch((e: { code?: string }) => e.code)).toBe(
      'email_exists'
    );
  });
});

describe('signInWithToken', () => {
  it('trades the one-time token for the session, as an email sign-in', async () => {
    expect(await signInWithToken('hash-1')).toEqual({ userId: 'u9' });
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'hash-1', type: 'email' });
  });

  it('a token that is refused or gives no session is an error', async () => {
    verifyOtp.mockResolvedValue({
      data: { session: null, user: null },
      error: { message: 'Token has expired or is invalid' },
    });
    await expect(signInWithToken('old')).rejects.toThrow('Token has expired or is invalid');
    verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: null });
    await expect(signInWithToken('odd')).rejects.toThrow();
  });
});
