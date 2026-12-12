// The app settings page: plain words for each server value staff may tune, and the check on a
// change before it is sent. The database has the list and the ranges (staff_get_app_settings,
// staff_set_app_setting, migration 20261212101010) and checks everything again. Pure, so node's
// test runner checks it (settings.test.ts).

import { NOTE_MAX } from './rpc.ts';

export type SettingUnit = 'minutes' | 'hours' | 'days' | 'count';

export type SettingRow = { key: string; value: number | null; unit: SettingUnit; min_value: number; max_value: number };

export const SETTINGS: Record<string, { name: string; help: string }> = {
  tag_window: { name: 'Time to answer a tag', help: 'How long someone has to post after they are tagged.' },
  answer_grace: { name: 'Extra time after a tag ends', help: 'A post this soon after the deadline still counts.' },
  invite_ttl: { name: 'Invite lifetime', help: 'How long an invite stays open. The app lets go of older ones after 7 days.' },
  quiet_post_after: { name: 'Days before a quiet post', help: 'Days without a tag before someone may post once without one.' },
  unlock_window: { name: 'Feed open after posting', help: 'How long the feed stays open after someone posts.' },
  feed_lock_warning_lead: { name: 'Feed lock warning', help: 'How long before the feed locks the warning notification goes out.' },
  nudge_days: { name: 'Days before a tag nudge', help: 'Days since someone was last tagged before their friends are nudged.' },
  resend_after: { name: 'Wait before resending an invite', help: 'How long before an invite can be sent again.' },
  max_resends: { name: 'Invite resends', help: 'How many times one invite can be sent again.' },
  max_open_invites: { name: 'Open invites per person', help: 'How many invites one person can have waiting at once.' },
  push_stale_after: { name: 'Notification too late after', help: 'A notification this late is dropped instead of sent.' },
  contact_match_calls_per_hour: { name: 'Contact matches per hour', help: 'How often one person can look for friends in their contacts.' },
};

const SINGULAR: Record<SettingUnit, string> = { minutes: 'minute', hours: 'hour', days: 'day', count: '' };

/** "60 hours", "1 day", "3". */
export function settingValueText(value: number | null, unit: SettingUnit): string {
  if (value === null) return '—';
  if (unit === 'count') return String(value);
  return `${value} ${value === 1 ? SINGULAR[unit] : unit}`;
}

/** The form's change, checked: a known setting, a whole number and a note. */
export function readSettingChange(input: {
  key: string;
  value: string;
  note: string;
}): { key: string; value: number; note: string } | { error: string } {
  if (!Object.hasOwn(SETTINGS, input.key)) return { error: "That setting can't be changed here." };
  const raw = input.value.trim();
  if (!/^[0-9]{1,6}$/.test(raw)) return { error: 'Enter a whole number.' };
  const note = input.note.trim();
  if (!note) return { error: 'Write a note first. It goes in the audit log.' };
  if (note.length > NOTE_MAX) return { error: `The note is at most ${NOTE_MAX} characters.` };
  return { key: input.key, value: Number(raw), note };
}
