'use client';

// One app setting for an admin: the new value and a required note, then a confirm step that says
// the old and new value. Only "Yes, change it" sends anything. Then a message in words.

import { useActionState, useState } from 'react';
import { saveSetting, type SettingState } from '@/app/(portal)/settings/actions';
import { NOTE_MAX } from '@/lib/rpc';
import { settingValueText, type SettingRow } from '@/lib/settings';
import { inputClass, primaryButtonClass, secondaryButtonClass } from './styles';

export function SettingForm({ row, name }: { row: SettingRow; name: string }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [value, setValue] = useState(row.value === null ? '' : String(row.value));
  const [note, setNote] = useState('');
  const [state, formAction, pending] = useActionState<SettingState, FormData>(saveSetting, null);
  const number = /^[0-9]{1,6}$/.test(value) ? Number(value) : null;
  const inRange = number !== null && number >= row.min_value && number <= row.max_value;
  const changed = inRange && number !== row.value;

  if (state?.ok) {
    return (
      <p role="status" className="rounded-r8 border-w1 border-success-deep bg-white p-s12 text-f14 text-success-deep">
        {state.message}
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" className={secondaryButtonClass} onClick={() => setOpen(true)}>
        {`Change ${name.charAt(0).toLowerCase()}${name.slice(1)}`}
      </button>
    );
  }

  const unitWord = row.unit === 'count' ? '' : ` (${row.unit})`;
  return (
    <form action={formAction} className="flex flex-col gap-s12">
      <input type="hidden" name="key" value={row.key} />
      {!confirming ? (
        <>
          <label className="flex flex-col gap-s4 text-f14 font-semi-bold">
            {`New value${unitWord}, ${row.min_value} to ${row.max_value}`}
            <input
              name="value"
              type="number"
              inputMode="numeric"
              min={row.min_value}
              max={row.max_value}
              step={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
              autoFocus
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-s4 text-f14 font-semi-bold">
            Note for the audit log — only staff see this
            <textarea
              name="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={NOTE_MAX}
              rows={2}
              required
              className={inputClass}
            />
          </label>
          <div className="flex flex-col-reverse gap-s8 sm:flex-row">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className={primaryButtonClass} disabled={!changed || !note.trim()} onClick={() => setConfirming(true)}>
              Continue
            </button>
          </div>
          {(!changed || !note.trim()) && (
            <p className="text-f13 text-grey888">
              {!inRange
                ? `Choose ${row.min_value} to ${row.max_value}.`
                : !changed
                  ? 'Choose a different value to continue.'
                  : 'Write a note to continue.'}
            </p>
          )}
        </>
      ) : (
        <>
          <input type="hidden" name="value" value={value} />
          <input type="hidden" name="note" value={note} />
          <div className="rounded-r8 bg-surface-light p-s12 text-f14">
            <p className="font-semi-bold">
              {`You're about to change ${name.charAt(0).toLowerCase()}${name.slice(1)} from ${settingValueText(row.value, row.unit)} to ${settingValueText(number, row.unit)}.`}
            </p>
            <p className="mt-s4 whitespace-pre-wrap break-words">{`Note: ${note}`}</p>
            <p className="mt-s4 font-semi-bold text-danger-deep">This changes the app for everyone straight away.</p>
          </div>
          {state && !state.ok && (
            <p role="alert" className="text-f14 font-semi-bold text-danger-deep">
              {`It didn't work: ${state.message}`}
            </p>
          )}
          <div className="flex flex-col-reverse gap-s8 sm:flex-row">
            <button type="button" className={secondaryButtonClass} onClick={() => setConfirming(false)} disabled={pending}>
              Go back
            </button>
            <button type="submit" disabled={pending} className={primaryButtonClass}>
              {pending ? 'Working…' : 'Yes, change it'}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
