import { readFileSync } from 'fs';
import { join } from 'path';
import { PUSH_CATEGORIES, pushActionDestination } from '../pushActions';

const DEFAULT = 'expo.modules.notifications.actions.DEFAULT';

describe('the buttons under a push', () => {
  it('a tag push offers Open camera; a missed tag Post a workout; a person push View profile', () => {
    const titles = Object.fromEntries(
      PUSH_CATEGORIES.map((c) => [c.id, c.actions.map((a) => a.buttonTitle)])
    );
    expect(titles).toEqual({
      'mahi.answer': ['Open camera'],
      'mahi.post': ['Post a workout'],
      'mahi.person': ['View profile'],
    });
  });

  it('every button opens Mahi and none asks to type (a button never writes anything)', () => {
    for (const c of PUSH_CATEGORIES) {
      for (const a of c.actions) {
        expect(a.options).toEqual({ opensAppToForeground: true });
        expect(a).not.toHaveProperty('textInput');
      }
    }
  });

  it('the server sends the same set ids the phone registers', () => {
    const server = readFileSync(
      join(__dirname, '../../../../supabase/functions/send-push/categories.ts'),
      'utf8'
    );
    for (const c of PUSH_CATEGORIES) expect(server).toContain(`"${c.id}"`);
  });
});

describe('where a push button opens', () => {
  const tag = { route: 'camera' as const, user_id: 'u1', notification_id: 'n1' };

  it('Open camera and Post a workout open the camera', () => {
    expect(pushActionDestination(tag, 'open-camera', true)).toBe('camera');
    expect(pushActionDestination({ route: 'post', user_id: 'u1' }, 'post-workout', true)).toBe(
      'camera'
    );
  });

  it('View profile opens the person the push is about', () => {
    expect(pushActionDestination({ route: 'post', user_id: 'u1' }, 'view-profile', true)).toBe(
      'profile'
    );
  });

  it('View profile with nobody to open goes where a tap goes', () => {
    expect(pushActionDestination({ route: 'post' }, 'view-profile', true)).toBe('notifications');
  });

  it('a plain tap, an unknown button, or any button with the switch off goes where a tap goes', () => {
    expect(pushActionDestination(tag, DEFAULT, true)).toBe('camera');
    expect(pushActionDestination({ route: 'conversation' }, 'something-else', true)).toBe(
      'messages'
    );
    expect(pushActionDestination({ route: 'post', user_id: 'u1' }, 'view-profile', false)).toBe(
      'notifications'
    );
    expect(pushActionDestination({ route: 'conversation' }, 'open-camera', false)).toBe('messages');
    expect(pushActionDestination(tag, undefined, true)).toBe('camera');
  });
});
