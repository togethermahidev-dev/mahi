import {
  buildErrorReport,
  scrubBreadcrumb,
  scrubTransaction,
  sentryEnvironment,
  tracesSampleRate,
} from '@/lib/errorReport';

/** Shaped like supabase-js 2.x errors: real Error subclasses with extra fields. */
function supabaseError(name: string, message: string, fields: Record<string, unknown>) {
  return Object.assign(Object.assign(new Error(message), { name }), fields);
}

describe('buildErrorReport', () => {
  it('names the flow, action and database code in the title', () => {
    const raw = supabaseError('PostgrestError', 'new row violates row-level security policy', {
      code: '42501',
      details: 'Failing row contains (…)',
      hint: '',
    });
    const r = buildErrorReport(raw, { flow: 'posts', action: 'create' });
    expect(r.error.message).toBe(
      'posts.create failed: new row violates row-level security policy [code 42501]'
    );
    expect(r.error.name).toBe('PostgrestError');
    expect(r.tags).toMatchObject({
      flow: 'posts',
      action: 'create',
      kind: 'database',
      code: '42501',
    });
    expect(r.context).not.toHaveProperty('details');
    expect(r.context).not.toHaveProperty('hint');
    expect(r.level).toBe('error');
  });

  it('keeps the original error as the cause so its stack is not lost', () => {
    const raw = new TypeError("Cannot read property 'id' of undefined");
    const r = buildErrorReport(raw, { flow: 'feed', action: 'load' });
    expect((r.error as Error & { cause?: unknown }).cause).toBe(raw);
    expect(r.error.name).toBe('TypeError');
    expect(r.tags.kind).toBe('app');
  });

  it('turns a plain object or string into a readable error', () => {
    const obj = buildErrorReport(
      { message: 'duplicate key', code: '23505' },
      { flow: 'follow', action: 'set' }
    );
    expect(obj.error.message).toBe('follow.set failed: duplicate key [code 23505]');
    expect(obj.error.name).toBe('DatabaseError');
    expect(buildErrorReport('boom', { flow: 'x', action: 'y' }).error.message).toBe(
      'x.y failed: boom'
    );
    expect(buildErrorReport(undefined, { flow: 'x', action: 'y' }).error.message).toBe(
      'x.y failed: unknown error (undefined)'
    );
  });

  it('sorts auth, server function, storage and network failures', () => {
    expect(
      buildErrorReport(
        supabaseError('AuthApiError', 'Invalid login credentials', {
          status: 400,
          code: 'invalid_credentials',
        }),
        {
          flow: 'auth',
          action: 'signIn',
        }
      ).tags
    ).toMatchObject({ kind: 'auth', http_status: '400', code: 'invalid_credentials' });
    expect(
      buildErrorReport(
        supabaseError('FunctionsHttpError', 'Edge Function returned a non-2xx status code', {}),
        {
          flow: 'f',
          action: 'a',
        }
      ).tags.kind
    ).toBe('server-function');
    expect(
      buildErrorReport(supabaseError('StorageApiError', 'Payload too large', { status: 413 }), {
        flow: 'f',
        action: 'a',
      }).tags.kind
    ).toBe('storage');
    const net = buildErrorReport(new TypeError('Network request failed'), {
      flow: 'f',
      action: 'a',
    });
    expect(net.tags.kind).toBe('network');
    expect(net.level).toBe('warning');
  });

  it('groups by place and cause, not by ids inside the message', () => {
    const a = buildErrorReport(new Error('post 1b2c3d4e-0000-4000-8000-000000000001 not found'), {
      flow: 'p',
      action: 'open',
    });
    const b = buildErrorReport(new Error('post 9f8e7d6c-0000-4000-8000-000000000002 not found'), {
      flow: 'p',
      action: 'open',
    });
    expect(a.fingerprint).toEqual(b.fingerprint);
    expect(a.fingerprint).not.toEqual(
      buildErrorReport(new Error('post 1 not found'), { flow: 'p', action: 'other' }).fingerprint
    );
  });

  it('adds extra details but never passwords, tokens or codes typed by the person', () => {
    const r = buildErrorReport(new Error('x'), {
      flow: 'f',
      action: 'a',
      extra: { postId: 'p1', password: 'hunter2', accessToken: 't', otp: '123456' },
    });
    expect(r.context).toMatchObject({
      postId: 'p1',
      password: '[removed]',
      accessToken: '[removed]',
      otp: '[removed]',
    });
  });

  it('reads the database code from an error passed on as a cause', () => {
    const db = supabaseError('PostgrestError', 'permission denied for table posts', {
      code: '42501',
      details: 'd',
      hint: 'h',
    });
    const wrapped = new Error(db.message, { cause: db });
    const r = buildErrorReport(wrapped, { flow: 'posts', action: 'load' });
    expect(r.error.message).toBe(
      'posts.load failed: permission denied for table posts [code 42501]'
    );
    expect(r.tags).toMatchObject({ kind: 'database', code: '42501' });
    expect(r.context).not.toHaveProperty('details');
    expect(r.context).not.toHaveProperty('hint');
  });

  describe('never sends the values inside a database error', () => {
    /** Everything that reaches Sentry: the title, the stack, the context and any linked cause. */
    function sent(raw: unknown) {
      const r = buildErrorReport(raw, { flow: 'signup', action: 'create_account' });
      // Sentry's linked errors send each cause's message too, so walk the chain.
      const causes: unknown[] = [];
      for (
        let c = (r.error as Error & { cause?: unknown }).cause;
        c && causes.length < 5;
        c = (c as { cause?: unknown }).cause
      ) {
        causes.push({ ...(c as object), message: (c as Error).message });
      }
      return JSON.stringify([r.error.message, r.error.stack, r.context, r.fingerprint, causes]);
    }

    /** CreateAccountSheet wraps the profile insert error like this. */
    function wrapped(message: string, fields: Record<string, unknown>) {
      const db = supabaseError('PostgrestError', message, fields);
      return new Error('Profile save failed: ' + db.message, { cause: db });
    }

    it('a username clash: no username', () => {
      const raw = wrapped(
        'duplicate key value violates unique constraint "profiles_username_key"',
        { code: '23505', details: 'Key (username)=(joe) already exists.', hint: null }
      );
      const out = sent(raw);
      expect(out).not.toMatch(/\(joe\)|=\(joe/);
      expect(out).not.toContain('profiles_username_key');
      const r = buildErrorReport(raw, { flow: 'signup', action: 'create_account' });
      expect(r.error.message).toBe(
        'signup.create_account failed: Profile save failed: duplicate key value violates unique constraint <v> [code 23505]'
      );
      expect(r.tags).toMatchObject({ kind: 'database', code: '23505' });
    });

    it('the (key)=(value) form in a message loses the value', () => {
      const r = buildErrorReport(
        supabaseError('PostgrestError', 'Key (lower(username::text))=(joe) already exists.', {
          code: '23505',
        }),
        { flow: 'f', action: 'a' }
      );
      expect(r.error.message).toBe(
        'f.a failed: Key (lower(username::text))=(<v>) already exists. [code 23505]'
      );
    });

    it('a bad date: no date', () => {
      const out = sent(
        wrapped('date/time field value out of range: "2000-02-31"', {
          code: '22008',
          details: null,
          hint: 'Perhaps you need a different "datestyle" setting.',
        })
      );
      expect(out).not.toContain('2000-02-31');
      expect(out).not.toContain('datestyle');
    });

    it('a failing row: none of the row', () => {
      const row =
        'Failing row contains (1b2c3d4e-0000-4000-8000-000000000001, sam_k, Samantha, Kowalski, 2000-01-01, 07700900000).';
      const out = sent(
        wrapped(`new row for relation "profiles" violates check constraint "names_length". ${row}`, {
          code: '23514',
          details: row,
        })
      );
      expect(out).toContain('Failing row contains <v>');
      for (const v of ['sam_k', 'Kowalski', '2000-01-01', '07700900000', '1b2c3d4e']) {
        expect(out).not.toContain(v);
      }
    });

    it('keeps the stack frames of the original error', () => {
      const raw = wrapped('x "y"', { code: '23505' });
      const r = buildErrorReport(raw, { flow: 'f', action: 'a' });
      expect(r.error.stack?.split('\n').slice(1)).toEqual(raw.stack?.split('\n').slice(1));
    });
  });

  it('lets the caller choose the level', () => {
    expect(buildErrorReport(new Error('x'), { flow: 'f', action: 'a', level: 'fatal' }).level).toBe(
      'fatal'
    );
  });
});

describe('sentryEnvironment', () => {
  it('follows the update channel, and is development on a dev machine', () => {
    expect(sentryEnvironment('preview', false)).toBe('preview');
    expect(sentryEnvironment('production', false)).toBe('production');
    expect(sentryEnvironment(null, false)).toBe('development');
    expect(sentryEnvironment('production', true)).toBe('development');
  });
});

describe('tracesSampleRate', () => {
  it('records every session on test lanes and a tenth in the store app, so the quota lasts', () => {
    expect(tracesSampleRate('production')).toBe(0.1);
    expect(tracesSampleRate('preview')).toBe(1);
    expect(tracesSampleRate('testflight')).toBe(1);
    expect(tracesSampleRate('development')).toBe(1);
  });
});

describe('scrubBreadcrumb', () => {
  it('drops the query from network breadcrumbs, keeping the path', () => {
    for (const category of ['fetch', 'xhr', 'http']) {
      const b = scrubBreadcrumb({
        category,
        data: {
          method: 'GET',
          url: 'https://x.supabase.co/rest/v1/profiles?username=ilike.*sam*#top',
          status_code: 200,
          'http.query': 'username=ilike.*sam*',
          'http.fragment': 'top',
        },
      });
      expect(b.data).toEqual({
        method: 'GET',
        url: 'https://x.supabase.co/rest/v1/profiles',
        status_code: 200,
      });
    }
  });

  it('drops the query from navigation breadcrumbs', () => {
    const b = scrubBreadcrumb({
      category: 'navigation',
      data: { from: 'mahi://search?q=sam', to: 'Profile' },
    });
    expect(b.data).toEqual({ from: 'mahi://search', to: 'Profile' });
  });

  it('leaves other breadcrumbs alone', () => {
    const crumb = { category: 'ui.click', message: 'a?b', data: { url: 'x?y' } };
    expect(scrubBreadcrumb(crumb)).toEqual(crumb);
  });
});

describe('scrubTransaction', () => {
  it('drops the query from every span: description and url fields', () => {
    const t = scrubTransaction({
      transaction: 'app start',
      spans: [
        {
          description: 'GET https://x.supabase.co/rest/v1/profiles?or=(username.ilike.*sam*)',
          data: { url: 'https://x.supabase.co/rest/v1/profiles?or=sam', 'http.query': 'or=sam' },
        },
        { description: 'ui.load', data: { thing: 1 } },
      ],
    });
    expect(t.spans?.[0].description).toBe('GET https://x.supabase.co/rest/v1/profiles');
    expect(t.spans?.[0].data).toEqual({ url: 'https://x.supabase.co/rest/v1/profiles' });
    expect(t.spans?.[1]).toEqual({ description: 'ui.load', data: { thing: 1 } });
  });

  it('leaves a transaction with no spans alone', () => {
    const event: { transaction: string; spans?: never[] } = { transaction: 'x' };
    expect(scrubTransaction(event)).toEqual({ transaction: 'x' });
  });
});
