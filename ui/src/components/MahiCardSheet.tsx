/**
 * Your Mahi card in a short sheet, from the invite button on your profile (owner, 2026-12-13: "the
 * profiles share card with the copy link working too as their mahi invite like how bump has"): the
 * card with your invite QR, then Share and Copy link. Mount it only while it is open: each open
 * reads your invite link fresh (src/hooks/useCardInvite.ts).
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import KeyboardInset from '@/components/KeyboardInset';
import MahiCard, { MahiCardActions } from '@/components/MahiCard';
import ShortSheet from '@/components/ShortSheet';
import { useCardInvite } from '@/hooks/useCardInvite';
import { themeColors } from '@/lib/themeColors';
import { useUserStore } from '@/store/userStore';
import { GLYPH, TYPOGRAPHY } from '@/constants/typography';
import { ALPHA, OFFSET, RADIUS, SIZE, SPACE } from '@/constants/tokens';

export default function MahiCardSheet({
  dark,
  onClose,
}: {
  dark: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { bg, text, muted } = themeColors(dark);
  const profile = useUserStore((s) => s.profile);
  const invite = useCardInvite();

  return (
    <ShortSheet dark={dark} native closeLabel="Close your Mahi card" onDismiss={onClose}>
      {(close, sheet) => (
        <View style={[styles.card, { backgroundColor: bg }]} accessibilityViewIsModal>
          <View style={styles.header}>
            <View style={styles.headerSide} />
            <Text
              style={[styles.title, { color: text }]}
              numberOfLines={1}
              accessibilityRole="header"
            >
              Your Mahi card
            </Text>
            <Pressable
              style={({ pressed }) => [styles.headerSide, pressed && styles.pressed]}
              onPress={() => close()}
              hitSlop={OFFSET.o8}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Text style={[styles.closeText, { color: muted }]}>×</Text>
            </Pressable>
          </View>
          <Text style={[styles.line, { color: muted }]}>
            Friends scan it, or tap your link, to join you on Mahi.
          </Text>
          <View style={styles.body}>
            <MahiCard
              url={invite.url}
              firstName={profile?.first_name ?? null}
              username={profile?.username ?? null}
              failed={invite.failed}
              onRetry={invite.retry}
            />
            <MahiCardActions link={invite.link} dark={dark} />
          </View>
          {/* The phone's own sheet keeps its own strip for the home bar. */}
          <View style={{ height: sheet.native ? SPACE.s16 : insets.bottom + SPACE.s16 }} />
          <KeyboardInset />
        </View>
      )}
    </ShortSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    borderTopLeftRadius: RADIUS.r24,
    borderTopRightRadius: RADIUS.r24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.s16,
    paddingTop: SPACE.s16,
    paddingBottom: SPACE.s8,
  },
  headerSide: {
    width: SIZE.z36,
    height: SIZE.z36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...TYPOGRAPHY.sheetTitle, flex: 1, textAlign: 'center' },
  closeText: { ...GLYPH.icon },
  pressed: { opacity: ALPHA.a70 },
  line: {
    ...TYPOGRAPHY.bodyMedium,
    textAlign: 'center',
    paddingHorizontal: SPACE.s24,
  },
  body: {
    alignItems: 'center',
    gap: SPACE.s24,
    paddingTop: SPACE.s24,
    paddingHorizontal: SPACE.s16,
  },
});
