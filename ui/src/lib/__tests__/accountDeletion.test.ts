import fs from 'fs';
import path from 'path';
import {
  canContinueDeletion,
  canDeleteAccount,
  confirmMethod,
  confirmButtonLabel,
  DELETE_ACCOUNT_COPY,
  DELETE_WORD,
  DELETION_CHECKLIST,
  DELETION_NOTE_MAX,
  DELETION_REASONS,
  deletionAnswer,
  deletionNoteCounter,
  draftDeletionNote,
} from '../accountDeletion';

describe('the reasons a person can pick', () => {
  it('end with "Something else" and a way not to say', () => {
    const codes = DELETION_REASONS.map((r) => r.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.slice(-2)).toEqual(['other', 'rather_not_say']);
  });

  it('never offer the server’s own "not_given"', () => {
    expect(DELETION_REASONS.map((r) => r.code as string)).not.toContain('not_given');
  });

  // The server refuses a reason it doesn't know and words the Slack message itself, so the two
  // lists must match. If a later migration replaces account_deletion_reason_label, read that one.
  it('are the server’s reasons, word for word', () => {
    const sql = fs.readFileSync(
      path.join(
        __dirname,
        '../../../../supabase/migrations/20261013100000_account_deletion_reasons.sql'
      ),
      'utf8'
    );
    // Only the reasons' own function: from its name to the end of its body.
    const start = sql.indexOf('create function public.account_deletion_reason_label');
    const body = sql.slice(start, sql.indexOf('$$;', start));
    const server = new Map<string, string>();
    for (const m of body.matchAll(/when '([a-z_]+)' then '([^']+)'/g)) server.set(m[1], m[2]);
    expect(server.get('not_given')).toBe('No reason given');
    server.delete('not_given');
    expect(Object.fromEntries(server)).toEqual(
      Object.fromEntries(DELETION_REASONS.map((r) => [r.code, r.label]))
    );
  });
});

describe('their own words (with "Something else")', () => {
  it('hold 180 characters, like the server', () => {
    expect(DELETION_NOTE_MAX).toBe(180);
  });

  it('count an emoji once and say when there are too many', () => {
    expect(deletionNoteCounter('')).toEqual({ text: '0/180', over: false });
    expect(deletionNoteCounter('💪'.repeat(180))).toEqual({ text: '180/180', over: false });
    expect(deletionNoteCounter('a'.repeat(181))).toEqual({ text: '181/180', over: true });
  });

  it('stay on one line while typing', () => {
    expect(draftDeletionNote('too\nmany\r\ntags')).toBe('too many tags');
  });

  it('are sent tidied, and only with "Something else"', () => {
    expect(deletionAnswer('other', '  It   got\n boring  ')).toEqual({
      reason: 'other',
      note: 'It got boring',
    });
    expect(deletionAnswer('privacy', 'typed before changing my mind')).toEqual({
      reason: 'privacy',
      note: null,
    });
  });

  it('are optional: "Something else" with nothing written sends no words', () => {
    expect(deletionAnswer('other', '  \n ')).toEqual({ reason: 'other', note: null });
  });
});

describe('step 1: why', () => {
  it('needs a reason picked before Continue', () => {
    expect(canContinueDeletion(null, '')).toBe(false);
    expect(canContinueDeletion('not_using', '')).toBe(true);
    expect(canContinueDeletion('rather_not_say', '')).toBe(true);
  });

  it('"Something else" continues with or without words, but not with too many', () => {
    expect(canContinueDeletion('other', '')).toBe(true);
    expect(canContinueDeletion('other', 'a'.repeat(180))).toBe(true);
    expect(canContinueDeletion('other', 'a'.repeat(181))).toBe(false);
  });

  it('too many words typed under another reason don’t block: they aren’t sent', () => {
    expect(canContinueDeletion('privacy', 'a'.repeat(181))).toBe(true);
  });
});

