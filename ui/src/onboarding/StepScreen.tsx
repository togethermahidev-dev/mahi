/**
 * One Bump-style setup screen (owner, 2026-12-13): the question small and centred near the top,
 * the screen's own content filling the middle, and its buttons at the bottom above the keyboard.
 * Colours and type are the sign-up screens' (CreateAccountSheet), so the two read as one flow.
 * OnboardingFlow plays the screen-to-screen motion (onboarding/motion.ts) around it.
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated from 'react-native-reanimated';
import KeyboardInset from '@/components/KeyboardInset';
import { TYPOGRAPHY } from '@/constants/typography';
import { ALPHA, COLORS, RADIUS, SIZE, SPACE } from '@/constants/tokens';
import { useAppTheme } from '@/hooks/useAppTheme';
import { buttonEntering } from './motion';

/** The screen's colours: the sign-up screens' white (or dark) page and ink. */
export function useStepColours(): { bg: string; text: string } {
  const { dark } = useAppTheme();
  return {
    bg: dark ? COLORS.bgDark : COLORS.white,
    text: dark ? COLORS.white : COLORS.inkDeep,
  };
}

interface Props {
  question?: string;
  children?: React.ReactNode;
  /** Buttons at the bottom (StepButton, TextButton…). */
  footer?: React.ReactNode;
}

export default function StepScreen({ question, children, footer }: Props): React.JSX.Element {
  const { bg, text } = useStepColours();
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: bg }]} edges={['top', 'bottom']}>
      {question ? (
        <Text style={[styles.question, { color: text }]} accessibilityRole="header">
          {question}
        </Text>
      ) : null}
      <View style={styles.body}>{children}</View>
      {footer ? (
        <Reanimated.View entering={buttonEntering} style={styles.footer}>
          {footer}
        </Reanimated.View>
      ) : null}
      <KeyboardInset />
    </SafeAreaView>
  );
}

/** The big round button, the same as the sign-up screens' Next. */
export function StepButton({
  label,
  onPress,
  loading = false,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
}): React.JSX.Element {
  const { bg, text } = useStepColours();
  return (
    <Pressable
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: text, opacity: loading ? ALPHA.a60 : 1 },
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityState={{ disabled: loading, busy: loading }}
    >
      {loading ? (
        <ActivityIndicator color={bg} />
      ) : (
        <Text style={[styles.buttonLabel, { color: bg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** A quiet text button under the main one ("Continue without sharing"). */
export function TextButton({ label, onPress }: { label: string; onPress: () => void }): React.JSX.Element {
  const { text } = useStepColours();
  return (
    <Pressable
      style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Text style={[styles.textButtonLabel, { color: text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  question: {
    ...TYPOGRAPHY.h3,
    textAlign: 'center',
    paddingHorizontal: SPACE.s20,
    paddingTop: SPACE.s24,
  },
  body: { flex: 1, justifyContent: 'center' },
  footer: { paddingHorizontal: SPACE.s20, paddingBottom: SPACE.s8, gap: SPACE.s12 },
  button: {
    minHeight: SIZE.z56,
    borderRadius: RADIUS.r50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: { ...TYPOGRAPHY.authButton },
  textButton: { alignSelf: 'center', paddingVertical: SPACE.s8 },
  textButtonLabel: { ...TYPOGRAPHY.bodyStrong, textAlign: 'center' },
  pressed: { opacity: ALPHA.a80 },
});
