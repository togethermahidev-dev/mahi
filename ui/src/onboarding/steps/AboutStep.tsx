/**
 * The first setup screen, "A bit about you" (owner, 2026-12-13: sign-up as short as Bump's): the
 * display name and phone number (both optional) and the fitness goals (at least one), moved out of
 * sign-up to after the account is made. One screen in the sign-up screens' big-text style; its
 * button saves them to the profile and moves on.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { reportError } from '@/lib/sentry';
import { posthog } from '@/lib/posthog';
import { displayNameProblem } from '@/lib/account';
import { FITNESS_GOALS, aboutChanges, ukLocal } from '@/lib/signUpSteps';
import { useUserStore } from '@/store';
import { stepText } from '@/components/SignInPieces';
import { ChoiceChip } from '@/components/NativeChoice';
import { useAppTheme } from '@/hooks/useAppTheme';
import { themeColors } from '@/lib/themeColors';
import { TYPOGRAPHY } from '@/constants/typography';
import { ALPHA, BORDER_WIDTH, COLORS, RADIUS, SPACE } from '@/constants/tokens';
import StepScreen, { StepButton, useStepColours } from '../StepScreen';
import type { SetupStepProps } from '../types';

export default function AboutStep({ userId, onDone }: SetupStepProps): React.JSX.Element {
  const { dark } = useAppTheme();
  const { bg, text } = useStepColours();
  const { muted } = themeColors(dark);
  const red = dark ? COLORS.dangerSoft : COLORS.dangerDeep;
  const firstName = useUserStore((s) => s.profile?.first_name ?? '');
  const [displayName, setDisplayName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [goals, setGoals] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = (goal: string) => {
    setError('');
    setGoals((g) => (g.includes(goal) ? g.filter((x) => x !== goal) : [...g, goal]));
  };

  const save = async () => {
    if (saving) return;
    const problem =
      displayNameProblem(displayName) ??
      (goals.length === 0 ? 'Select at least one fitness goal.' : null);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setSaving(true);
    const changes = aboutChanges({ displayName, contactNumber, goals });
    const { error: saveError } = await supabase.from('profiles').update(changes).eq('id', userId);
    if (saveError) {
      reportError(saveError, { flow: 'setup', action: 'saveAbout' });
      setError('Couldn’t save that. Check your connection and try again.');
      setSaving(false);
      return;
    }
    // fitness_goals feeds the sign-up dashboards.
    posthog.capture('profile_about_saved', {
      fitness_goals: changes.fitness_goals,
      $set: { fitness_goals: changes.fitness_goals },
    });
    void useUserStore.getState().refresh(userId);
    setSaving(false);
    onDone();
  };

  const field = {
    style: [stepText.field, { color: text }],
    placeholderTextColor: muted,
    selectionColor: COLORS.accent,
    keyboardAppearance: dark ? ('dark' as const) : ('light' as const),
  };

  return (
    <StepScreen
      question="A bit about you"
      footer={<StepButton label="Continue" onPress={() => void save()} loading={saving} />}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        <TextInput
          {...field}
          value={displayName}
          onChangeText={(v) => {
            setDisplayName(v);
            setError('');
          }}
          placeholder={firstName || 'Display name'}
          autoCapitalize="words"
          returnKeyType="done"
          accessibilityLabel="Display name, optional"
        />
        <Text style={[stepText.note, { color: muted }]}>
          Optional. The name on your profile; leave it and your first name shows.
        </Text>
        {/* "+44" stays in front, like Bump's; only the rest is kept (Mahi is UK only, #275). */}
        <TextInput
          {...field}
          value={contactNumber ? `+44 ${contactNumber}` : ''}
          onChangeText={(v) => setContactNumber(ukLocal(v))}
          placeholder="+44 7400 123456"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          accessibilityLabel="Phone number, optional"
        />
        <Text style={[stepText.note, { color: muted }]}>
          Optional. Mates who have it find you; it never shows on your profile.
        </Text>
        <Text style={[styles.label, { color: text }]} accessibilityRole="header">
          Your fitness goals
        </Text>
        <View style={styles.goals}>
          {FITNESS_GOALS.map((g) => {
            const selected = goals.includes(g);
            return (
              <ChoiceChip
                key={g}
                label={g}
                selected={selected}
                onChange={() => toggle(g)}
                dark={dark}
                fg={text}
                bg={bg}
                fallback={
                  <Pressable
                    style={({ pressed }) => [
                      styles.goal,
                      selected
                        ? { backgroundColor: text }
                        : { borderWidth: BORDER_WIDTH.w1_5, borderColor: text },
                      pressed && styles.pressed,
                    ]}
                    onPress={() => toggle(g)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                  >
                    <Text style={[styles.goalText, { color: selected ? bg : text }]}>{g}</Text>
                  </Pressable>
                }
              />
            );
          })}
        </View>
        {error ? (
          <Text style={[stepText.note, { color: red }]} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE.s24, paddingVertical: SPACE.s16, gap: SPACE.s12 },
  label: { ...TYPOGRAPHY.bodyStrong, textAlign: 'center', marginTop: SPACE.s8 },
  goals: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.s10 },
  goal: { borderRadius: RADIUS.r50, paddingHorizontal: SPACE.s18, paddingVertical: SPACE.s12 },
  goalText: { ...TYPOGRAPHY.filterLabel },
  pressed: { opacity: ALPHA.a70 },
});
