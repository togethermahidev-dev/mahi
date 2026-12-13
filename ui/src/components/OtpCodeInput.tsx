import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import Reanimated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { currentBox, sanitiseOtp } from '@/lib/otpCode';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  BORDER_WIDTH,
  MOTION,
  RADIUS,
  SIGN_UP_TILES,
  SIZE,
  withAlpha,
} from '@/constants/tokens';

const M = MOTION.onboarding;

/** A typed digit's tile drops into its box, like Bump's. */
const tileEntering = FadeInDown.springify()
  .damping(M.pop.damping)
  .stiffness(M.pop.stiffness)
  .mass(M.pop.mass)
  .withInitialValues({ opacity: 0, transform: [{ translateY: M.tileDropY }] })
  .reduceMotion(ReduceMotion.System);

interface Props {
  value: string;
  onChange: (code: string) => void;
  /** Called once all digits are in (typed, pasted or filled in from the email). */
  onComplete?: (code: string) => void;
  length: number;
  /** The page's ink: the empty boxes' outline and the cursor. */
  textColor: string;
  autoFocus?: boolean;
}

/**
 * The one code field, for sign-up and log-in, like Bump's (owner, 2026-12-13): a row of boxes;
 * each typed, pasted or filled-in digit becomes a solid Mahi-blue tile that drops into its box.
 * One real field (iPhone offers the emailed code from Mail above the keyboard; a paste fills every
 * box); the boxes are drawn from its value and the field lies all but invisibly on top of them, so
 * long-press pastes.
 *
 * A tap anywhere on the boxes selects the field again (owner, 2026-10-12: "if you tap off it
 * just doesn't allow the user to tap back"). The phone passes over a view as faint as the field
 * was, so the boxes take the tap themselves and the field is a little less faint. The selected
 * box has the accent outline and, while empty, a text cursor.
 */
const OtpCodeInput = forwardRef<TextInputInstance, Props>(function OtpCodeInput(
  { value, onChange, onComplete, length, textColor, autoFocus },
  ref
) {
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInputInstance>(null);
  useImperativeHandle(ref, () => input.current as TextInputInstance, []);

  const handleChange = (raw: string) => {
    const code = sanitiseOtp(raw, length);
    onChange(code);
    if (code.length === length) onComplete?.(code);
  };

  const current = currentBox({ typed: value.length, length, focused });
  // An empty box: the page's ink, faint.
  const outline = { borderColor: withAlpha(textColor, ALPHA.a25) };

  return (
    <Pressable onPress={() => input.current?.focus()} accessible={false}>
      <View
        style={styles.row}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length }, (_, i) => {
          const digit = value[i] ?? '';
          const selected = i === current;
          return (
            <View key={i} style={[styles.box, selected ? styles.selected : outline]}>
              {digit ? (
                <Reanimated.View
                  key={digit}
                  entering={tileEntering}
                  style={[StyleSheet.absoluteFill, styles.tile]}
                >
                  <Text style={styles.digit}>{digit}</Text>
                </Reanimated.View>
              ) : selected ? (
                <View style={[styles.cursor, { backgroundColor: textColor }]} />
              ) : null}
            </View>
          );
        })}
      </View>
      <TextInput
        ref={input}
        style={styles.input}
        value={value}
        onChangeText={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={length}
        caretHidden
        autoFocus={autoFocus}
        accessibilityLabel="Code from the email"
      />
    </Pressable>
  );
});

export default OtpCodeInput;

const T = SIGN_UP_TILES;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: T.digitGap, justifyContent: 'center' },
  box: {
    width: T.digitWidth,
    height: T.digitHeight,
    borderRadius: T.digitRadius,
    borderWidth: BORDER_WIDTH.w1_5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { borderColor: COLORS.accent, borderWidth: BORDER_WIDTH.w2 },
  // A typed digit: a solid Mahi-blue tile over the box, its digit in the ink that reads on it.
  tile: {
    borderRadius: T.digitRadius,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { ...TYPOGRAPHY.display, color: COLORS.offBlack },
  // The selected, empty box's text cursor.
  cursor: { width: BORDER_WIDTH.w2, height: SIZE.z24, borderRadius: RADIUS.pill },
  // Faint, not gone: the phone still offers the emailed code and a long-press still pastes. Its
  // own text is see-through, so only the boxes show the digits.
  input: { ...StyleSheet.absoluteFill, opacity: ALPHA.a04, color: 'transparent' },
});
