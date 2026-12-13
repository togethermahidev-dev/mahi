/**
 * The share-link screen, "Bring your mates, hold them accountable" (owner, 2026-12-13, Bump's
 * flow): an envelope in a Mahi-blue tile with a red dot drops in, turns into the preview your
 * mates will see in a chat (togethermahi.com), then the phone's share sheet opens by itself with a
 * line and your invite link. Once it closes, your link stays on screen as a blue pill that opens
 * the sheet again, with Copy link beside it. "Continue without sharing" becomes Continue once the
 * link went somewhere. Sharing is counted and recorded like every invite (src/lib/inviteAMate.ts).
 *
 * The envelope is the phone's own where the build has it: Apple's envelope with its bounce on
 * iPhone, Material's mail icon on Android, else a drawing.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Reanimated, {
  Extrapolation,
  FadeIn,
  FadeOut,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  ZoomIn,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import InviteChannelIcon from '@/components/InviteChannelIcon';
import NativeButton from '@/components/NativeButton';
import { NativeIcon } from '@/components/ScreenIcons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useCardInvite } from '@/hooks/useCardInvite';
import { canCopyLink } from '@/lib/copyLink';
import { haptic } from '@/lib/haptics';
import { sendMateLinkVia, shareMateLink } from '@/lib/inviteAMate';
import { linkLabel, personalLinkMessage } from '@/lib/inviteLink';
import { SF_SYMBOL_WEIGHT, sfSymbolFor, symbolsAvailable } from '@/lib/sfSymbols';
import { hasNativeSymbols, loadExpoSymbols } from '@/lib/symbolModule';
import { themeColors } from '@/lib/themeColors';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  ALPHA,
  BORDER_WIDTH,
  COLORS,
  ICON_SIZE,
  MOTION,
  RADIUS,
  SETUP_CARD,
  SPACE,
} from '@/constants/tokens';
import StepScreen, { StepButton, TextButton } from '../StepScreen';
import type { SetupStepProps } from '../types';

const M = MOTION.onboarding;
// Plain numbers for the worklets below: a worklet captures numbers, never a token object.
const DROP_Y = SETUP_CARD.dropY;
const DROP_SCALE = SETUP_CARD.dropScale;
const LOGO = require('../../../assets/icon.png');

const previewEntering = ZoomIn.springify()
  .damping(M.pop.damping)
  .stiffness(M.pop.stiffness)
  .mass(M.pop.mass)
  .reduceMotion(ReduceMotion.System);
const tileExiting = FadeOut.reduceMotion(ReduceMotion.System);
const pillEntering = FadeIn.reduceMotion(ReduceMotion.System);

/** The envelope drops in, turns into the link preview, then the link pill shows under it. */
type Phase = 'envelope' | 'preview' | 'pill';

