import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { currentBox, sanitiseOtp } from '@/lib/otpCode';
import { TYPOGRAPHY } from '@/constants/typography';
import { COLORS, ALPHA, BORDER_WIDTH, RADIUS, SIZE, SPACE } from '@/constants/tokens';

interface Props {
  value: string;
  onChange: (code: string) => void;
  /** Called once all digits are in (typed, pasted or autofilled from the email). */
  onComplete?: (code: string) => void;
  length: number;
  textColor: string;
  /** The boxes' fill; in the `bare` look, the line under an empty digit. */
  boxColor: string;
  autoFocus?: boolean;
  /**
   * Sign-up's look (owner, 2026-12-13: "the field is not boxes"): big digits on the page, each over
   * a line; the next one to type has the accent line.
   */
  bare?: boolean;
}

/**
 * The one code field, for sign-up and a password reset: one real field (iOS offers the emailed
 * code above the keyboard); the boxes are drawn from its value and the field lies all but
 * invisibly on top of them, so long-press pastes.
 *
 * A tap anywhere on the boxes selects the field again (owner, 2026-10-12: "if you tap off it
 * just doesn't allow the user to tap back"). The phone passes over a view as faint as the field
 * was, so the boxes take the tap themselves and the field is a little less faint. The selected
 * box has the accent border and, while empty, a text cursor.
 */
const OtpCodeInput = forwardRef<TextInputInstance, Props>(function OtpCodeInput(
  { value, onChange, onComplete, length, textColor, boxColor, autoFocus, bare },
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
            <View
              key={i}
              style={
                bare
                  ? [
                      styles.slot,
                      {
                        borderBottomColor: selected
                          ? COLORS.accent
                          : digit
                            ? textColor
                            : boxColor,
                      },
                    ]
                  : [
                      styles.box,
                      {
                        backgroundColor: boxColor,
                        borderColor: selected ? COLORS.accent : digit ? textColor : 'transparent',
                        borderWidth: selected ? BORDER_WIDTH.w2 : BORDER_WIDTH.w1_5,
                      },
                    ]
              }
            >
              {selected && !digit ? (
                <View style={[styles.cursor, { backgroundColor: textColor }]} />
              ) : (
                <Text style={[bare ? styles.bareDigit : styles.digit, { color: textColor }]}>
                  {digit}
                </Text>
              )}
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

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.s8, justifyContent: 'center' },
  box: {
    width: SIZE.z46,
    height: SIZE.z60,
    borderRadius: RADIUS.r12,
    borderWidth: BORDER_WIDTH.w1_5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { ...TYPOGRAPHY.h1 },
  // The bare look: no fill, no outline, a line under each digit.
  slot: {
    width: SIZE.z44,
    height: SIZE.z60,
    borderBottomWidth: BORDER_WIDTH.w2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bareDigit: { ...TYPOGRAPHY.display },
  // The selected, empty box's text cursor.
  cursor: { width: BORDER_WIDTH.w2, height: SIZE.z24, borderRadius: RADIUS.pill },
  // Faint, not gone: the phone still offers the emailed code and a long-press still pastes. Its
  // own text is see-through, so only the boxes show the digits.
  input: { ...StyleSheet.absoluteFill, opacity: ALPHA.a04, color: 'transparent' },
});
