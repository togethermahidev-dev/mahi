import React from 'react';
import { Image, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { BORDER_WIDTH, RADIUS } from '@/constants/tokens';
import { TYPOGRAPHY } from '@/constants/typography';
import { avatarInitial } from '@/lib/avatarInitial';

/**
 * Someone's round profile picture, or the first letter of their name in a circle when they have
 * none. Every list, card and chat uses this one piece. It is only the picture: a tap on it belongs
 * to whatever wraps it.
 */
export default function Avatar({
  uri,
  name,
  size,
  color,
  backgroundColor,
  textStyle = TYPOGRAPHY.h4,
  borderColor,
  fallback,
}: {
  /** The photo; without one the letter shows. */
  uri?: string | null;
  /** The name the letter comes from. */
  name?: string | null;
  /** Width and height (a SIZE or other size token). */
  size: number;
  /** The letter's colour. */
  color: string;
  /** The circle behind the letter; none when left out. */
  backgroundColor?: string;
  /** The letter's named style (TYPOGRAPHY); h4 when left out. */
  textStyle?: TextStyle;
  /** A thin ring round the letter's circle, in this colour. */
  borderColor?: string;
  /** Shown in the circle instead of the letter (an icon for someone not on Mahi yet). */
  fallback?: React.ReactNode;
}): React.JSX.Element {
  const circle = { width: size, height: size, borderRadius: RADIUS.pill };
  if (uri) return <Image source={{ uri, cache: 'force-cache' }} style={circle} />;
  return (
    <View
      style={[
        circle,
        styles.centred,
        { backgroundColor },
        borderColor ? { borderColor, borderWidth: BORDER_WIDTH.w1 } : null,
      ]}
    >
      {fallback ?? <Text style={[textStyle, { color }]}>{avatarInitial(name)}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  centred: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
