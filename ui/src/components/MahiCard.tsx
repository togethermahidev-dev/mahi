/**
 * The Mahi card (owner, 2026-12-13: "the profiles share card with the copy link working too as
 * their mahi invite like how bump has"): a Mahi-blue holographic card with a QR code of your mate
 * invite link (Mahi's logo in its middle), your first name and @username. It tilts with the phone
 * and a band of light moves across it; with Reduce Motion it lies still. Shown on the setup's card
 * screen and from the invite button on your profile, each with Share and Copy link
 * (`MahiCardActions`).
 *
 * The QR code is drawn from the qrcode package (phones have no QR view of their own); the plan and
 * the tilt maths are in src/lib/mahiCard.ts.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { DeviceMotion } from 'expo-sensors';
import Svg, { Path, Rect } from 'react-native-svg';
import type { MateInvite } from '@/api/tagSlots';
import NativeButton from '@/components/NativeButton';
import { canCopyLink } from '@/lib/copyLink';
import { haptic } from '@/lib/haptics';
import { sendMateLinkVia, shareMateLink } from '@/lib/inviteAMate';
import { personalLinkMessage } from '@/lib/inviteLink';
import { useUserStore } from '@/store/userStore';
import { themeColors, useAppTheme } from '@/hooks/useAppTheme';
import { cardTilt, followRest, qrPlan, qrShapes, type Attitude } from '@/lib/mahiCard';
import { qrMatrix } from '@/lib/qrMatrix';
import { reportError } from '@/lib/sentry';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  ALPHA,
  COLORS,
  ELEVATION,
  MOTION,
  RADIUS,
  SETUP_CARD,
  SHADOW_BLUR,
  SIZE,
  SPACE,
  withAlpha,
} from '@/constants/tokens';

const LOGO = require('../../assets/icon.png');
const MAX_TILT = MOTION.onboarding.cardTiltDeg;
// Plain values for the worklets below: a worklet captures numbers, never a token object.
const PERSPECTIVE = SETUP_CARD.perspective;
const SHEEN_TRAVEL = SETUP_CARD.sheenTravel;
const SHEEN_TURN = SETUP_CARD.sheenTurn;
const CLEAR = withAlpha(COLORS.white, 0);

interface Props {
  /** The link to draw; null while it is being made (a spinner shows in its place). */
  url: string | null;
  firstName: string | null;
  username: string | null;
  /** The link couldn't be made: say so, with Try again. */
  failed?: boolean;
  onRetry?: () => void;
}

/** How the phone is turned, as the card's turn in degrees (shared values for the card's style). */
function useTilt(enabled: boolean) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let sub: { remove: () => void } | null = null;
    let rest: Attitude | null = null;
    DeviceMotion.isAvailableAsync()
      .then((available) => {
        if (!available || !live) return;
        DeviceMotion.setUpdateInterval(SETUP_CARD.tiltEveryMs);
        sub = DeviceMotion.addListener(({ rotation }) => {
          if (!rotation) return;
          const now = { beta: rotation.beta, gamma: rotation.gamma };
          rest = rest ? followRest(rest, now, SETUP_CARD.tiltFollow) : now;
          const turn = cardTilt(now, rest, MAX_TILT);
          x.value = withSpring(turn.x, SETUP_CARD.tiltSpring);
          y.value = withSpring(turn.y, SETUP_CARD.tiltSpring);
        });
      })
      .catch((err) => reportError(err, { flow: 'invites', action: 'cardTilt', level: 'warning' }));
    return () => {
      live = false;
      sub?.remove();
      x.value = withSpring(0, SETUP_CARD.tiltSpring);
      y.value = withSpring(0, SETUP_CARD.tiltSpring);
    };
  }, [enabled, x, y]);
  return { x, y };
}

