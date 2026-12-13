import React, { useCallback, useEffect, useRef } from 'react';
import { ImageBackground, Text, StyleSheet } from 'react-native';
import { VERSION_LINE } from '@/lib/appBuild';
import { TYPOGRAPHY } from '@/constants/typography';
import { COLORS, OFFSET, WAIT } from '@/constants/tokens';

/**
 * The same picture as the phone's own splash (assets/splash.png: the app icon's gradient with its
 * MAHI letters), filling the screen the same way, so the hand-over can't be seen.
 */
const SPLASH = require('../../assets/splash.png');

interface Props {
  /**
   * Called once, when the picture is drawn (so the phone's splash can go without a flash of plain
   * colour), or after WAIT.splashImage if it never reports back.
   */
  onLayout: () => void;
}

export default function SplashScreen({ onLayout }: Props): React.JSX.Element {
  const handedOver = useRef(false);
  const handOver = useCallback(() => {
    if (handedOver.current) return;
    handedOver.current = true;
    onLayout();
  }, [onLayout]);

  useEffect(() => {
    const timer = setTimeout(handOver, WAIT.splashImage);
    return () => clearTimeout(timer);
  }, [handOver]);

  return (
    <ImageBackground
      source={SPLASH}
      resizeMode="cover"
      style={styles.container}
      onLoadEnd={handOver}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Mahi"
    >
      <Text style={styles.version}>{VERSION_LINE}</Text>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', backgroundColor: COLORS.splash },
  version: {
    ...TYPOGRAPHY.caption,
    color: COLORS.white,
    position: 'absolute',
    bottom: OFFSET.o40,
  },
});