export default function ShareStep({ onDone }: SetupStepProps): React.JSX.Element {
  const { dark } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const { text, muted } = themeColors(dark);
  const invite = useCardInvite();
  const [phase, setPhase] = useState<Phase>('envelope');
  const [shared, setShared] = useState(false);
  const [sharing, setSharing] = useState(false);
  const live = useRef(true);
  const opened = useRef(false);
  useEffect(
    () => () => {
      live.current = false;
    },
    []
  );

  // The tile drops in on the pop spring, then holds before it turns into the preview.
  const drop = useSharedValue(0);
  useEffect(() => {
    drop.set(withSpring(1, { ...M.pop, reduceMotion: ReduceMotion.System }));
    const turn = setTimeout(() => {
      haptic('tick');
      setPhase('preview');
    }, M.heroHoldMs);
    return () => clearTimeout(turn);
  }, [drop]);
  const dropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(drop.value, [0, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(drop.value, [0, 1], [DROP_Y, 0]) },
      { scale: interpolate(drop.value, [0, 1], [DROP_SCALE, 1]) },
    ],
  }));

  /**
   * `auto`: the sheet opened by itself. On Android a dismissed sheet still says it shared, so an
   * auto-opened one there is never counted, recorded or taken as sent.
   */
  const share = async (auto = false) => {
    if (!invite.link || sharing) return;
    setSharing(true);
    const went = await shareMateLink(
      invite.link,
      'setupShare',
      (url) => personalLinkMessage(url, { private: invite.isPrivate, opener: 'hold' }),
      { record: !(auto && Platform.OS === 'android') }
    );
    if (!live.current) return;
    setSharing(false);
    if (went) setShared(true);
    setPhase('pill');
  };

  // The share sheet opens by itself once, a beat after the preview shows (and the link is in).
  const shareRef = useRef(share);
  useEffect(() => {
    shareRef.current = share;
  });
  useEffect(() => {
    if (phase !== 'preview' || opened.current || !invite.link) return;
    opened.current = true;
    const open = setTimeout(() => void shareRef.current(true), SETUP_CARD.shareDelayMs);
    return () => clearTimeout(open);
  }, [phase, invite.link]);
  // The pill row shows once the sheet has closed, or at once when the link couldn't be made.
  const pillShown = phase === 'pill' || (phase === 'preview' && invite.failed);

  const again = () => {
    haptic('selection');
    void share();
  };
  const copy = async () => {
    if (!invite.link) return;
    haptic('selection');
    if (await sendMateLinkVia(invite.link, 'copy')) setShared(true);
  };

  return (
    <StepScreen
      question="Bring your mates, hold them accountable"
      footer={
        shared ? (
          <StepButton label="Continue" onPress={onDone} />
        ) : pillShown ? (
          // As Bump: the way out shows only once the share sheet has closed.
          <TextButton label="Continue without sharing" onPress={onDone} />
        ) : null
      }
    >
      <View style={styles.middle}>
        <View style={styles.stage}>
          {phase === 'envelope' ? (
            <Reanimated.View exiting={tileExiting} style={styles.tileSpot}>
              <Reanimated.View style={dropStyle}>
                <EnvelopeTile
                  size={SETUP_CARD.tile}
                  icon={SETUP_CARD.envelope}
                  dot
                  still={reduceMotion}
                />
              </Reanimated.View>
            </Reanimated.View>
          ) : (
            <Reanimated.View entering={previewEntering}>
              <LinkPreview dark={dark} />
            </Reanimated.View>
          )}
        </View>
        {pillShown ? (
          <Reanimated.View entering={pillEntering} style={styles.pillArea}>
            {invite.url && invite.link ? (
              <>
                <Pressable
                  onPress={again}
                  disabled={sharing}
                  style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Share your link, ${linkLabel(invite.url)}`}
                  accessibilityState={{ busy: sharing }}
                >
                  <Text style={styles.pillText} numberOfLines={1}>
                    {linkLabel(invite.url)}
                  </Text>
                  <InviteChannelIcon channel="share" size={ICON_SIZE.i20} color={COLORS.inkDeep} />
                </Pressable>
                {canCopyLink() ? (
                  <NativeButton
                    label="Copy link"
                    icon="copy"
                    dark={dark}
                    onPress={() => void copy()}
                  />
                ) : null}
              </>
            ) : invite.failed ? (
              <Pressable
                onPress={invite.retry}
                style={({ pressed }) => pressed && styles.pressed}
                accessibilityRole="button"
              >
                <Text style={[styles.retry, { color: text }]}>
                  Couldn’t make your link. Try again
                </Text>
              </Pressable>
            ) : (
              <ActivityIndicator color={muted} accessibilityLabel="Making your link" />
            )}
          </Reanimated.View>
        ) : null}
      </View>
    </StepScreen>
  );
}

/** The Mahi-blue tile with the envelope in it, and the red dot of something waiting. */
function EnvelopeTile({
  size,
  icon,
  dot = false,
  still = true,
}: {
  size: number;
  icon: number;
  dot?: boolean;
  /** No bounce (Reduce Motion, or the small tile in the preview). */
  still?: boolean;
}) {
  return (
    <View style={{ width: size, height: size }}>
      <LinearGradient
        colors={SETUP_CARD.holo}
        start={SETUP_CARD.holoFrom}
        end={SETUP_CARD.holoTo}
        style={[styles.tile, { width: size, height: size }]}
      >
        <Envelope size={icon} bounce={!still} />
      </LinearGradient>
      {dot ? <View style={styles.dot} /> : null}
    </View>
  );
}

/** Apple's envelope (with a bounce as it lands), Material's mail icon, or the drawing. */
function Envelope({ size, bounce }: { size: number; bounce: boolean }) {
  const drawing = <EnvelopeDrawing size={size} color={COLORS.white} />;
  const name = sfSymbolFor('mail', symbolsAvailable(Platform.OS, hasNativeSymbols()));
  const symbols = name ? loadExpoSymbols() : null;
  if (name && symbols) {
    return (
      <symbols.SymbolView
        name={name}
        size={size}
        tintColor={COLORS.white}
        weight={SF_SYMBOL_WEIGHT}
        animationSpec={bounce ? { effect: { type: 'bounce', wholeSymbol: true } } : undefined}
        fallback={drawing}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    );
  }
  return (
    <NativeIcon icon="mail" size={size} color={COLORS.white}>
      {drawing}
    </NativeIcon>
  );
}

function EnvelopeDrawing({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"
        fill={color}
      />
      <Path
        d="M3 7l9 6 9-6"
        stroke={COLORS.accent}
        strokeWidth={BORDER_WIDTH.w2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * What a mate sees in their chat: Mahi's picture, then the app icon, the invite page's title and
 * the site (the real preview: web/app/i/opengraph-image.tsx and its page's words).
 */
function LinkPreview({ dark }: { dark: boolean }) {
  const { bg, text, muted, border } = themeColors(dark);
  return (
    <View
      style={[styles.preview, { backgroundColor: bg, borderColor: border }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Your link's preview: You’re invited to Mahi, togethermahi.com"
    >
      <LinearGradient
        colors={SETUP_CARD.holo}
        start={SETUP_CARD.holoFrom}
        end={SETUP_CARD.holoTo}
        style={styles.previewArt}
      >
        <EnvelopeTile size={SETUP_CARD.previewTile} icon={SETUP_CARD.previewEnvelope} />
      </LinearGradient>
      <View style={styles.previewInfo}>
        <Image source={LOGO} style={styles.previewIcon} accessibilityIgnoresInvertColors />
        <View style={styles.previewWords}>
          <Text style={[styles.previewTitle, { color: text }]} numberOfLines={1}>
            You’re invited to Mahi
          </Text>
          <Text style={[styles.previewSite, { color: muted }]} numberOfLines={1}>
            togethermahi.com
          </Text>
        </View>
        <View style={styles.join}>
          <Text style={styles.joinText}>Join</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { alignItems: 'center', gap: SPACE.s32, paddingHorizontal: SPACE.s20 },
  // Room for the preview, so the envelope and the preview sit in the same spot.
  stage: {
    minHeight: SETUP_CARD.previewArt + SETUP_CARD.previewIcon + SPACE.s32,
    width: SETUP_CARD.preview,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileSpot: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  tile: { borderRadius: RADIUS.r28, alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    top: -SPACE.s4,
    right: -SPACE.s4,
    width: SETUP_CARD.dot,
    height: SETUP_CARD.dot,
    borderRadius: RADIUS.r50,
    backgroundColor: COLORS.danger,
  },
  preview: {
    width: SETUP_CARD.preview,
    borderRadius: RADIUS.r20,
    borderWidth: BORDER_WIDTH.w1,
    overflow: 'hidden',
  },
  previewArt: {
    height: SETUP_CARD.previewArt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s12,
    padding: SPACE.s12,
  },
  previewIcon: {
    width: SETUP_CARD.previewIcon,
    height: SETUP_CARD.previewIcon,
    borderRadius: RADIUS.r8,
  },
  previewWords: { flex: 1 },
  previewTitle: { ...TYPOGRAPHY.bodyStrong },
  previewSite: { ...TYPOGRAPHY.caption },
  join: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s12,
    paddingVertical: SPACE.s4,
  },
  joinText: { ...TYPOGRAPHY.buttonSmall, color: COLORS.inkDeep },
  pillArea: { alignItems: 'center', gap: SPACE.s12 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s8,
    maxWidth: SETUP_CARD.preview,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s16,
    paddingVertical: SPACE.s12,
  },
  pillText: { ...TYPOGRAPHY.bodyStrong, color: COLORS.inkDeep, flexShrink: 1 },
  retry: { ...TYPOGRAPHY.bodyStrong, textAlign: 'center' },
  pressed: { opacity: ALPHA.a70 },
});
