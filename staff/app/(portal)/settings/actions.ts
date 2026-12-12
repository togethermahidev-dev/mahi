'use server';

// Changing one app setting: staff on the server, admins only, a known setting, a whole number and
// a note. The database checks all of it again (admin, authenticator code, range) and writes the
// audit row (staff_set_app_setting).

import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/staff';
import { errorText } from '@/lib/rpc';
import { readSettingChange, settingValueText, type SettingUnit } from '@/lib/settings';

export type SettingState = { ok: boolean; message: string } | null;

export async function saveSetting(_prev: SettingState, form: FormData): Promise<SettingState> {
  const { db, role } = await requireStaff();
  if (role !== 'admin') return { ok: false, message: 'Only admins can do this.' };
  const change = readSettingChange({
    key: String(form.get('key') ?? ''),
    value: String(form.get('value') ?? ''),
    note: String(form.get('note') ?? ''),
  });
  if ('error' in change) return { ok: false, message: change.error };

  const { data, error } = await db.rpc('staff_set_app_setting', {
    p_key: change.key,
    p_value: change.value,
    p_reason: change.note,
  });
  if (error) return { ok: false, message: errorText(error) };

  revalidatePath('/settings');
  const done = data as { from: number | null; to: number; unit: SettingUnit };
  return {
    ok: true,
    message: `Changed from ${settingValueText(done.from, done.unit)} to ${settingValueText(done.to, done.unit)}.`,
  };
}