export default function MahiCard({
  url,
  firstName,
  username,
  failed,
  onRetry,
}: Props): React.JSX.Element {
  const reduceMotion = useReducedMotion();
  const { dark } = useAppTheme();
  const { muted } = themeColors(dark);
  const { x, y } = useTilt(!reduceMotion);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: PERSPECTIVE },
      { rotateX: `${x.value}deg` },
      { rotateY: `${y.value}deg` },
    ],
  }));
  const sheenStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(y.value, [-MAX_TILT, MAX_TILT], [-SHEEN_TRAVEL, SHEEN_TRAVEL]),
      },
      { rotate: SHEEN_TURN },
    ],
  }));

  const name = firstName?.trim() || null;
  const spoken = `Your Mahi card${name ? `, ${name}` : ''}${username ? `, @${username}` : ''}. Friends scan the code to join you on Mahi.`;

  // With the link failed, the card is not one image, so a screen reader can reach Try again.
  const whole = !(failed && !url);

  return (
    <View style={styles.wrap}>
      <Reanimated.View
        style={[styles.shadow, cardStyle]}
        accessible={whole}
        accessibilityRole={whole ? 'image' : undefined}
        accessibilityLabel={whole ? spoken : undefined}
      >
        <View style={styles.card}>
          <LinearGradient
            colors={SETUP_CARD.holo}
            start={SETUP_CARD.holoFrom}
            end={SETUP_CARD.holoTo}
            style={StyleSheet.absoluteFill}
          />
          {/* The holographic shimmer: soft light running the other way. */}
          <LinearGradient
            colors={[
              withAlpha(COLORS.white, ALPHA.a35),
              CLEAR,
              withAlpha(COLORS.white, ALPHA.a20),
              CLEAR,
            ]}
            start={SETUP_CARD.holoTo}
            end={SETUP_CARD.holoFrom}
            style={StyleSheet.absoluteFill}
          />
          <Reanimated.View style={[styles.sheen, sheenStyle]} pointerEvents="none">
            <LinearGradient
              colors={[CLEAR, withAlpha(COLORS.white, ALPHA.a45), CLEAR]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Reanimated.View>
          <View style={styles.panel}>
            {url ? (
              <QrCode url={url} />
            ) : (
              <View style={[styles.qrBox, styles.centre]}>
                {failed ? (
                  <Pressable
                    onPress={onRetry}
                    accessibilityRole="button"
                    accessibilityLabel="Try again to make your link"
                    style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
                  >
                    <Text style={styles.retryText}>Couldn’t make your link. Try again</Text>
                  </Pressable>
                ) : (
                  <ActivityIndicator color={COLORS.inkDeep} accessibilityLabel="Making your link" />
                )}
              </View>
            )}
          </View>
          <Text style={styles.name} numberOfLines={1}>
            {name ?? ' '}
          </Text>
          <Text style={styles.handle} numberOfLines={1}>
            {username ? `@${username}` : ' '}
          </Text>
        </View>
      </Reanimated.View>
      <Text style={[styles.note, { color: muted }]}>
        Anyone who joins with your link becomes your mate
      </Text>
    </View>
  );
}