describe('step 2: tick what goes, then type the word', () => {
  const all = DELETION_CHECKLIST.map(() => true);

  it('lists what is deleted, in plain words', () => {
    const list = DELETION_CHECKLIST.join(' ');
    for (const word of [
      'profile',
      'username',
      'posts',
      'photos',
      'messages',
      'points',
      'friends',
    ]) {
      expect(list).toContain(word);
    }
  });

  it('says it can’t be undone, and what little is kept', () => {
    expect(DELETE_ACCOUNT_COPY.alsoGoes).toMatch(/can.t be undone/);
    expect(DELETE_ACCOUNT_COPY.kept).toMatch(/nothing that says who you are/);
  });

  it('says everything that is kept, and nothing more (delete-account, docs/security.md)', () => {
    const kept = DELETE_ACCOUNT_COPY.kept;
    // Reports by or about the person stay for staff (20261212100000_reports_survive_deletion).
    expect(kept).toMatch(/report made by or about you/);
    // delete-account erases the person and their past events in analytics.
    expect(kept).toMatch(/analytics is erased/);
    // Crash reports carry the account id only, and expire.
    expect(kept).toMatch(/crash reports.*no name or email.*deleted within 90 days/i);
    expect(kept).not.toMatch(/only your reason/);
  });

  it('needs every line ticked', () => {
    expect(canDeleteAccount(all, DELETE_WORD)).toBe(true);
    for (let i = 0; i < all.length; i++) {
      expect(
        canDeleteAccount(
          all.map((t, j) => (j === i ? false : t)),
          DELETE_WORD
        )
      ).toBe(false);
    }
    expect(canDeleteAccount([], DELETE_WORD)).toBe(false);
    expect(canDeleteAccount(all.slice(1), DELETE_WORD)).toBe(false);
  });

  it('needs the word typed: capitals and spaces around it are fine, anything else is not', () => {
    expect(DELETE_WORD).toBe('delete');
    expect(canDeleteAccount(all, ' Delete ')).toBe(true);
    expect(canDeleteAccount(all, 'DELETE')).toBe(true);
    expect(canDeleteAccount(all, '')).toBe(false);
    expect(canDeleteAccount(all, 'delet')).toBe(false);
    expect(canDeleteAccount(all, 'delete it')).toBe(false);
  });

  it('names the action on the button, in sentence case', () => {
    expect(DELETE_ACCOUNT_COPY.confirm).toBe('Delete account');
    expect(DELETE_ACCOUNT_COPY.typeLabel).toBe('Type delete to confirm');
  });
});

// S-044: a stolen sign-in or an unlocked phone must not be enough. The last step asks the person
// to confirm it's them: a code emailed to an email account (there is no password), Apple or Google
// again otherwise.
describe('step 2: confirm it’s you', () => {
  const all = DELETION_CHECKLIST.map(() => true);

  it('an email account confirms with an emailed code', () => {
    expect(confirmMethod({ app_metadata: { provider: 'email', providers: ['email'] } })).toBe(
      'code'
    );
    // An email account that later added Google still has its email.
    expect(
      confirmMethod({ app_metadata: { provider: 'google', providers: ['google', 'email'] } })
    ).toBe('code');
  });

  it('an Apple or Google account confirms with Apple or Google again', () => {
    expect(confirmMethod({ app_metadata: { provider: 'apple', providers: ['apple'] } })).toBe(
      'apple'
    );
    expect(confirmMethod({ app_metadata: { provider: 'google', providers: ['google'] } })).toBe(
      'google'
    );
  });

  it('anything unknown asks for an emailed code', () => {
    expect(confirmMethod(null)).toBe('code');
    expect(confirmMethod({ app_metadata: {} })).toBe('code');
  });

  it('with a code to enter, the button waits for the whole code', () => {
    expect(canDeleteAccount(all, DELETE_WORD, '')).toBe(false);
    expect(canDeleteAccount(all, DELETE_WORD, '12345')).toBe(false);
    expect(canDeleteAccount(all, DELETE_WORD, '123456')).toBe(true);
    expect(canDeleteAccount(all.slice(1), DELETE_WORD, '123456')).toBe(false);
  });

  it('the button says what happens next, in sentence case', () => {
    expect(confirmButtonLabel('code')).toBe('Delete account');
    expect(confirmButtonLabel('apple')).toBe('Confirm with Apple and delete');
    expect(confirmButtonLabel('google')).toBe('Confirm with Google and delete');
    expect(DELETE_ACCOUNT_COPY.codeLabel).toBe('Enter the code we emailed you');
    expect(DELETE_ACCOUNT_COPY.sendCode).toBe('Email me a code');
    expect(DELETE_ACCOUNT_COPY.wrongCode).toMatch(/Nothing was deleted/);
  });

  it('says nothing about a password any more', () => {
    expect(JSON.stringify(DELETE_ACCOUNT_COPY)).not.toMatch(/password/i);
  });
});
