/**
 * A button drawn by the phone (owner, 2026-12-13: "anything native is better to add in rather than
 * hardcode"): Apple's SwiftUI button on an iPhone (a capsule, with its SF Symbol), Material 3's on
 * Android, both in Montserrat. A build without the native controls (OTA updates reach older builds)
 * gets our own pill instead, the same in both looks.
 * - `prominent`: filled with the ink colour, words in the page colour (the main action).
 * - otherwise: the ink colour on a pale fill (iPhone) or an outline (Android).
 */
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { loadCompose, loadSwiftUI } from '@/lib/expoUiModule';
import { SF_SYMBOLS } from '@/lib/sfSymbols';
import InviteChannelIcon from '@/components/InviteChannelIcon';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  ALPHA,
  BORDER_WIDTH,
  COLORS,
  ICON_SIZE,
  RADIUS,
  SIZE,
  SPACE,
  composeText,
} from '@/constants/tokens';

interface Props {
  label: string;
  /** The icon beside the words (iPhone, and our own pill): the phone's own where it has one. */
  icon?: 'share' | 'copy' | 'link';
  onPress: () => void;
  dark: boolean;
  prominent?: boolean;
  disabled?: boolean;
}

export default function NativeButton({
  label,
  icon,
  onPress,
  dark,
  prominent = false,
  disabled = false,
}: Props): React.JSX.Element {
  const ink = dark ? COLORS.white : COLORS.inkDeep;
  const page = dark ? COLORS.bgDark : COLORS.white;
  const scheme = dark ? 'dark' : 'light';
  const words = TYPOGRAPHY.button;

  const swift = Platform.OS === 'ios' ? loadSwiftUI() : null;
  if (swift) {
    const { Host, Button } = swift.ui;
    const m = swift.modifiers;
    const symbol = icon ? SF_SYMBOLS[icon] : null;
    return (
      <Host matchContents colorScheme={scheme} ignoreSafeArea="all">
        <Button
          label={label}
          systemImage={symbol ?? undefined}
          onPress={onPress}
          modifiers={[
            m.buttonStyle(prominent ? 'borderedProminent' : 'bordered'),
            m.buttonBorderShape('capsule'),
            m.controlSize('large'),
            m.tint(ink),
            m.foregroundStyle(prominent ? page : ink),
            m.font({ family: words.fontFamily, size: words.fontSize }),
            m.disabled(disabled),
          ]}
        />
      </Host>
    );
  }

  const compose = Platform.OS === 'android' ? loadCompose() : null;
  if (compose) {
    const { Host: MaterialHost, Button, OutlinedButton, Text: MaterialText } = compose.ui;
    const Control = prominent ? Button : OutlinedButton;
    return (
      <MaterialHost matchContents colorScheme={scheme} ignoreSafeAreaKeyboardInsets>
        <Control
          onClick={onPress}
          enabled={!disabled}
          colors={prominent ? { containerColor: ink, contentColor: page } : { contentColor: ink }}
        >
          <MaterialText style={composeText(words)}>{label}</MaterialText>
        </Control>
      </MaterialHost>
    );
  }

  return (
    <Pressable
      style={({ pressed }) => [
        styles.pill,
        prominent ? { backgroundColor: ink } : { borderColor: ink, borderWidth: BORDER_WIDTH.w1_5 },
        (pressed || disabled) && styles.dim,
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      {icon ? (
        <View style={styles.icon}>
          <InviteChannelIcon channel={icon} size={ICON_SIZE.i20} color={prominent ? page : ink} />
        </View>
      ) : null}
      <Text style={[styles.label, { color: prominent ? page : ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: SIZE.z48,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.s20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.s8,
  },
  icon: { width: ICON_SIZE.i20, height: ICON_SIZE.i20 },
  label: { ...TYPOGRAPHY.button },
  dim: { opacity: ALPHA.a60 },
});
