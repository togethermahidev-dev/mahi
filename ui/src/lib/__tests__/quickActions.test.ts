import { QUICK_ACTIONS, quickActionItems, quickActionToRun } from '../quickActions';
import { FEATURE_FLAGS } from '../featureFlags';

describe('the actions on a long press of the app icon', () => {
  it('offers Post a workout, Find mates and Messages, in that order', () => {
    expect(QUICK_ACTIONS.map((a) => [a.id, a.title])).toEqual([
      ['camera', 'Post a workout'],
      ['find-mates', 'Find mates'],
      ['messages', 'Messages'],
    ]);
  });

  it('each opens its page', () => {
    expect(quickActionToRun({ id: 'camera' })).toBe('camera');
    expect(quickActionToRun({ id: 'find-mates' })).toBe('find-mates');
    expect(quickActionToRun({ id: 'messages' })).toBe('messages');
  });

  it('anything else does nothing', () => {
    expect(quickActionToRun({ id: 'delete-account' })).toBeNull();
    expect(quickActionToRun({ id: '' })).toBeNull();
    expect(quickActionToRun({ id: 'toString' })).toBeNull();
    expect(quickActionToRun(null)).toBeNull();
    expect(quickActionToRun(undefined)).toBeNull();
  });
});

describe('the items set on the app icon (switch quick-actions)', () => {
  it('is a switch, read as on by default', () => {
    expect(FEATURE_FLAGS as readonly string[]).toContain('quick-actions');
  });

  it('switch off: no items, so the icon offers nothing', () => {
    expect(quickActionItems('ios', false)).toEqual([]);
    expect(quickActionItems('android', false)).toEqual([]);
  });

  it('iPhone: the three actions with their Apple symbols', () => {
    expect(quickActionItems('ios', true)).toEqual([
      { id: 'camera', title: 'Post a workout', icon: 'symbol:camera' },
      { id: 'find-mates', title: 'Find mates', icon: 'symbol:person.2' },
      { id: 'messages', title: 'Messages', icon: 'symbol:bubble.left' },
    ]);
  });

  it('Android: the same three, without Apple symbols', () => {
    expect(quickActionItems('android', true).map((a) => [a.id, a.title, a.icon])).toEqual([
      ['camera', 'Post a workout', null],
      ['find-mates', 'Find mates', null],
      ['messages', 'Messages', null],
    ]);
  });
});
