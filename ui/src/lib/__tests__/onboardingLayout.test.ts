/**
 * The onboarding Live Activity's layout (src/widgets/liveTagWidgets.tsx), drawn here with plain
 * stand-ins for Apple's views: what the lock-screen card and the Dynamic Island show (owner,
 * 2026-12-13, from Bump's own screenshots), with Apple's own views and font only.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('react', () => require('../../test/miniReact'));
jest.mock('react/jsx-runtime', () => require('../../test/miniReact'));
jest.mock('@expo/ui/swift-ui', () => {
  const names = ['HStack', 'VStack', 'ZStack', 'Text', 'Image', 'Spacer', 'ProgressView'];
  return Object.fromEntries(names.map((n) => [n, n]));
});
jest.mock('@expo/ui/swift-ui/modifiers', () => {
  const names = [
    'accessibilityHidden',
    'activityBackgroundTint',
    'background',
    'clipShape',
    'contentTransition',
    'containerBackground',
    'font',
    'foregroundStyle',
    'frame',
    'lineLimit',
    'monospacedDigit',
    'multilineTextAlignment',
    'padding',
    'progressViewStyle',
    'resizable',
    'tint',
    'widgetURL',
  ];
  return Object.fromEntries(names.map((n) => [n, (...args: unknown[]) => ({ $type: n, args })]));
});
jest.mock('expo-widgets', () => ({
  createLiveActivity: (name: string, layout: unknown) => ({ name, layout }),
  createWidget: (name: string, layout: unknown) => ({ name, layout }),
  widgetsDirectory: 'file:///group/ExpoWidgets/',
}));

import { findAll, textOf, type Element } from '@/test/miniReact';
import {
  onboardingActivityProps,
  type OnboardingActivityProps,
  type OnboardingStage,
} from '../onboardingActivity';
import type { LiveActivityLayout } from 'expo-widgets';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const widgets = require('../../widgets/liveTagWidgets') as {
  onboardingActivity: {
    name: string;
    layout: (
      p: OnboardingActivityProps,
      e: { colorScheme: string; isStale?: boolean }
    ) => LiveActivityLayout;
  };
  tagActivity: { name: string };
};

const LOGO = 'file:///group/ExpoWidgets/mahi-logo.png';
const now = Date.UTC(2026, 11, 13, 9, 16);
const draw = (logo: string | null, isStale = false, stage: OnboardingStage = 'birthday') => {
  const props = onboardingActivityProps(stage, false, now, logo);
  return {
    props,
    layout: widgets.onboardingActivity.layout(props, { colorScheme: 'light', isStale }),
  };
};

const of = (type: string) => (node: unknown) => findAll(node, (el) => el.type === type);
const logos = (node: unknown) => of('Image')(node).filter((el) => el.props.uiImage === LOGO);
const symbols = (name: string) => (node: unknown) =>
  of('Image')(node).filter((el) => el.props.systemName === name);
const hourglasses = symbols('hourglass');
const timers = (node: unknown) => of('Text')(node).filter((el) => el.props.timerInterval);
const bars = of('ProgressView');
const modifiers = (el: Element) =>
  (el.props.modifiers as { $type: string; args: unknown[] }[] | undefined) ?? [];

describe('the onboarding Live Activity on the lock screen', () => {
  it('shows the logo, the hourglass and countdown, the line, and the bar', () => {
    const { props, layout } = draw(LOGO);
    const card = layout.banner;
    expect(logos(card)).toHaveLength(1);
    expect(hourglasses(card)).toHaveLength(1);
    const [timer] = timers(card);
    expect(timer.props).toMatchObject({
      timerInterval: { lower: new Date(props.start), upper: new Date(props.endsAt) },
      countsDown: true,
    });
    expect(textOf(card)).toContain(props.line);
    const [bar] = bars(card);
    expect(bar.props.value).toBe(props.progress);
    expect(modifiers(bar).find((m) => m.$type === 'progressViewStyle')?.args).toEqual(['linear']);
  });

  it('draws the logo round from the saved file', () => {
    const [logo] = logos(draw(LOGO).layout.banner);
    expect(modifiers(logo).map((m) => m.$type)).toEqual(
      expect.arrayContaining(['resizable', 'frame', 'clipShape'])
    );
    expect(modifiers(logo).find((m) => m.$type === 'clipShape')?.args).toEqual(['circle']);
  });

  it('keeps the line once the hour is up (no alarm)', () => {
    const { props, layout } = draw(LOGO, true);
    expect(textOf(layout.banner)).toContain(props.line);
  });
});

describe('the onboarding Live Activity in the Dynamic Island', () => {
  it('compact: the logo on the left, only the hourglass on the right; minimal: the logo', () => {
    const { layout } = draw(LOGO);
    expect(logos(layout.compactLeading)).toHaveLength(1);
    expect(hourglasses(layout.compactTrailing)).toHaveLength(1);
    expect(of('Text')(layout.compactTrailing)).toEqual([]);
    expect(logos(layout.minimal)).toHaveLength(1);
  });

  it('expanded: the logo, the line, the countdown and the bar', () => {
    const { props, layout } = draw(LOGO);
    const all = [
      layout.expandedLeading,
      layout.expandedCenter,
      layout.expandedTrailing,
      layout.expandedBottom,
    ];
    expect(logos(all)).toHaveLength(1);
    expect(textOf(all)).toContain(props.line);
    expect(timers(all)).toHaveLength(1);
    expect(bars(all)).toHaveLength(1);
  });
});

// Owner, 2026-12-13: like Bump's friends step, the picture and the island's symbol follow the step.
describe('each setup step’s own picture', () => {
  it('the island swaps the hourglass for the step’s symbol, with Apple’s replace animation', () => {
    const { props, layout } = draw(LOGO, false, 'mates');
    expect(props.symbol).toBe('person.badge.plus');
    expect(hourglasses(layout.compactTrailing)).toEqual([]);
    const [mark] = symbols(props.symbol)(layout.compactTrailing);
    expect(mark).toBeDefined();
    expect(symbols(props.symbol)(layout.expandedTrailing)).toHaveLength(1);
    expect(modifiers(mark).find((m) => m.$type === 'contentTransition')?.args).toEqual([
      'symbolEffect',
      { symbolEffect: { effect: 'replace', direction: 'downUp' } },
    ]);
  });

  it('the lock screen shows a picture banner: the headline, the step’s art and the logo, on black with a Mahi-blue glow', () => {
    const { props, layout } = draw(LOGO, false, 'mates');
    const banner = layout.banner;
    expect(textOf(banner)).toContain('Where are your mates?');
    expect(logos(banner)).toHaveLength(1);
    const [art] = symbols('person.3.fill')(banner);
    expect(art).toBeDefined();
    expect(art.props.color).toBe(props.look.sceneArt);
    expect(modifiers(art).find((m) => m.$type === 'accessibilityHidden')?.args).toEqual([true]);
    const all = findAll(banner, () => true).flatMap(modifiers);
    expect(all.find((m) => m.$type === 'activityBackgroundTint')?.args).toEqual([
      props.look.sceneBg,
    ]);
    const glow = all.find((m) => m.$type === 'background')?.args[0] as {
      type: string;
      colors: string[];
    };
    expect(glow).toMatchObject({ type: 'radialGradient', colors: props.look.sceneGlow });
  });

  it('the picture banner is the picture only, like Bump’s: no hourglass, countdown or bar on it', () => {
    const { layout } = draw(LOGO, false, 'mates');
    expect(hourglasses(layout.banner)).toEqual([]);
    expect(timers(layout.banner)).toEqual([]);
    expect(bars(layout.banner)).toEqual([]);
  });

  it('the island still shows the countdown, the line and the bar when opened', () => {
    const { props, layout } = draw(LOGO, false, 'mates');
    const all = [layout.expandedLeading, layout.expandedTrailing, layout.expandedBottom];
    expect(timers(all)).toHaveLength(1);
    expect(textOf(all)).toContain(props.line);
    expect(bars(all)).toHaveLength(1);
  });

  it('a sign-up screen keeps the hourglass, also with the replace animation, so the swap animates', () => {
    const { layout } = draw(LOGO);
    const [mark] = hourglasses(layout.compactTrailing);
    expect(modifiers(mark).map((m) => m.$type)).toContain('contentTransition');
  });

  it('draws the picture without a stand-in before the logo is saved', () => {
    const { layout } = draw(null, false, 'share');
    expect(textOf(layout.banner)).toContain('Where are your mates?');
    expect(of('Image')(layout.banner).filter((el) => el.props.uiImage)).toEqual([]);
  });
});

describe('before the logo is saved', () => {
  it('leaves its spot empty: no drawn stand-in, everything else as usual', () => {
    const { props, layout } = draw(null);
    expect(layout.compactLeading ?? null).toBeNull();
    expect(layout.minimal ?? null).toBeNull();
    expect(layout.expandedLeading ?? null).toBeNull();
    expect(of('Image')(layout.banner).filter((el) => el.props.uiImage)).toEqual([]);
    expect(hourglasses(layout.compactTrailing)).toHaveLength(1);
    expect(timers(layout.banner)).toHaveLength(1);
    expect(textOf(layout.banner)).toContain(props.line);
    expect(bars(layout.banner)).toHaveLength(1);
  });
});

describe('Apple-made only', () => {
  it('draws nothing by hand: no shapes or layers standing in for a bar, a mark or a logo', () => {
    const sections = [draw(null), draw(LOGO, false, 'mates')].flatMap(({ layout }) =>
      Object.values(layout)
    );
    expect(of('ZStack')(sections)).toEqual([]);
    const shapes = findAll(sections, (el) =>
      ['Rectangle', 'Capsule', 'Circle', 'RoundedRectangle'].includes(el.type as string)
    );
    expect(shapes).toEqual([]);
  });

  it('sets no font family in any widget layout: Apple’s system font throughout', () => {
    const source = readFileSync(
      join(__dirname, '..', '..', 'widgets', 'liveTagWidgets.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/\bfamily\b/);
    const { layout } = draw(LOGO);
    const fonts = findAll(Object.values(layout), () => true)
      .flatMap(modifiers)
      .filter((m) => m.$type === 'font');
    expect(fonts.length).toBeGreaterThan(0);
    for (const f of fonts) expect(f.args[0]).not.toHaveProperty('family');
  });

  it('is its own kind of Live Activity, apart from the tag one', () => {
    expect(widgets.onboardingActivity.name).toBe('MahiOnboardingActivity');
    expect(widgets.onboardingActivity.name).not.toBe(widgets.tagActivity.name);
  });
});