/** The code itself: one path of dots, the three corner squares, and the logo in the middle. */
const QrCode = React.memo(function QrCode({ url }: { url: string }) {
  const shapes = useMemo(() => {
    try {
      return qrShapes(
        qrPlan(qrMatrix(url), SETUP_CARD.qrLogoShare),
        SETUP_CARD.qr,
        SETUP_CARD.qrDotShare
      );
    } catch (err) {
      reportError(err, { flow: 'invites', action: 'drawCardCode' });
      return null;
    }
  }, [url]);
  if (!shapes) return <View style={styles.qrBox} />;
  const ink = COLORS.inkDeep;
  const logo = shapes.logo;
  return (
    <View style={styles.qrBox}>
      <Svg width={SETUP_CARD.qr} height={SETUP_CARD.qr}>
        <Path d={shapes.dotsPath} fill={ink} />
        {shapes.finders.map(({ ring, eye }) => (
          <React.Fragment key={`${ring.x}-${ring.y}`}>
            <Rect
              x={ring.x}
              y={ring.y}
              width={ring.size}
              height={ring.size}
              rx={ring.size * SETUP_CARD.finderRound}
              stroke={ink}
              strokeWidth={ring.stroke}
              fill="none"
            />
            <Rect
              x={eye.x}
              y={eye.y}
              width={eye.size}
              height={eye.size}
              rx={eye.size * SETUP_CARD.finderRound}
              fill={ink}
            />
          </React.Fragment>
        ))}
      </Svg>
      <Image
        source={LOGO}
        style={[
          styles.logo,
          {
            left: logo.x,
            top: logo.y,
            width: logo.size,
            height: logo.size,
            borderRadius: logo.size * SETUP_CARD.finderRound,
          },
        ]}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
});

/**
 * Share (the phone's share sheet, with your link and a line) and Copy link (with a toast), drawn
 * by the phone. Both say where the link went for "Your invites" and count it, like every invite.
 * `onShared`: it went somewhere (shared or copied).
 */
export function MahiCardActions({
  link,
  dark,
  onShared,
}: {
  link: MateInvite | null;
  dark: boolean;
  onShared?: () => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const isPrivate = useUserStore((s) => s.profile?.is_private ?? false);
  // Copy link reads "Copied" for a moment: inside a sheet a toast can be drawn under it.
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), SETUP_CARD.copiedMs);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    if (!link || busy) return;
    haptic('selection');
    setBusy(true);
    const went = await shareMateLink(link, 'shareCardInvite', (url) =>
      personalLinkMessage(url, { private: isPrivate, opener: 'join' })
    );
    setBusy(false);
    if (went) onShared?.();
  };
  const copy = async () => {
    if (!link) return;
    haptic('selection');
    if (!(await sendMateLinkVia(link, 'copy'))) return;
    setCopied(true);
    onShared?.();
  };
  return (
    <View style={styles.actions}>
      <NativeButton
        label="Share"
        icon="share"
        prominent
        dark={dark}
        disabled={!link || busy}
        onPress={() => void share()}
      />
      {canCopyLink() ? (
        <NativeButton
          label={copied ? 'Copied' : 'Copy link'}
          icon="copy"
          dark={dark}
          disabled={!link}
          onPress={() => void copy()}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: SPACE.s12 },
  note: { ...TYPOGRAPHY.caption, textAlign: 'center' },
  // The shadow sits on a view of its own: the card clips its gradients to its corners.
  shadow: {
    width: SETUP_CARD.width,
    borderRadius: RADIUS.r28,
    alignSelf: 'center',
    shadowColor: COLORS.black,
    shadowOpacity: ALPHA.a20,
    shadowRadius: SHADOW_BLUR.b12,
    shadowOffset: { width: 0, height: SIZE.z8 },
    elevation: ELEVATION.e8,
  },
  card: {
    borderRadius: RADIUS.r28,
    overflow: 'hidden',
    padding: SPACE.s16,
    alignItems: 'center',
  },
  sheen: {
    position: 'absolute',
    top: -SPACE.s64,
    bottom: -SPACE.s64,
    left: '50%',
    width: SETUP_CARD.sheenWidth,
    marginLeft: -SETUP_CARD.sheenWidth / 2,
  },
  panel: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.r20,
    padding: SPACE.s12,
  },
  qrBox: { width: SETUP_CARD.qr, height: SETUP_CARD.qr },
  centre: { alignItems: 'center', justifyContent: 'center' },
  logo: { position: 'absolute' },
  retry: { padding: SPACE.s16 },
  retryText: { ...TYPOGRAPHY.bodyStrong, color: COLORS.inkDeep, textAlign: 'center' },
  pressed: { opacity: ALPHA.a70 },
  name: { ...TYPOGRAPHY.h2, color: COLORS.inkDeep, marginTop: SPACE.s12, textAlign: 'center' },
  handle: { ...TYPOGRAPHY.bodyMedium, color: COLORS.inkDeep, textAlign: 'center' },
  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: SPACE.s12,
  },
});
