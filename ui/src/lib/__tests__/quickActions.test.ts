import { QUICK_ACTIONS, quickActionToRun } from '../quickActions';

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
