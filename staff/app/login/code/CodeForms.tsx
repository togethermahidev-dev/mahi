'use client';

import { useActionState } from 'react';
import { startEnrol, verifyCode, type EnrolState, type SignInState } from '../actions';
import { inputClass, primaryButtonClass } from '@/components/styles';

/**
 * The 6-digit code field and its button. `factorId` only while setting up a new app, which also
 * asks for the one-time set-up code the owner gave.
 */
export function CodeForm({ next, factorId }: { next: string; factorId?: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(verifyCode, null);
  return (
    <form action={action} className="mt-s24 flex flex-col gap-s12">
      <input type="hidden" name="next" value={next} />
      {factorId && <input type="hidden" name="factorId" value={factorId} />}
      {factorId && (
        <label className="flex flex-col gap-s4 text-f14 font-semi-bold">
          Set-up code from the owner
          <input
            name="setupCode"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
            required
            className={inputClass}
          />
        </label>
      )}
      <label className="flex flex-col gap-s4 text-f14 font-semi-bold">
        6-digit code
        <input
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]*"
          maxLength={7}
          required
          autoFocus={!factorId}
          className={inputClass}
        />
      </label>
      {state?.error && (
        <p role="alert" className="text-f14 text-danger-deep">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? 'Checking…' : 'Continue'}
      </button>
    </form>
  );
}

/** First sign-in: a button that starts the set-up, then the QR code, the key, and the code field. */
export function EnrolForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<EnrolState, FormData>(startEnrol, null);

  if (state && 'factorId' in state) {
    return (
      <div className="mt-s24 flex flex-col gap-s12">
        <p className="text-f14">
          1. In your authenticator app (for example Google Authenticator, Microsoft Authenticator or 1Password), add an
          account and scan this QR code.
        </p>
        {/* A data address made by Supabase, not a file Next could resize, so a plain img. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={state.qrCode} alt="QR code for your authenticator app" className="h-z200 w-z200 bg-white" />
        <p className="text-f14">
          Can&apos;t scan it? Type in this key instead:{' '}
          <span className="break-all font-semi-bold select-all">{state.secret}</span>
        </p>
        <p className="text-f14">2. Enter the set-up code the owner gave you, and the 6-digit code the app now shows.</p>
        <CodeForm next={next} factorId={state.factorId} />
      </div>
    );
  }

  return (
    <form action={action} className="mt-s24 flex flex-col gap-s12">
      <input type="hidden" name="next" value={next} />
      {state?.error && (
        <p role="alert" className="text-f14 text-danger-deep">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? 'Starting…' : 'Set up an authenticator app'}
      </button>
    </form>
  );
}
