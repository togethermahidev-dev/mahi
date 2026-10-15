/**
 * Keep the name Apple or Google gave for the profile step of a new account: in the sign-up form
 * (filled before signing in, as signing in moves straight on to that step) and on the account's
 * user metadata, so a closed app still has it (Supabase's own advice). CreateAccountSheet reads
 * both back with `appleName`. Never overwrites a name with nothing.
 */
import { supabase } from '@/lib/supabase';
import { useSignUpStore } from '@/store';
import { reportError } from '@/lib/sentry';

type Name = { firstName: string; lastName: string; displayName: string };

/** Before signing in: the form. */
export function fillSignUpName(name: Name): void {
  if (!name.firstName && !name.lastName) return;
  const form = useSignUpStore.getState();
  form.setField('firstName', name.firstName);
  form.setField('lastName', name.lastName);
  form.setField('displayName', name.displayName);
}

/** After signing in: the account. A failure is reported; sign-in carries on. */
export async function saveNameOnAccount(name: Name, action: string): Promise<void> {
  if (!name.firstName && !name.lastName) return;
  const { error } = await supabase.auth.updateUser({
    data: { full_name: name.displayName, given_name: name.firstName, family_name: name.lastName },
  });
  if (error) reportError(error, { flow: 'auth', action, level: 'warning' });
}
