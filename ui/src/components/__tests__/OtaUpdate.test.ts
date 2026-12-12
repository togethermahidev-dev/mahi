/**
 * The over-the-air update screens: "Downloading update" with its bar, "Applying update" with a
 * spinner, and "Update ready" with only "Restart now". Text colour on the page colour; hidden
 * under the store "Update Mahi" screen; never closable. The component is called straight through
 * src/test/miniReact.ts (no renderer) and its elements read.
 */
jest.mock('react', () => require('../../test/miniReact'));
jest.mock('react/jsx-runtime', () => require('../../test/miniReact'));
jest.mock('react-native', () => ({
  Modal: 'Modal',
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: <T>(s: T) => s },
}));
let mockReduceMotion = false;
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => mockReduceMotion }));
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: { insets: { top: 0, bottom: 34, left: 0, right: 0 } },
}));
jest.mock('@/hooks/useAppTheme', () => ({
  useAppTheme: () => ({ colors: { bg: 'page', text: 'ink' } }),
}));
type View = {
  stage: 'none' | 'downloading' | 'applying' | 'ready';
  readyShown: boolean;
  percent: number;
  restart: jest.Mock;
  onScreenShown: jest.Mock;
};
let mockView: View;
const mockUseOta = jest.fn((_gate?: unknown): View => mockView);
jest.mock('@/hooks/useOtaUpdate', () => ({ useOtaUpdate: (g: unknown) => mockUseOta(g) }));
const mockReport = jest.fn();
jest.mock('@/lib/sentry', () => ({ reportError: (...a: unknown[]) => mockReport(...a) }));

import OtaUpdate, { UpdateScreenBoundary } from '../OtaUpdate';
import { findAll, renderHook, textOf, type Element } from '@/test/miniReact';
import type { AppGate } from '@/lib/versionGate';

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Infinity as 1).filter(Boolean));

function draw(props: { gate?: AppGate | null; blocked?: boolean } = {}) {
  const { result } = renderHook(() =>
    OtaUpdate({ gate: props.gate ?? null, blocked: props.blocked ?? false })
  );
  const tree = result.current;
  const byId = (id: string): Element => {
    const [el] = findAll(tree, (e) => e.props.testID === id);
    if (!el) throw new Error(`no ${id}`);
    return el;
  };
  const texts = findAll(tree, (e) => e.type === 'Text').map(textOf);
  return { tree, byId, texts, shown: (id: string) => byId(id).props.visible };
}

beforeEach(() => {
  mockReduceMotion = false;
  mockView = {
    stage: 'none',
    readyShown: false,
    percent: 0,
    restart: jest.fn(),
    onScreenShown: jest.fn(),
  };
  mockUseOta.mockClear();
});

describe('OtaUpdate', () => {
  // Both Modals are always in the tree; what shows is each one's `visible`.
  it('shows nothing when there is no update', () => {
    const view = draw();
    expect(view.shown('update-screen-modal')).toBe(false);
    expect(view.shown('update-ready-modal')).toBe(false);
  });

  it('hands the server gate to the hook (server-required updates)', () => {
    const gate = { enabled: true, min_update: 5, min_update_version: '1.0.0' } as AppGate;
    draw({ gate });
    expect(mockUseOta).toHaveBeenCalledWith(gate);
  });

  it('"Downloading update" with its words and a bar at the real progress', () => {
    mockView.stage = 'downloading';
    mockView.percent = 62;
    const view = draw();
    expect(view.shown('update-screen-modal')).toBe(true);
    expect(view.texts).toEqual(
      expect.arrayContaining([
        'Downloading update',
        'Hang on while Mahi gets the latest version.',
        'Downloading update… 62%',
      ])
    );
    expect(flat(view.byId('update-progress-fill').props.style).width).toBe('62%');
    const bar = view.byId('update-progress').props;
    expect(bar.accessibilityRole).toBe('progressbar');
    expect(bar.accessibilityValue).toEqual({ min: 0, max: 100, now: 62 });
  });

  it('in the theme’s text colour on its page colour (black and white, no greys)', () => {
    mockView.stage = 'downloading';
    const view = draw();
    expect(flat(view.byId('update-screen').props.style).backgroundColor).toBe('page');
    const [title] = findAll(view.tree, (e) => e.type === 'Text' && textOf(e) === 'Downloading update');
    expect(flat(title.props.style).color).toBe('ink');
    expect(title.props.accessibilityRole).toBe('header');
    expect(flat(view.byId('update-progress-fill').props.style).backgroundColor).toBe('ink');
  });

  it('"Applying update" with a spinner, and tells the hook when it is on show', () => {
    mockView.stage = 'applying';
    const view = draw();
    expect(view.texts).toEqual(
      expect.arrayContaining(['Applying update', 'Almost done. Mahi will restart in a moment.'])
    );
    expect(view.byId('update-applying-spinner')).toBeTruthy();
    (view.byId('update-screen-modal').props.onShow as () => void)();
    expect(mockView.onScreenShown).toHaveBeenCalled();
  });

  it('the full screen cannot be closed (Android back does nothing)', () => {
    mockView.stage = 'downloading';
    const view = draw();
    (view.byId('update-screen-modal').props.onRequestClose as () => void)();
    expect(view.shown('update-screen-modal')).toBe(true);
    expect(mockView.restart).not.toHaveBeenCalled();
  });

  it('"Update ready" only once the hook says it may show, with only "Restart now"', () => {
    mockView.stage = 'ready';
    expect(draw().shown('update-ready-modal')).toBe(false);
    mockView.readyShown = true;
    const view = draw();
    expect(view.shown('update-ready-modal')).toBe(true);
    expect(view.shown('update-screen-modal')).toBe(false);
    expect(view.texts).toContain('Update ready');
    expect(view.texts).not.toContain('Later');
    expect(findAll(view.tree, (e) => e.type === 'Pressable')).toHaveLength(1);
    const button = view.byId('update-ready-restart');
    expect(button.props.accessibilityLabel).toBe('Restart now');
    (button.props.onPress as () => void)();
    expect(mockView.restart).toHaveBeenCalledTimes(1);
  });

  it('stays out of the way of the store "Update Mahi" screen', () => {
    mockView.stage = 'downloading';
    expect(draw({ blocked: true }).shown('update-screen-modal')).toBe(false);
    mockView.stage = 'ready';
    mockView.readyShown = true;
    expect(draw({ blocked: true }).shown('update-ready-modal')).toBe(false);
  });

  it('respects Reduce Motion: no fade or slide', () => {
    mockReduceMotion = true;
    const view = draw();
    expect(view.byId('update-screen-modal').props.animationType).toBe('none');
    expect(view.byId('update-ready-modal').props.animationType).toBe('fade');
  });
});

describe('UpdateScreenBoundary', () => {
  it('a fault inside the update screens shows nothing (reported), never a crash', () => {
    expect(UpdateScreenBoundary.getDerivedStateFromError()).toEqual({ failed: true });
    const boundary = new UpdateScreenBoundary({ children: 'screens' });
    expect(boundary.render()).toBe('screens');
    boundary.state = { failed: true };
    expect(boundary.render()).toBeNull();
    boundary.componentDidCatch(new Error('boom'));
    expect(mockReport).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ flow: 'updates' })
    );
  });
});
