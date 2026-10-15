import { WIDGET_REFRESH_MINUTES, WIDGET_REFRESH_TASK, widgetRefreshAction } from '../widgetRefresh';

describe('widget refresh in the background', () => {
  it('asks iOS for the shortest wait it allows: 15 minutes', () => {
    expect(WIDGET_REFRESH_MINUTES).toBe(15);
    expect(WIDGET_REFRESH_TASK).toMatch(/^[a-z-]+$/);
  });

  it('registers on launch when not yet registered', () => {
    expect(widgetRefreshAction({ available: true, registered: false })).toBe('register');
  });

  it('leaves a registered task alone', () => {
    expect(widgetRefreshAction({ available: true, registered: true })).toBe('none');
  });

  it('does nothing on a build without the modules or the widget (builds 10 to 12)', () => {
    expect(widgetRefreshAction({ available: false, registered: false })).toBe('none');
  });
});
