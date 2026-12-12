/**
 * The app-wide toast: how long it stays, its one optional button, and where it sits.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { useToastStore } from '@/store/toastStore';
import { WAIT } from '@/constants/tokens';

const state = () => useToastStore.getState();

beforeEach(() => state().reset());

describe('showing a toast', () => {
  it('stays by its length, with no button', () => {
    state().show('Couldn’t open sharing. Try again.');
    expect(state().message).toBe('Couldn’t open sharing. Try again.');
    expect(state().durationMs).toBe(WAIT.toastMin);
    expect(state().action).toBeNull();
  });

  it('can carry one button, and then stays long enough to reach it', () => {
    const onPress = jest.fn();
    state().show('Couldn’t like that post.', { action: { label: 'Try again', onPress } });
    expect(state().action?.label).toBe('Try again');
    expect(state().durationMs).toBe(WAIT.toastAction);
  });

  it('an older caller’s wait is the least it stays', () => {
    state().show('Posted.', WAIT.toastLong);
    expect(state().durationMs).toBe(WAIT.toastLong);
  });

  it('a new toast drops the last one’s button', () => {
    state().show('Couldn’t like that post.', {
      action: { label: 'Try again', onPress: jest.fn() },
    });
    state().show('Posted.');
    expect(state().action).toBeNull();
  });
});

describe('where it sits', () => {
  it('above the tab bar, and at the top while the post preview is up', () => {
    expect(state().room).toEqual({ tabBar: 0, camera: 0, top: false });
    state().setRoom({ tabBar: 83 });
    state().setRoom({ top: true });
    expect(state().room).toEqual({ tabBar: 83, camera: 0, top: true });
  });

  it('keeps clear of the camera controls while the Camera page shows', () => {
    state().setRoom({ camera: 160 });
    expect(state().room.camera).toBe(160);
    state().reset();
    expect(state().room.camera).toBe(0);
  });
});

describe('the same toast again', () => {
  // Nothing else changes for a repeat with no button, so the hosts follow `id` to start its time
  // again; otherwise the repeat could vanish a moment later, on the first one's time.
  it('is a new toast: its id moves on, so both hosts start its time again', () => {
    state().show('Couldn’t post. Try again.');
    const first = state().id;
    state().show('Couldn’t post. Try again.');
    expect(state().id).toBe(first + 1);
  });

  const host = readFileSync(join(__dirname, '../../components/ToastHost.tsx'), 'utf8');
  it('both hosts start again on a new id', () => {
    const deps = host.match(/\}, \[message, durationMs, action, hide[^\]]*\]/g) ?? [];
    expect(deps).toHaveLength(2);
    for (const d of deps) expect(d).toMatch(/\bid\b/);
  });

  it('a snackbar host that isn’t ready never drops the toast: ours shows it instead', () => {
    const material = host.slice(
      host.indexOf('function MaterialToast'),
      host.indexOf('function OurToast')
    );
    expect(material).not.toMatch(/if \(!host\) \{\s*hide\(\);/);
    expect(material).toMatch(/<OurToast \/>/);
  });
});
