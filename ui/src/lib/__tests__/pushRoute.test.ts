import { pushDataFrom, pushDestination } from '../pushRoute';

describe('where a tapped push opens', () => {
  it('a follow or an invite joined opens that person', () => {
    expect(pushDestination({ route: 'profile', user_id: 'u1' })).toBe('profile');
  });

  it('a profile push with nobody to open falls back to the notifications list', () => {
    expect(pushDestination({ route: 'profile' })).toBe('notifications');
  });

  it('a tag, a reminder and the feed-lock pushes open the camera', () => {
    expect(pushDestination({ route: 'camera' })).toBe('camera');
  });

  it('a message opens Messages', () => {
    expect(pushDestination({ route: 'conversation', conversation_id: 'c1' })).toBe('messages');
  });

  // Private accounts (2026-10-08): "@x accepted your follow request" opens them; "@x wants to
  // follow you" opens the notifications list, where the follow requests are.
  it('a follow accepted opens that person; a follow request opens the notifications list', () => {
    expect(pushDestination({ route: 'profile', user_id: 'u1' })).toBe('profile');
    expect(pushDestination({ route: 'notifications', user_id: 'u1' })).toBe('notifications');
  });

  it('everything else opens the notifications list', () => {
    expect(pushDestination({ route: 'post', post_id: 'p1' })).toBe('notifications');
    expect(pushDestination({})).toBe('notifications');
  });
});

// A push's data is checked before anything uses it (S-062): a forged or damaged push can't name
// a made-up route, or hand a screen or the notifications list an id that isn't an id.
describe('what a tapped push may carry', () => {
  const USER = '0b8e2f5a-3c1d-4e6f-9a7b-1c2d3e4f5a6b';
  const NOTE = '7d1c9e2b-8a4f-4b3c-a2d1-0e9f8a7b6c5d';

  it('keeps a known route and ids that are real ids', () => {
    expect(
      pushDataFrom({ route: 'profile', user_id: USER, notification_id: NOTE, post_id: USER })
    ).toEqual({ route: 'profile', user_id: USER, notification_id: NOTE, post_id: USER });
  });

  it('drops an id that is not an id, so nothing is opened or marked with it', () => {
    const data = pushDataFrom({
      route: 'profile',
      user_id: '../settings',
      notification_id: "x' or 1=1",
      conversation_id: 42,
    });
    expect(data).toEqual({ route: 'profile' });
    expect(pushDestination(data)).toBe('notifications');
  });

  it('drops an unknown route and any other field', () => {
    expect(pushDataFrom({ route: 'settings', deepLink: 'mahi://delete', user_id: USER })).toEqual({
      user_id: USER,
    });
  });

  it('reads anything that is not an object as empty', () => {
    expect(pushDataFrom(null)).toEqual({});
    expect(pushDataFrom('profile')).toEqual({});
    expect(pushDataFrom(undefined)).toEqual({});
  });
});
