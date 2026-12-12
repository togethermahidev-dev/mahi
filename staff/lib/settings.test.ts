// Run: pnpm --filter ./staff test (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, readSettingChange, settingValueText } from './settings.ts';

test('every setting the server lists has plain words', () => {
  for (const key of [
    'tag_window', 'answer_grace', 'invite_ttl', 'quiet_post_after', 'unlock_window', 'feed_lock_warning_lead',
    'nudge_days', 'resend_after', 'max_resends', 'max_open_invites', 'push_stale_after', 'contact_match_calls_per_hour',
  ]) {
    assert.ok(SETTINGS[key]?.name, key);
    assert.ok(SETTINGS[key]?.help, key);
  }
});

test('a change is a known setting, a whole number and a note', () => {
  assert.deepEqual(readSettingChange({ key: 'tag_window', value: ' 72 ', note: ' longer ' }), {
    key: 'tag_window',
    value: 72,
    note: 'longer',
  });
  assert.deepEqual(readSettingChange({ key: 'min_version_ios', value: '1', note: 'x' }), { error: "That setting can't be changed here." });
  for (const value of ['', '7.5', 'abc', '1e2', '-']) {
    assert.deepEqual(readSettingChange({ key: 'tag_window', value, note: 'x' }), { error: 'Enter a whole number.' }, value);
  }
  assert.deepEqual(readSettingChange({ key: 'tag_window', value: '72', note: '  ' }), {
    error: 'Write a note first. It goes in the audit log.',
  });
  assert.deepEqual(readSettingChange({ key: 'tag_window', value: '72', note: 'x'.repeat(501) }), {
    error: 'The note is at most 500 characters.',
  });
});

test('a value is shown in its unit', () => {
  assert.equal(settingValueText(60, 'hours'), '60 hours');
  assert.equal(settingValueText(1, 'days'), '1 day');
  assert.equal(settingValueText(10, 'minutes'), '10 minutes');
  assert.equal(settingValueText(3, 'count'), '3');
});
