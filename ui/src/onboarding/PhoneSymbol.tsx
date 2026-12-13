/**
 * One of the phone's own icons on the setup screens (owner, 2026-12-13: "anything native is better
 * to add in rather than hardcode"). iPhone: Apple's SF Symbol through SwiftUI (@expo/ui), played
 * with Apple's own symbol effects (bounce, wiggle, and on iOS 26 drawing itself on). Android:
 * Google's Material Symbol from the font the app's other icons use, with the same bounce and
 * wiggle done here (Android has no symbol effects). Which icon is which: src/lib/setupSymbols.ts.
 *
 * Decoration only: hidden from screen readers and takes no touches (the row around it speaks).
 * Reduce Motion: no effect plays and nothing draws on; the icon is simply there.
 * A build without the native pieces (OTA updates reach older builds) shows Apple's icon through
 * expo-symbols, or keeps the space empty.
 */
import React, { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { loadSwiftUI } from '@/lib/expoUiModule';
import { hasFontLoader, loadExpoSymbols, useMaterialFont } from '@/lib/symbolModule';
import { materialAvailable } from '@/lib/sfSymbols';
import { glyphOf, type SetupSymbol } from '@/lib/setupSymbols';
import { MOTION, SETUP_PERMISSIONS as S, materialGlyphStyle } from '@/constants/tokens';

const M = MOTION.onboarding;

export type PhoneSymbolEffect = 'bounce' | 'wiggle';

interface Props {
  symbol: SetupSymbol;
  size: number;
  color: string;
  /** Played once each time `trigger` goes up (0 plays nothing). */
  effect?: PhoneSymbolEffect;
  trigger?: number;
  /** Draws itself on a beat after it appears (iOS 26; the caller moves it in elsewhere). */
  drawOn?: boolean;
}

export default function PhoneSymbol(props: Props): React.JSX.Element {
  const still = useReducedMotion();
  const { symbol, size, color } = props;
  if (Platform.OS === 'ios') {
    const swift = loadSwiftUI();
    if (swift) return <AppleSymbol {...props} swift={swift} still={still} />;
    const symbols = loadExpoSymbols();
    return (
      <Decoration size={size}>
        {symbols ? <symbols.SymbolView name={symbol.ios} size={size} tintColor={color} /> : null}
      </Decoration>
    );
  }
  return <MaterialGlyph {...props} still={still} />;
}

/** Hidden from screen readers, no touches, and always the icon's own size. */
function Decoration({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <View
      style={[styles.box, { width: size, height: size }]}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </View>
  );
}

function AppleSymbol({
  swift,
  symbol,
  size,
  color,
  effect,
  trigger = 0,
  drawOn = false,
  still,
}: Props & { swift: NonNullable<ReturnType<typeof loadSwiftUI>>; still: boolean }) {
  const { Host, Image, useNativeState } = swift.ui;
  const { symbolEffect } = swift.modifiers;
  // Apple's effects watch these: a new number plays the effect once; drawn-off turning false
  // draws the symbol on.
  const played = useNativeState(0);
  const drawnOff = useNativeState(drawOn && !still);

  useEffect(() => {
    if (trigger > 0 && !still) played.set(trigger);
  }, [trigger, still, played]);

  useEffect(() => {
    if (!drawOn || still) return;
    // A beat in (as the dim settles), so Apple has drawn it off before drawing it on.
    const timer = setTimeout(() => drawnOff.set(false), S.dimMs);
    return () => clearTimeout(timer);
    // Once, as it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const modifiers = [];
  if (effect === 'bounce') modifiers.push(symbolEffect({ effect: 'bounce' }, { value: played }));
  if (effect === 'wiggle') modifiers.push(symbolEffect({ effect: 'wiggle' }, { value: played }));
  if (drawOn) modifiers.push(symbolEffect({ effect: 'drawOff' }, { isActive: drawnOff }));

  return (
    <Decoration size={size}>
      <Host matchContents ignoreSafeArea="all">
        <Image systemName={symbol.ios} size={size} color={color} modifiers={modifiers} />
      </Host>
    </Decoration>
  );
}

function MaterialGlyph({
  symbol,
  size,
  color,
  effect,
  trigger = 0,
  still,
}: Props & { still: boolean }) {
  const family = useMaterialFont(materialAvailable(Platform.OS, hasFontLoader()));
  const scale = useSharedValue(1);
  const turn = useSharedValue(0);

  useEffect(() => {
    if (trigger === 0 || still || !effect) return;
    const step = { duration: S.shakeStepMs };
    if (effect === 'bounce') {
      scale.value = withSequence(withTiming(S.bounceScale, step), withSpring(1, M.pop));
    } else {
      turn.value = withSequence(
        withTiming(M.shakeDeg, step),
        withTiming(-M.shakeDeg, step),
        withTiming(M.shakeDeg, step),
        withTiming(0, step)
      );
    }
  }, [trigger, still, effect, scale, turn]);

  const moving = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }, { rotate: `${turn.value}deg` }],
  }));

  return (
    <Decoration size={size}>
      {family ? (
        <Reanimated.View style={moving}>
          <Text allowFontScaling={false} style={[materialGlyphStyle(family, size), { color }]}>
            {glyphOf(symbol)}
          </Text>
        </Reanimated.View>
      ) : null}
    </Decoration>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
});
