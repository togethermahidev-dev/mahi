import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Linking,
  Platform,
  Animated,
  Alert,
  Dimensions,
  Modal,
  TextInput,
  Pressable,
  FlatList,
  ScrollView,
  AccessibilityInfo,
  BackHandler,
  ActivityIndicator,
  Keyboard,
  useWindowDimensions,
  type ViewInstance,
  type TextInputInstance,
} from 'react-native';
import { GestureDetector, Gesture, GestureHandlerRootView } from 'react-native-gesture-handler';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
  useReducedMotion,
  type SharedValue,
} from 'react-native-reanimated';
import { haptic, hapticSequence, postedMoments } from '@/lib/haptics';
import { Camera, CameraView, useCameraPermissions } from 'expo-camera';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Accelerometer } from 'expo-sensors';
import Svg, { Path } from 'react-native-svg';
import { decode } from 'base64-arraybuffer';
import {
  useAuthStore,
  useUserStore,
  useFeedStore,
  useProfilePostsStore,
  useTagStore,
} from '@/store';
import { useToastStore } from '@/store/toastStore';
import { useCameraRequestStore } from '@/store/cameraRequestStore';
import { deleteSharedFiles } from '@/hooks/useSharedPhotos';
import { sharedPhotoResize, type SharedPhoto } from '@/lib/sharedPhoto';
import { useAppTheme } from '@/hooks/useAppTheme';
import { randomUUID } from 'expo-crypto';
import { track } from '@/lib/analytics';
import {
  createPost,
  getMatesOnClock,
  getTaggableFriends,
  removePostPhotos,
  uploadPostMedia,
  type TaggedUser,
  type FeedPost,
  type TaggableFriend,
  type MateOnClock,
} from '@/api';
import TaggedBubbleStack from '@/components/TaggedBubbleStack';
import OpenTagsBanner from '@/components/OpenTagsBanner';
import Avatar from '@/components/Avatar';
import { CameraIcon, LockIcon, NativeIcon } from '@/components/ScreenIcons';
import {
  mahiPointsWords,
  pointCelebration,
  pointsCount,
  pointsValue,
  postedToast,
  taggedClockLine,
} from '@/lib/mahiPoints';
import { useSecondTick } from '@/hooks/useSecondTick';
import { matesOnClock } from '@/lib/openTagsBanner';
import KeyboardInset from '@/components/KeyboardInset';
import ShortSheet from '@/components/ShortSheet';
import { EmojiKeyboardButton, EmojiPanel, useEmojiKeyboard } from '@/components/EmojiKeyboard';
import { FREE_TEXT_PREDICTION } from '@/lib/emojiKeyboard';
import WorkoutIdeasSheet from '@/components/WorkoutIdeasSheet';
import FlashButton from '@/components/FlashButton';
import { CameraChip, CameraSegments, type CameraSegment } from '@/components/NativeChoice';
import FocusSquare, { FOCUS_SQUARE_SIZE, type FocusTap } from '@/components/FocusSquare';
import CapturePipGuide from '@/components/CapturePipGuide';
import FeedCue, { FEED_CUE_WIDTH } from '@/components/FeedCue';
import PostVideo, { SoundButton } from '@/components/PostVideo';
import TagSlotsSheet from '@/components/TagSlotsSheet';
import MyInvitesSheet from '@/components/MyInvitesSheet';
import FindMatesSheet from '@/components/FindMatesSheet';
import { hasNativeContacts } from '@/lib/contactsModule';
import CountBadge from '@/components/CountBadge';
import { getMyInvites } from '@/api/invites';
import { inviteBadgeCount } from '@/lib/myInvites';
import { getTagSlots } from '@/api/tagSlots';
import { useInviteAMate } from '@/components/ShareSheet';
import {
  HOLD_UP,
  postButtonLabel,
  postRefusal,
  tagScreenWords,
  type ScreenSlot,
} from '@/lib/tagSlots';
import { useOpenTags } from '@/hooks/useOpenTags';
import { useCoachAnchor } from '@/hooks/useCoachMarks';
import { useCoachStore } from '@/store/coachStore';
import { useScreenReader } from '@/hooks/useScreenReader';
import CoachMarkHost from '@/components/CoachMark';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useVideoPosts } from '@/hooks/useVideoPosts';
import { usePageSize, useRailRoom, useTabBarRoom } from '@/hooks/useChrome';
import { cameraLift } from '@/lib/nativeTabs';
import {
  HOLD_TO_RECORD_MS,
  VIDEO_RECORDING,
  discardTitle,
  recordingFailedText,
  TOO_SHORT_SECONDS,
  recordingLabel,
  secondsLeft,
  shutterHint,
  shutterHintKey,
  SHUTTER_HINT_TIMES,
  shutterIntent,
  shutterLabel,
  type MediaType,
  type ShutterPress,
} from '@/lib/videoPosts';
import {
  PHOTO_CAPTURE,
  flashMode,
  focusPoint,
  focusSquareOrigin,
  nextFlash,
  shutterSoundPlan,
  tapFocusAvailable,
  type FlashChoice,
} from '@/lib/cameraCapture';
import { loadAppleExtras } from '@/lib/appleExtrasModule';
import {
  answersATag,
  hasPostedBefore,
  postIsLate,
  postIsQuiet,
  reactivePostingGate,
} from '@/lib/reactivePosting';
import { nudgeLabel } from '@/lib/tagNudge';
import { cantTagReason, maxTagsFor, postTagsRequired } from '@/lib/tagRules';
import {
  captureLabel as captureLabelFor,
  captureStepLabel,
  pipGuide,
  previewPipRestTop,
  type CaptureState,
} from '@/lib/captureGuide';
import { reportError } from '@/lib/sentry';
import { useHoldUpdateWhile } from '@/lib/updateHold';
import { requestLocationPermission, getCurrentLocation } from '@/lib/location';
import { FIELD_TEXT, GLYPH, TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  BLUR_INTENSITY,
  BORDER_WIDTH,
  CAMERA,
  DURATION,
  ELEVATION,
  ICON_SIZE,
  LAYOUT,
  MOTION,
  OFFSET,
  RADIUS,
  SCALE,
  SHADOW_BLUR,
  SIZE,
  SPACE,
  SPRING,
  STROKE,
  SWIPE,
  VIEWER,
  WAIT,
  withAlpha,
} from '@/constants/tokens';
import { themeColors } from '@/lib/themeColors';
import { cameraCornerTop } from '@/lib/pip';
import PointCelebration, { type PointCelebrationContent } from '@/components/PointCelebration';
import { PullHandle, useCameraPull } from '@/components/CameraPull';
import { PressScale } from '@/components/Motion';
import WorkoutRoadmap from '@/components/WorkoutRoadmap';
import type { StepAction } from '@/lib/workoutRoadmap';
import PointFlight, { type Flight } from '@/components/PointFlight';
import RollingNumber from '@/components/RollingNumber';
import AnswerStamp from '@/components/AnswerStamp';
import { answeredStamp } from '@/lib/answerStamp';
import { flightCard, pointMoment, pointsRoll, willFly } from '@/lib/pointMoments';
import { appHeaderHeight, openTagsTop } from '@/lib/pip';
import { feedCueLeft, feedCueShows } from '@/lib/feedCue';
import { findUltraWideLens, lensIds } from '@/lib/cameraLenses';

/**
 * The camera when there's no open tag to answer: says how Mahi works (reactive posting) and what
 * comes next, never a dead end (the refusal toast's words live in postRefusal).
 */
const NO_TAGS_TITLE = 'Waiting for your next tag';
const NO_TAGS_LINE =
  'On Mahi you post when a friend tags you, so you keep each other going. Answer within 60 hours to earn a Mahi point.';
/** The locked camera with no tag, with Find friends under it. */
const QUIET_LINE = 'A friend’s tag unlocks your next workout.';
/** The tags or the feed couldn't be read (no connection). */
const OFFLINE_TITLE = 'Couldn’t reach Mahi';
const OFFLINE_LINE = 'Check your connection. Your tags will show here.';

/** 36-tall pills and buttons reach 44 with 4 above and below (rows sit 12 apart, so no overlap). */
const SLOP_PILL = { top: OFFSET.o4, bottom: OFFSET.o4 };
/** The 28-wide sheet close × reaches 44 all round. */
const SLOP_CLOSE = { top: OFFSET.o8, bottom: OFFSET.o8, left: OFFSET.o8, right: OFFSET.o8 };
/** The 30-tall lens options reach 44 (no side slop: the two options touch). */
const SLOP_LENS = { top: OFFSET.o8, bottom: OFFSET.o6 };

/** The flash setting, kept for this app session only (never saved on the phone). */
let flashThisSession: FlashChoice = 'off';

// ─── Points counter ───────────────────────────────────────────────────────────

/** Top of the top-right corner items (points counter, discard ✕): just below the status bar. */
function topRightY(insetTop: number): number {
  return cameraCornerTop(insetTop);
}

/**
 * Your Mahi points, in the top-right corner of the live camera. `null` until your profile has
 * loaded: a muted dash, never a 0 that then changes. The number lands (zoom + fade) the first
 * time it's known, and pops a little when it goes up; with Reduce Motion it only fades.
 */
function PointsCounter({
  count,
  anchorRef,
}: {
  count: number | null;
  /** Where the points tip points (one-time tip). */
  anchorRef?: React.Ref<ViewInstance>;
}) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const scaleAnim = useRef(new Animated.Value(reduceMotion ? 1 : SCALE.s4)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const lastCount = useRef<number | null>(null);
  const known = count !== null;

  // The landing: once, when the number is first known (the dash just fades in before that).
  useEffect(() => {
    if (!known) {
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: DURATION.d180,
        useNativeDriver: true,
      }).start();
      return;
    }
    opacityAnim.setValue(0);
    if (reduceMotion) scaleAnim.setValue(1);
    Animated.parallel([
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: DURATION.d180,
        useNativeDriver: true,
      }),
      ...(reduceMotion
        ? []
        : [Animated.spring(scaleAnim, { toValue: 1, ...SPRING.land, useNativeDriver: true })]),
    ]).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known]);

  // A point earned: a small pop from the number (none with Reduce Motion). After a miss the
  // number rolls down instead, felt once as a soft warning, never in red.
  useEffect(() => {
    const before = lastCount.current;
    lastCount.current = count;
    const way = pointsRoll(before, count);
    if (way === 'down') haptic('warning');
    if (way !== 'up' || reduceMotion) return;
    scaleAnim.setValue(SCALE.s1_3);
    Animated.spring(scaleAnim, { toValue: 1, ...SPRING.land, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  return (
    // The tip measures this still frame, not the pill inside it: the pill's landing zoom (from 4×)
    // would otherwise be measured instead of where it rests.
    <View
      ref={anchorRef}
      collapsable={false}
      pointerEvents="box-none"
      style={[styles.pointsSpot, { top: topRightY(insets.top) }]}
    >
      <Animated.View
        style={[styles.pointsCounter, { transform: [{ scale: scaleAnim }], opacity: opacityAnim }]}
        accessible
        accessibilityLabel={known ? `Mahi points: ${pointsCount(count)}` : 'Mahi points loading'}
      >
        {/* This compact status chip grows only up to large text, so it stays clear of the header
          and the open-tag pill at the largest settings. */}
        <RollingNumber
          value={count}
          style={[styles.pointsNumber, !known && { color: themeColors(true).muted }]}
          font={{
            family: TYPOGRAPHY.h3.fontFamily,
            size: TYPOGRAPHY.h3.fontSize,
            color: COLORS.white,
          }}
          maxFontSizeMultiplier={LAYOUT.largeTextScale}
        />
        <Text
          style={styles.pointsLabel}
          numberOfLines={1}
          maxFontSizeMultiplier={LAYOUT.largeTextScale}
        >
          {mahiPointsWords(known ? count : null)}
        </Text>
      </Animated.View>
    </View>
  );
}

// ─── Waiting card words ───────────────────────────────────────────────────────

/** Under the waiting card's words: the feed is a swipe away (core workflow step 16). */
const WAITING_FEED_LINE = 'Scroll up to access feed.';

/**
 * On the front of the frosted camera while you can't post (owner, 2026-10-08: "why is it
 * blurred?"): a padlock, why, and a live line — who is on your clock and how long they have, or
 * what to do. Tap it (or pull down) to see the roadmap and buttons behind the camera.
 */
function WaitingNotice({
  title,
  line,
  mates,
  onPress,
}: {
  title: string;
  line: string;
  mates: { list: MateOnClock[]; offsetMs: number } | null | undefined;
  onPress: () => void;
}) {
  const ticking = !!mates && mates.list.length > 0;
  const deviceNow = useSecondTick(ticking);
  const onClock = mates
    ? matesOnClock({ mates: mates.list, serverOffsetMs: mates.offsetMs, deviceNow })
    : null;
  const words = onClock?.line ?? line;
  return (
    <Pressable
      style={({ pressed }) => [styles.waitingNotice, pressed && { opacity: ALPHA.a85 }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${words}. ${WAITING_FEED_LINE}`}
      accessibilityHint="Shows what you can do"
    >
      <View style={styles.waitingLock}>
        <LockIcon size={ICON_SIZE.i20} color={COLORS.offWhite} />
      </View>
      <View style={styles.waitingWords}>
        <Text style={styles.waitingTitle}>{title}</Text>
        <Text style={styles.waitingLine} numberOfLines={3}>
          {words}
        </Text>
        <Text style={styles.waitingLine}>{WAITING_FEED_LINE}</Text>
      </View>
    </Pressable>
  );
}

// ─── Flip Icon ────────────────────────────────────────────────────────────────

/** Front / back camera: the phone's own icon where the build has it, else this drawing. */
function FlipIcon({ color }: { color: string }) {
  return (
    <NativeIcon icon="flipCamera" size={SIZE.z24} color={color}>
      <FlipDrawing color={color} />
    </NativeIcon>
  );
}

function FlipDrawing({ color }: { color: string }) {
  return (
    <Svg width={SIZE.z24} height={SIZE.z24} viewBox="0 0 24 24" fill="none">
      <Path
        d="M1 4v6h6"
        stroke={color}
        strokeWidth={STROKE.s2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M23 20v-6h-6"
        stroke={color}
        strokeWidth={STROKE.s2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10M23 14l-4.64 4.36A9 9 0 0 1 3.51 15"
        stroke={color}
        strokeWidth={STROKE.s2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
/** The shutter's top edge: its row sits 32 up and the shutter is 72 tall. */
const SHUTTER_TOP = OFFSET.o32 + OFFSET.o72;
/** The lens switch's bottom edge: above the shutter row. */
const LENS_TOGGLE_BOTTOM = SHUTTER_TOP + OFFSET.o20;
/** The lens switch's top edge (its row is 36 tall). */
const LENS_TOGGLE_TOP = LENS_TOGGLE_BOTTOM + SIZE.z36;
/** FEED (owner, 2026-10-09) sits this far over the shutter, or over the lens switch when it shows. */
const FEED_CUE_GAP = SPACE.s4;
/**
 * How far the camera's controls reach up from the bottom of the page: the lens switch's row on top
 * of the shutter row, and FEED (36 tall) over it. Toasts on the Camera page sit above this.
 */
export const CAMERA_CONTROLS_TOP = LENS_TOGGLE_TOP + FEED_CUE_GAP + SIZE.z36;

/** One captured shot: a photo, or (flag `video-posts`) a video of up to 15 s. */
interface CapturedPhoto {
  kind: MediaType;
  uri: string;
  /** The photo's bytes; '' for a video, which is read from its file only when uploading. */
  base64: string;
  /**
   * Captured pixel width / height. > 1 means the shot was taken landscape
   * (device turned sideways while the UI stayed portrait-locked — see
   * `responsiveOrientationWhenOrientationLocked` on <CameraView>). Defaults to
   * the portrait-ish ~0.75 a sensor yields when held upright. Used to render the
   * preview PIP in the photo's true aspect instead of forcing a portrait box.
   */
  aspectRatio: number;
}

// ─── Dual Photo Preview ───────────────────────────────────────────────────────
// Full-screen primary + small draggable pip.
// Rear (your view) is primary by default; front selfie is the pip.
// Tap pip → swap. Hold + drag pip → reposition.

const PIP_W = SIZE.z130;
const PIP_H = SIZE.z170;
const PIP_MARGIN = SPACE.s16;
/** A recorded video's shape for the preview window (upright phone video). */
const VIDEO_ASPECT = 9 / 16;

/** The lens and Photo / Video choices as the phone draws them (Android; src/components/NativeChoice.tsx). */
const LENS_SEGMENTS: readonly CameraSegment<'normal' | 'wide'>[] = [
  { key: 'normal', label: '1×', spoken: 'Normal lens, 1×' },
  { key: 'wide', label: '0.5×', spoken: 'Wide lens, 0.5×' },
];
const SHOT_SEGMENTS: readonly CameraSegment<'photo' | 'video'>[] = [
  { key: 'photo', label: 'Photo', hint: 'Tap the shutter for a photo. Hold it to record a video.' },
  {
    key: 'video',
    label: 'Video',
    hint: 'Tap the shutter to start and stop a video of up to 15 seconds.',
  },
];

/**
 * A preview pill on glass, with NavRail's fallbacks: Liquid Glass on iOS 26+, a frosted blur on
 * older iPhones, a tinted fill on Android. `active` fills it with the accent (location on).
 */
function GlassPill({ active, children }: { active?: boolean; children: React.ReactNode }) {
  if (isLiquidGlassAvailable()) {
    return (
      <GlassView
        style={styles.captionPill}
        glassEffectStyle="regular"
        colorScheme="dark"
        tintColor={active ? COLORS.accent : undefined}
        isInteractive
      >
        {children}
      </GlassView>
    );
  }
  const fill = [styles.captionPill, styles.captionPillFill, active && styles.locationPillActive];
  if (Platform.OS === 'ios') {
    return (
      <BlurView intensity={BLUR_INTENSITY.i40} tint="dark" style={fill}>
        {children}
      </BlurView>
    );
  }
  return <View style={fill}>{children}</View>;
}

/** `others`: slots filled by an invite or a link. `max`: 1 on a first post. */
function tagPillLabel(tagged: TaggedUser[], others: number, max: number): string {
  if (tagged.length === 0 && others === 0) {
    return max === 1 ? 'Tag 1 mate' : '+ Hold friends accountable';
  }
  if (tagged.length === 0) return others === 1 ? '1 link' : `${others} links`;
  const more = tagged.length - 1 + others;
  return more > 0 ? `@${tagged[0].username} +${more}` : `@${tagged[0].username}`;
}

/** The tags a post goes with, when the tag screen's Post sends it. */
interface PostTags {
  taggedUsers: TaggedUser[];
  slots: ScreenSlot[];
}

interface DualPhotoPreviewProps {
  frontPhoto: CapturedPhoto | null;
  rearPhoto: CapturedPhoto | null;
  onDiscard: () => void;
  /** `tags`: posted from the tag screen, with the tags it just set (state may not have caught up). */
  onPost: (front: CapturedPhoto, rear: CapturedPhoto, tags?: PostTags) => void;
  isUploading: boolean;
  caption: string;
  onCaptionChange: (v: string) => void;
  taggedUsers: TaggedUser[];
  onTaggedUsersChange: (users: TaggedUser[]) => void;
  /** Slots filled on the tag screen (links, in-app requests), as the server keeps them. */
  slots: ScreenSlot[];
  onSlotsChange: (slots: ScreenSlot[]) => void;
  /** Tags this post needs before POST unlocks (server enforces the same rule). */
  requiredTags: number;
  /** The most people this post can tag: 1 on a first post, else the tag count. */
  maxTags: number;
  /** Your first post (known): Post with nobody tagged shows "Hold up". */
  firstPost: boolean;
  /** Usernames whose open tags this post answers, soonest first (empty: it answers none). */
  answering: string[];
  /** Per-post location toggle. Default OFF — explicit opt-in, never silent. */
  locationEnabled: boolean;
  /** Toggle the per-post location pill. On the first enable this triggers the
   *  native permission prompt (asked once, cached) and may settle back to OFF
   *  if the user denies. */
  onToggleLocation: () => void;
}

function DualPhotoPreview({
  frontPhoto,
  rearPhoto,
  onDiscard,
  onPost,
  isUploading,
  caption,
  onCaptionChange,
  taggedUsers,
  onTaggedUsersChange,
  slots,
  onSlotsChange,
  requiredTags,
  maxTags,
  firstPost,
  answering,
  locationEnabled,
  onToggleLocation,
}: DualPhotoPreviewProps) {
  const insets = useSafeAreaInsets();
  // A slot filled on the tag screen counts just as a tagged friend does.
  const tagsMissing = Math.max(0, requiredTags - taggedUsers.length - slots.length);
  // A first post says Post; with nobody tagged, Post shows "Hold up" instead of a count.
  const postLabel = firstPost
    ? 'Post'
    : postButtonLabel(tagsMissing, taggedUsers.length + slots.length > 0);
  // "Hold up ✋": a first post's Post with nobody tagged. A card in the preview, not a page.
  const [holdUp, setHoldUp] = useState(false);
  useEffect(() => {
    if (!frontPhoto) setHoldUp(false);
  }, [frontPhoto]);
  // The live camera and the finished post are the same visual object: resolve the captured frame
  // into its controls with a restrained scale/crossfade instead of pushing in a separate page.
  const previewScale = useRef(new Animated.Value(SCALE.s0_96)).current;
  const [modalOpen, setModalOpen] = useState(false);

  // Which photo is the full-screen background: 'rear' or 'front'
  const [primaryFacing, setPrimaryFacing] = useState<'rear' | 'front'>('rear');
  // Video posts: the big video's sound. Every preview starts muted.
  const [previewMuted, setPreviewMuted] = useState(true);
  // "Answered @sam", pressed onto the photo as an answer posts; cleared for the next preview —
  // before it is drawn, so photos handed back after a failed post never show "Answered".
  const [stamp, setStamp] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (frontPhoto) setStamp(null);
  }, [frontPhoto]);

  // Frozen refs so image stays visible during slide-out animation. Declared
  // here (before the PIP layout math) because pipH below reads the pip photo's
  // aspect ratio off frozenFront/frozenRear.
  const frozenFront = useRef<CapturedPhoto | null>(null);
  const frozenRear = useRef<CapturedPhoto | null>(null);
  if (frontPhoto !== null) frozenFront.current = frontPhoto;
  if (rearPhoto !== null) frozenRear.current = rearPhoto;

  // The PIP shows whichever photo is NOT the full-screen one. Its width is
  // fixed (PIP_W); its height tracks that photo's true aspect so a landscape
  // capture (taken with the phone sideways while the UI stayed portrait) renders
  // wide-and-short instead of being center-cropped into a tall portrait box.
  // Height is clamped to [PIP_W*0.6 .. PIP_H] so a very wide shot can't collapse
  // to a sliver and a portrait shot can't exceed the original box. Falls back to
  // the original portrait PIP_H when aspect is unknown.
  const pipPhoto = primaryFacing === 'rear' ? frozenFront.current : frozenRear.current;
  const pipAspect = pipPhoto?.aspectRatio && pipPhoto.aspectRatio > 0 ? pipPhoto.aspectRatio : null;
  const pipH = pipAspect
    ? Math.round(Math.max(PIP_W * LAYOUT.pipMinHeight, Math.min(PIP_W / pipAspect, PIP_H)))
    : PIP_H;

  // Inline tag + caption pill row sits just above POST. The PIP is kept
  // strictly above this row (and thus above POST too) via a hard clamp on
  // the pan/snap Y bounds — leaves room to add more pills inline later
  // without any dodge animation.
  const pillRowW = Math.min(SCREEN_WIDTH - SPACE.s32, SIZE.z360);
  const pillH = SIZE.z36;
  const pillGap = SPACE.s12;
  const postBtnH = SIZE.z64;
  const pillsB = SCREEN_HEIGHT - SPACE.s32 - postBtnH - pillGap;
  const pillsT = pillsB - pillH;
  // Lowest Y the PIP's top-left is allowed to reach: 12pt above the pill row.
  // Uses the dynamic pipH so a shorter (landscape) PIP can sit a touch lower
  // while still clearing the pill row and POST.
  const pipMaxY = previewPipRestTop(SCREEN_HEIGHT, pipH);
  // Anchor for the TaggedBubbleStack in the preview — sit above the pill
  // row with a 16pt breathing gap. Derived so it can't drift from pills.
  const bubbleStackBottom = SCREEN_HEIGHT - pillsT + SPACE.s16;

  // Pip position — bottom-left of the PIP-safe region by default.
  const defaultPipX = PIP_MARGIN;
  const defaultPipY = pipMaxY;
  const pipTransX = useSharedValue<number>(defaultPipX);
  const pipTransY = useSharedValue(defaultPipY);
  const pipStartX = useSharedValue<number>(defaultPipX);
  const pipStartY = useSharedValue(defaultPipY);
  const pipScaleVal = useSharedValue(1);

  // Primary (full-screen) photo pinch-zoom state. scale in [MIN..MAX]; transX/Y
  // pan the zoomed image but are clamped so it can never be dragged fully
  // off-screen (see clampPrimaryPan). A double-tap resets all three to neutral.
  const PRIMARY_MIN_SCALE = 1;
  const primaryScale = useSharedValue(1);
  const primaryTransX = useSharedValue(0);
  const primaryTransY = useSharedValue(0);
  // Gesture-start anchors so successive pinch/pan deltas compose correctly.
  const primaryStartScale = useSharedValue(1);
  const primaryStartTransX = useSharedValue(0);
  const primaryStartTransY = useSharedValue(0);

  // Reset zoom to neutral (used on swap + on close). Worklet-safe.
  const resetPrimaryZoom = (animated: boolean) => {
    'worklet';
    if (animated) {
      primaryScale.value = withSpring(1, SPRING.settle);
      primaryTransX.value = withSpring(0, SPRING.settle);
      primaryTransY.value = withSpring(0, SPRING.settle);
    } else {
      primaryScale.value = 1;
      primaryTransX.value = 0;
      primaryTransY.value = 0;
    }
  };

  const hasPhotos = frontPhoto !== null && rearPhoto !== null;
  type ActiveSheet = 'none' | 'caption' | 'tag';
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const openedTagStepForCapture = useRef(false);
  // When non-null, 'tag' is the caption's `@` picker, opened by typing `@` at this index in the
  // caption: the friend picked is spliced in right after that `@`, then the caption sheet reopens.
  // When null, 'tag' is the tag screen (from the tag pill, Post or Hold up).
  const [captionAtIndex, setCaptionAtIndex] = useState<number | null>(null);
  // One-time tip on the tag pill, the first time the preview is up with no sheet over it.
  const tagTip = useCoachAnchor(
    'tagMates',
    modalOpen && activeSheet === 'none' && !holdUp && !isUploading
  );

  // Reduce Motion keeps only the crossfade; otherwise the captured frame settles into the post.
  const reduceMotion = useReducedMotion();
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!hasPhotos) {
      openedTagStepForCapture.current = false;
      return;
    }
    // Answers only: a first post gets "Hold up" when Post is tapped instead.
    if (
      !firstPost &&
      requiredTags > 0 &&
      taggedUsers.length + slots.length === 0 &&
      activeSheet === 'none' &&
      !openedTagStepForCapture.current
    ) {
      openedTagStepForCapture.current = true;
      setActiveSheet('tag');
    }
  }, [activeSheet, firstPost, hasPhotos, requiredTags, slots.length, taggedUsers.length]);

  useEffect(() => {
    if (hasPhotos) {
      setModalOpen(true);
      fadeAnim.setValue(0);
      if (reduceMotion) {
        previewScale.setValue(1);
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: DURATION.d200,
          useNativeDriver: true,
        }).start();
        return;
      }
      previewScale.setValue(SCALE.s0_96);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: DURATION.d200,
          useNativeDriver: true,
        }),
        Animated.spring(previewScale, {
          toValue: 1,
          ...MOTION.morph,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      const close = reduceMotion
        ? Animated.timing(fadeAnim, {
            toValue: 0,
            duration: DURATION.d200,
            useNativeDriver: true,
          })
        : Animated.parallel([
            Animated.timing(fadeAnim, {
              toValue: 0,
              duration: DURATION.d200,
              useNativeDriver: true,
            }),
            Animated.spring(previewScale, {
              toValue: SCALE.s0_96,
              ...MOTION.morph,
              useNativeDriver: true,
            }),
          ]);
      close.start(() => {
        previewScale.setValue(SCALE.s0_96);
        fadeAnim.setValue(1);
        frozenFront.current = null;
        frozenRear.current = null;
        setModalOpen(false);
        setActiveSheet('none');
        // Reset pip position for next time
        pipTransX.value = defaultPipX;
        pipTransY.value = defaultPipY;
        pipStartX.value = defaultPipX;
        pipStartY.value = defaultPipY;
        pipScaleVal.value = 1;
        // Reset primary zoom for next time.
        primaryScale.value = 1;
        primaryTransX.value = 0;
        primaryTransY.value = 0;
        setPrimaryFacing('rear');
        setPreviewMuted(true);
      });
    }
  }, [hasPhotos]);

  const pipPanGesture = Gesture.Pan()
    .activateAfterLongPress(DURATION.d150)
    .onStart(() => {
      'worklet';
      pipStartX.value = pipTransX.value;
      pipStartY.value = pipTransY.value;
      pipScaleVal.value = withSpring(SCALE.s1_1, SPRING.lift);
      runOnJS(haptic)('pickUp');
    })
    .onUpdate((e) => {
      'worklet';
      const rawX = pipStartX.value + e.translationX;
      const rawY = pipStartY.value + e.translationY;
      pipTransX.value = Math.max(PIP_MARGIN, Math.min(rawX, SCREEN_WIDTH - PIP_W - PIP_MARGIN));
      // Hard clamp Y so the PIP can never slide under the pill row or POST.
      pipTransY.value = Math.max(PIP_MARGIN, Math.min(rawY, pipMaxY));
    })
    .onEnd(() => {
      'worklet';
      // Snap to nearest of the two allowed corners (top-left / top-right of
      // the PIP-safe region). The bottom bound is the pill row, not the
      // screen, so "bottom corners" here mean pipMaxY, not screen bottom.
      const midX = (SCREEN_WIDTH - PIP_W) / 2;
      const midY = (PIP_MARGIN + pipMaxY) / 2;
      const snapX = pipTransX.value < midX ? PIP_MARGIN : SCREEN_WIDTH - PIP_W - PIP_MARGIN;
      const snapY = pipTransY.value < midY ? PIP_MARGIN : pipMaxY;
      pipTransX.value = withSpring(snapX, SPRING.snap);
      pipTransY.value = withSpring(snapY, SPRING.snap);
      pipScaleVal.value = withSpring(1, SPRING.lift);
    });

  const pipTapGesture = Gesture.Tap()
    .maxDistance(SWIPE.slop)
    .runOnJS(true)
    .onEnd(() => {
      // Reset zoom so the newly-promoted photo starts at 1x (recommended).
      resetPrimaryZoom(false);
      setPrimaryFacing((f) => (f === 'rear' ? 'front' : 'rear'));
    });

  const pipGesture = Gesture.Race(pipPanGesture, pipTapGesture);

  const pipAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: pipTransX.value },
      { translateY: pipTransY.value },
      { scale: pipScaleVal.value },
    ],
  }));

  // ── Primary photo pinch-to-zoom + pan ─────────────────────────────────────
  // Image fills the screen (resizeMode:cover). When scaled by `s`, the extra
  // width/height beyond the screen is (s-1)*SCREEN_*; the image can travel half
  // of that in each direction before an edge pulls inside the screen. Clamp pan
  // to that range so the photo can never be dragged fully off-screen.
  const clampPrimaryPan = (tx: number, ty: number, s: number) => {
    'worklet';
    const maxX = ((Math.max(s, 1) - 1) * SCREEN_WIDTH) / 2;
    const maxY = ((Math.max(s, 1) - 1) * SCREEN_HEIGHT) / 2;
    return {
      x: Math.max(-maxX, Math.min(tx, maxX)),
      y: Math.max(-maxY, Math.min(ty, maxY)),
    };
  };

  const primaryPinchGesture = Gesture.Pinch()
    .onStart(() => {
      'worklet';
      primaryStartScale.value = primaryScale.value;
    })
    .onUpdate((e) => {
      'worklet';
      const next = Math.max(
        PRIMARY_MIN_SCALE,
        Math.min(primaryStartScale.value * e.scale, VIEWER.pinchMax)
      );
      primaryScale.value = next;
      // Re-clamp pan against the new scale so shrinking re-centers the edges.
      const c = clampPrimaryPan(primaryTransX.value, primaryTransY.value, next);
      primaryTransX.value = c.x;
      primaryTransY.value = c.y;
    })
    .onEnd(() => {
      'worklet';
      if (primaryScale.value <= PRIMARY_MIN_SCALE) {
        resetPrimaryZoom(true);
      }
    });

  // Pan the zoomed image. Only meaningful while zoomed in; at 1x the clamp
  // pins translation to 0 so it's a no-op and won't fight the PiP/swap.
  const primaryPanGesture = Gesture.Pan()
    .minPointers(1)
    .maxPointers(1)
    .onStart(() => {
      'worklet';
      primaryStartTransX.value = primaryTransX.value;
      primaryStartTransY.value = primaryTransY.value;
    })
    .onUpdate((e) => {
      'worklet';
      const c = clampPrimaryPan(
        primaryStartTransX.value + e.translationX,
        primaryStartTransY.value + e.translationY,
        primaryScale.value
      );
      primaryTransX.value = c.x;
      primaryTransY.value = c.y;
    });

  const primaryDoubleTapGesture = Gesture.Tap()
    .maxDistance(SWIPE.slop)
    .numberOfTaps(2)
    .onEnd(() => {
      'worklet';
      resetPrimaryZoom(true);
      runOnJS(haptic)('tick');
    });

  // Compose: pinch + pan run together (Simultaneous) so a two-finger pinch can
  // also drag; double-tap is Exclusive (a completed double-tap shouldn't also
  // register as the start of a pan). This stack lives on the full-screen photo's
  // own GestureDetector; the PiP keeps its separate detector on the view painted
  // on top, so touches on the PiP route to the PiP gesture and touches on the
  // background route here — the two never compete for the same touch.
  const primaryGesture = Gesture.Exclusive(
    primaryDoubleTapGesture,
    Gesture.Simultaneous(primaryPinchGesture, primaryPanGesture)
  );

  const primaryAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: primaryTransX.value },
      { translateY: primaryTransY.value },
      { scale: primaryScale.value },
    ],
  }));

  // Two photos keep today's wording; a video is named.
  const discardQuestion = discardTitle(
    frozenRear.current?.kind ?? 'photo',
    frozenFront.current?.kind ?? 'photo'
  );

  const handleDiscard = () => {
    Alert.alert(discardQuestion, '', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onDiscard },
    ]);
  };

  // The tag screen's Post is the confirmation: no pop-up. An answer gets its stamp first; the
  // photo lifts away after a beat.
  const submit = (tags?: PostTags) => {
    const front = frozenFront.current;
    const rear = frozenRear.current;
    if (!front || !rear) return;
    const words = answeredStamp(answering);
    if (!words) return onPost(front, rear, tags);
    setStamp(words);
    setTimeout(() => onPost(front, rear, tags), MOTION.stampHoldMs);
  };

  const primaryShot = primaryFacing === 'rear' ? frozenRear.current : frozenFront.current;
  const pipShot = primaryFacing === 'rear' ? frozenFront.current : frozenRear.current;
  const primaryUri = primaryShot?.uri;
  const pipUri = pipShot?.uri;
  // Videos play, looping, while the preview is up. Sound only from the big one, muted at first.
  const previewPlaying = modalOpen && hasPhotos;

  return (
    <Modal
      visible={modalOpen}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleDiscard}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View
          style={[styles.previewPanel, { transform: [{ scale: previewScale }], opacity: fadeAnim }]}
        >
          {/* Primary full-screen photo — pinch to zoom, drag to pan when
            zoomed, double-tap to reset. Lives behind the PIP/pills. */}
          {primaryUri && (
            <GestureDetector gesture={primaryGesture}>
              <Reanimated.View style={[StyleSheet.absoluteFill, primaryAnimStyle]}>
                {primaryShot?.kind === 'video' ? (
                  <PostVideo
                    uri={primaryUri}
                    playing={previewPlaying}
                    muted={previewMuted}
                    style={StyleSheet.absoluteFill}
                    accessibilityLabel={
                      primaryFacing === 'rear' ? 'Your view video' : 'Selfie video'
                    }
                  />
                ) : (
                  <Image
                    source={{ uri: primaryUri }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                  />
                )}
              </Reanimated.View>
            </GestureDetector>
          )}

          {/* Tagged bubbles — read-only preview, anchored above the pill column.
            Rendered BEFORE the PIP so the draggable PIP paints on top. */}
          <TaggedBubbleStack
            users={taggedUsers}
            style={{ left: OFFSET.o16, bottom: bubbleStackBottom }}
          />

          {/* Pip — draggable, tap to swap. Height tracks the pip photo's aspect
            (pipH) so a landscape shot shows wide-and-short, not cropped into a
            portrait box. The clamp/snap math above uses the same pipH. */}
          {pipUri && (
            <GestureDetector gesture={pipGesture}>
              <Reanimated.View style={[styles.pip, { height: pipH }, pipAnimStyle]}>
                {pipShot?.kind === 'video' ? (
                  <PostVideo
                    uri={pipUri}
                    playing={previewPlaying}
                    muted
                    style={[StyleSheet.absoluteFill, styles.pipVideo]}
                    accessibilityLabel="Small video. Tap to swap, hold to move."
                  />
                ) : (
                  <Image
                    source={{ uri: pipUri }}
                    style={[StyleSheet.absoluteFill, { borderRadius: RADIUS.r12 }]}
                    resizeMode="cover"
                  />
                )}
              </Reanimated.View>
            </GestureDetector>
          )}

          {stamp ? <AnswerStamp text={stamp} /> : null}

          {/* Sound — top left, when the big shot is a video. */}
          {primaryShot?.kind === 'video' && (
            <SoundButton
              muted={previewMuted}
              onToggle={() => setPreviewMuted((m) => !m)}
              style={[styles.previewSound, { top: topRightY(insets.top) }]}
            />
          )}

          {/* Discard — top right */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={discardQuestion.replace('?', '')}
            style={({ pressed }) => [
              styles.discardButton,
              { top: topRightY(insets.top) },
              pressed && { opacity: ALPHA.a80 },
            ]}
            onPress={handleDiscard}
            disabled={isUploading}
          >
            <Text style={styles.discardX}>×</Text>
          </Pressable>

          {/* Post — bottom center */}
          <View style={styles.postButtonFloat}>
            {/* Tag + Caption pills — inline. PIP may paint over this row. */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: pillGap,
                width: pillRowW,
              }}
            >
              <View ref={tagTip} collapsable={false} style={{ flex: 1, marginRight: pillGap / 2 }}>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={
                    taggedUsers.length + slots.length > 0
                      ? `Tagged: ${tagPillLabel(taggedUsers, slots.length, maxTags)}`
                      : tagPillLabel(taggedUsers, 0, maxTags)
                  }
                  accessibilityHint="Opens the tag screen"
                  accessibilityState={{ disabled: isUploading }}
                  hitSlop={SLOP_PILL}
                  disabled={isUploading}
                  onPress={() => setActiveSheet('tag')}
                  style={{ flex: 1 }}
                >
                  <GlassPill>
                    <Text
                      style={[
                        styles.captionPillText,
                        taggedUsers.length + slots.length > 0 && { color: COLORS.white },
                      ]}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {tagPillLabel(taggedUsers, slots.length, maxTags)}
                    </Text>
                  </GlassPill>
                </PressScale>
              </View>

              <PressScale
                accessibilityRole="button"
                accessibilityLabel={caption.trim() ? `Caption: ${caption.trim()}` : 'Add a caption'}
                accessibilityState={{ disabled: isUploading }}
                hitSlop={SLOP_PILL}
                disabled={isUploading}
                onPress={() => setActiveSheet('caption')}
                style={{ flex: 1, marginLeft: pillGap / 2 }}
              >
                <GlassPill>
                  <Text
                    style={[styles.captionPillText, caption.trim() && { color: COLORS.white }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {caption.trim() || '+ Add a caption'}
                  </Text>
                </GlassPill>
              </PressScale>
            </View>

            {/* Per-post location pill — default OFF (explicit opt-in). First tap
              ON triggers the native permission prompt (asked once, cached in
              lib/location.ts); a denial silently leaves it OFF. When ON the pill
              fills with the theme accent so the opt-in state is unmistakable.
              Posting never depends on this succeeding — the upload handler
              degrades to null coords on deny/failure. */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: pillGap,
                width: pillRowW,
              }}
            >
              {/* Android: Material's chip; an iPhone keeps the glass pill. */}
              <CameraChip
                label={locationEnabled ? 'Location on' : '+ Add location'}
                spoken="Add location"
                selected={locationEnabled}
                onChange={onToggleLocation}
                disabled={isUploading}
                hitSlop={SLOP_PILL}
                fallback={
                  <PressScale
                    accessibilityRole="switch"
                    accessibilityLabel="Add location"
                    accessibilityState={{ checked: locationEnabled, disabled: isUploading }}
                    hitSlop={SLOP_PILL}
                    disabled={isUploading}
                    onPress={onToggleLocation}
                    style={{ flex: 1 }}
                  >
                    <GlassPill active={locationEnabled}>
                      <Text
                        style={[
                          styles.captionPillText,
                          locationEnabled && { color: COLORS.offBlack },
                        ]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {locationEnabled ? 'Location on' : '+ Add location'}
                      </Text>
                    </GlassPill>
                  </PressScale>
                }
              />
            </View>

            <PressScale
              accessibilityRole="button"
              accessibilityLabel={postLabel}
              accessibilityHint={tagsMissing > 0 && !firstPost ? 'Opens the tag screen' : undefined}
              accessibilityState={{ disabled: isUploading, busy: isUploading }}
              style={[styles.postButton, isUploading && { opacity: ALPHA.a50 }]}
              disabled={isUploading}
              onPress={() => {
                if (tagsMissing > 0) {
                  haptic('warning');
                  if (firstPost) setHoldUp(true);
                  else setActiveSheet('tag');
                  return;
                }
                submit();
              }}
            >
              <Text style={styles.postButtonText}>{postLabel}</Text>
            </PressScale>
          </View>

          {holdUp ? (
            <View style={styles.holdUpLayer}>
              {/* Tapping beside the card puts it away; the card's button is what VoiceOver reads. */}
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setHoldUp(false)}
                accessible={false}
                importantForAccessibility="no"
              />
              <View style={styles.holdUpCard} accessibilityViewIsModal>
                <Text style={styles.holdUpTitle} accessibilityRole="header">
                  {HOLD_UP.title}
                </Text>
                <Text style={styles.holdUpLine}>{HOLD_UP.line}</Text>
                <PressScale
                  accessibilityRole="button"
                  accessibilityHint="Opens the tag screen"
                  style={styles.holdUpButton}
                  onPress={() => {
                    setHoldUp(false);
                    setActiveSheet('tag');
                  }}
                >
                  <Text style={styles.holdUpButtonText}>{HOLD_UP.button}</Text>
                </PressScale>
              </View>
            </View>
          ) : null}
        </Animated.View>

        <CaptionSheet
          visible={activeSheet === 'caption'}
          initialValue={caption}
          onClose={(committed) => {
            onCaptionChange(committed);
            setActiveSheet('none');
          }}
          onOpenTagAt={(atIndex, currentText) => {
            // User typed `@` mid-caption. Commit the current text (with the
            // `@` still in place) and hand off to the TagSheet picker.
            onCaptionChange(currentText);
            setCaptionAtIndex(atIndex);
            setActiveSheet('tag');
          }}
        />

        <TagSlotsSheet
          visible={activeSheet === 'tag' && captionAtIndex === null}
          maxTags={maxTags}
          requiredTags={requiredTags}
          initialFriends={taggedUsers}
          onClose={(friends, filledSlots) => {
            onTaggedUsersChange(friends);
            onSlotsChange(filledSlots);
            setActiveSheet('none');
          }}
          onPost={(friends, filledSlots) => {
            onTaggedUsersChange(friends);
            onSlotsChange(filledSlots);
            setActiveSheet('none');
            submit({ taggedUsers: friends, slots: filledSlots });
          }}
        />

        {/* The caption's `@` picks one friend here. */}
        <TagSheet
          visible={activeSheet === 'tag' && captionAtIndex !== null}
          tagged={taggedUsers}
          maxTags={maxTags}
          onCancel={() => {
            // Back to the caption sheet (the `@` stays in the text).
            setCaptionAtIndex(null);
            setActiveSheet('caption');
          }}
          onPick={(picked) => {
            if (captionAtIndex === null) return;
            // Splice `username ` right after the `@` at captionAtIndex, add the friend to the
            // post's tags (deduped + capped), and reopen the caption sheet.
            const insertion = `${picked.username} `;
            const spliced =
              caption.slice(0, captionAtIndex + 1) + insertion + caption.slice(captionAtIndex + 1);
            onCaptionChange(spliced);

            const already = taggedUsers.some((u) => u.user_id === picked.user_id);
            if (!already) {
              if (taggedUsers.length + slots.length >= maxTags) {
                haptic('warning');
              } else {
                onTaggedUsersChange([...taggedUsers, picked]);
              }
            }

            setCaptionAtIndex(null);
            setActiveSheet('caption');
          }}
        />

        {/* The preview is its own window: its one-time tip shows here. */}
        <CoachMarkHost compose />
      </GestureHandlerRootView>
    </Modal>
  );
}

// ─── Caption Sheet ────────────────────────────────────────────────────────────

interface CaptionSheetProps {
  visible: boolean;
  initialValue: string;
  onClose: (committed: string) => void;
  /** Fires when the user types `@` — parent closes this sheet and opens TagSheet. */
  onOpenTagAt?: (atIndex: number, currentText: string) => void;
}

function CaptionSheet({ visible, initialValue, onClose, onOpenTagAt }: CaptionSheetProps) {
  const [draft, setDraft] = useState(initialValue);
  // "Need an idea?": what counts as a workout, over this sheet.
  const [ideasOpen, setIdeasOpen] = useState(false);
  const cursorRef = useRef(0);
  const inputRef = useRef<TextInputInstance>(null);
  const emoji = useEmojiKeyboard(inputRef);

  // Reseed when the sheet re-opens (ignore initialValue changes while open).
  useEffect(() => {
    if (visible) setDraft(initialValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const commit = () => onClose(draft.trim());

  const handleChangeText = (next: string) => {
    // Detect a freshly typed `@` at the current cursor. If so, hand off to
    // the parent which will commit the current draft and open the TagSheet.
    if (onOpenTagAt && next.length > draft.length) {
      const pos = cursorRef.current;
      if (pos > 0 && next[pos - 1] === '@') {
        onOpenTagAt(pos - 1, next);
        return;
      }
    }
    setDraft(next);
  };

  return (
    // Tapping outside saves, like Done.
    <ShortSheet visible={visible} dark closeLabel="Done" onDismiss={commit}>
      {() => (
        <>
          <View style={styles.sheetPanel}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetLabelRow}>
              <Text style={styles.sheetLabel}>Caption</Text>
              <View style={styles.sheetHeaderEnd}>
                <Text style={styles.sheetCounter}>{draft.length}/200</Text>
                <EmojiKeyboardButton emoji={emoji} color={COLORS.offWhite} />
              </View>
            </View>
            <TextInput
              ref={inputRef}
              style={styles.sheetInput}
              value={draft}
              onChangeText={handleChangeText}
              onSelectionChange={(e) => {
                cursorRef.current = e.nativeEvent.selection.end;
              }}
              placeholder="What did you do? Any workout counts."
              placeholderTextColor={themeColors(true).muted}
              multiline
              maxLength={200}
              autoFocus
              keyboardAppearance="dark"
              textAlignVertical="top"
              onBlur={emoji.onBlur}
              {...FREE_TEXT_PREDICTION}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Shows workouts that count"
              style={({ pressed }) => [styles.ideaLink, pressed && { opacity: ALPHA.a70 }]}
              onPress={() => {
                Keyboard.dismiss();
                setIdeasOpen(true);
              }}
            >
              <Text style={styles.ideaLinkText}>Need an idea?</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.sheetDone, pressed && { opacity: ALPHA.a85 }]}
              onPress={commit}
            >
              <Text style={styles.sheetDoneText}>Done</Text>
            </Pressable>
            <EmojiPanel emoji={emoji} />
            <KeyboardInset />
          </View>
          {/* Inside this sheet so it opens over it. */}
          <WorkoutIdeasSheet visible={ideasOpen} onClose={() => setIdeasOpen(false)} />
        </>
      )}
    </ShortSheet>
  );
}

// ─── Tag Sheet ────────────────────────────────────────────────────────────────

function TagUserRow({
  item,
  selected,
  onPress,
}: {
  item: TaggableFriend;
  selected: boolean;
  onPress: () => void;
}) {
  const display = item.display_name ?? item.username;
  const nudgeDays = useTagStore((s) => s.nudgeDays);
  const { accent } = useAppTheme().colors;
  const nudge = nudgeLabel(item.last_tagged_at, item.has_open_tag, nudgeDays);
  const reason = cantTagReason(item);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${display}, @${item.username}${reason ? `, ${reason}` : ''}`}
      accessibilityState={{ selected, disabled: item.has_open_tag }}
      style={({ pressed }) => [
        styles.tagRow,
        selected && styles.tagRowSelected,
        item.has_open_tag && { opacity: ALPHA.a40 },
        pressed && { opacity: ALPHA.a70 },
      ]}
      disabled={item.has_open_tag}
      onPress={onPress}
    >
      <Avatar
        uri={item.avatar_url}
        name={display}
        size={SIZE.z38}
        color={COLORS.offWhite}
        backgroundColor={COLORS.surfaceDark}
      />
      <View style={{ flex: 1 }}>
        {/* No points here: a friend's 0 would broadcast their miss (#88), and who to tag is about
            who you train with, not a score. */}
        <Text style={styles.tagRowName}>{display}</Text>
        <Text style={styles.tagRowHandle}>
          @{item.username}
          {reason ? ` · ${reason}` : ''}
        </Text>
        {nudge ? <Text style={[styles.tagRowNudge, { color: accent }]}>{nudge}</Text> : null}
      </View>
      {selected ? <Text style={styles.tagRowCheck}>✓</Text> : null}
    </Pressable>
  );
}

interface TagSheetProps {
  visible: boolean;
  /** Friends this post already tags: ticked in the list. */
  tagged: TaggedUser[];
  /** The most people this post can tag: 1 on a first post, else the tag count. */
  maxTags: number;
  onCancel: () => void;
  /** One tap picks one friend; the sheet closes. */
  onPick: (user: TaggedUser) => void;
}

/**
 * The caption's `@` picker: a tap picks one friend and closes the sheet. A post's tags are set on
 * the tag screen (TagSlotsSheet).
 */
function TagSheet({ visible, tagged, maxTags, onCancel, onPick }: TagSheetProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TaggableFriend[]>([]);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<TextInputInstance>(null);

  // Fresh each time it opens, with the keyboard up for the search.
  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setResults([]);
    searchRef.current?.focus();
  }, [visible]);

  // Friends who follow back, filtered as you type (350ms debounce). An empty
  // query lists them all, so the sheet opens with the people you can tag.
  useEffect(() => {
    if (!visible) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    setLoading(true);
    let stale = false;
    debounceRef.current = setTimeout(
      async () => {
        const { data, error } = await getTaggableFriends(q, 50);
        if (error) {
          reportError(error, {
            flow: 'tags',
            action: 'loadTaggableFriends',
            level: 'warning',
            extra: { queryLength: q.length },
          });
        }
        if (stale) return;
        setResults(data ?? []);
        setLoading(false);
      },
      q ? WAIT.search : 0
    );
    return () => {
      stale = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, visible]);

  const pick = (u: TaggableFriend) =>
    onPick({
      user_id: u.id,
      username: u.username,
      display_name: u.display_name,
      avatar_url: u.avatar_url,
    });

  return (
    // The system page sheet: swipe down (or ✕) cancels; onRequestClose fires for both.
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onCancel}
    >
      <View style={styles.tagSheetPanel}>
        <View style={styles.sheetLabelRow}>
          <Text style={styles.sheetLabel}>Who are you holding accountable?</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={SLOP_CLOSE}
            style={({ pressed }) => [styles.sheetCloseX, pressed && { opacity: ALPHA.a70 }]}
            onPress={onCancel}
          >
            <Text style={styles.sheetCloseXText}>×</Text>
          </Pressable>
        </View>

        {/* The tag screen's words: "1 mate" on a first post. */}
        <Text style={styles.accountabilityPrompt}>{tagScreenWords(maxTags).prompt}</Text>

        <TextInput
          ref={searchRef}
          style={styles.tagSearchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search your friends"
          placeholderTextColor={themeColors(true).muted}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
          clearButtonMode="while-editing"
          keyboardAppearance="dark"
        />

        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          style={styles.tagResultsList}
          ListEmptyComponent={
            loading ? undefined : (
              <Text style={styles.tagEmptyText}>
                {query.trim()
                  ? 'No friends found.'
                  : 'Follow each other and you can tag each other.'}
              </Text>
            )
          }
          renderItem={({ item }) => (
            <TagUserRow
              item={item}
              selected={tagged.some((s) => s.user_id === item.id)}
              onPress={() => pick(item)}
            />
          )}
        />
        <KeyboardInset />
      </View>
    </Modal>
  );
}

// ─── CameraScreen ─────────────────────────────────────────────────────────────

interface CameraScreenProps {
  /** Apple's tab bar: the post preview opened or closed (the bar hides while it is open). */
  onComposingChange?: (open: boolean) => void;
  /** Show the feed: FEED over the shutter, and the caught-up card's "See your feed" (shown while
   *  the feed is open). Without it there is no FEED cue. */
  onSeeFeed?: () => void;
  /** A post has just gone up (the feed shows it). */
  onPosted?: () => void;
  /** The feed is up over this camera: the feed page's circle beside the bell takes over. */
  feedShown?: boolean;
  /** Whether this camera's own circle beside the bell (the roadmap button) is there, so the feed
   *  page's circle knows to swap in for it at once or fade in (src/lib/bellPill.ts). */
  onPullHandle?: (shown: boolean) => void;
  /** The feed behind this camera: an upward drag on the camera moves it (one gesture, both ways). */
  feedDrag?: {
    progress: SharedValue<number>;
    travel: number;
    onRelease: (progress: number, velocity: number) => void;
  };
  /** Open people search (the caught-up card's "Find friends", shown while the feed is locked). */
  onFindFriends?: () => void;
  /** Open someone's profile (the answer toast's "Cheer @sam on", for the friend whose tag it answered). */
  onOpenProfile?: (userId: string) => void;
}

export default function CameraScreen({
  onComposingChange,
  onSeeFeed,
  onPosted,
  feedShown = false,
  onPullHandle,
  feedDrag,
  onFindFriends,
  onOpenProfile,
}: CameraScreenProps = {}): React.JSX.Element {
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  // Read when the answer toast's button is tapped, seconds after the post went.
  const onOpenProfileRef = useRef(onOpenProfile);
  onOpenProfileRef.current = onOpenProfile;
  const cameraRef = useRef<CameraView>(null);
  const { dark } = useAppTheme();
  // The card behind the camera sits on the page background (white in light mode): its words and
  // buttons follow the theme so they can always be read (owner, 2026-10-08).
  const onBg = themeColors(dark);
  // The glass bar sits on the left, level with the small window's spot: the window starts past it.
  const railRoom = useRailRoom();
  // Apple's tab bar at the bottom: the shutter row, the lens switch and the small window sit
  // this much higher so they clear it. 0 without the tab bar.
  const lift = cameraLift(useTabBarRoom(), OFFSET.o32, SPACE.s16);
  // The page's height: the screen, or above the tab bar, where the shutter row sits higher.
  const { width: pageWidth, height: pageHeight } = usePageSize();

  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [captureState, setCaptureState] = useState<CaptureState>('idle');
  const [flashChoice, setFlashChoice] = useState<FlashChoice>(() => flashThisSession);
  const cycleFlash = () => {
    const next = nextFlash(flashChoice);
    flashThisSession = next;
    haptic('selection');
    setFlashChoice(next);
  };

  // 0.5× ultra-wide lens (back camera only; pure capture config, not persisted).
  // `availableLenses` is populated from the camera ref (iOS reports physical
  // lenses; Android reports none). `ultraWideLens` is the ultra-wide lens id if
  // this device has one — when null the toggle is hidden and we stay at 1×.
  // `useUltraWide` is the user's current choice; we default to 1× because the
  // ultra-wide lens distorts faces.
  const [availableLenses, setAvailableLenses] = useState<string[]>([]);
  const [useUltraWide, setUseUltraWide] = useState(false);
  const ultraWideLens = findUltraWideLens(availableLenses);
  const [isUploading, setIsUploading] = useState(false);
  const uploadingRef = useRef(false);
  const [frontPhoto, setFrontPhoto] = useState<CapturedPhoto | null>(null);
  const [rearPhoto, setRearPhoto] = useState<CapturedPhoto | null>(null);
  const [caption, setCaption] = useState<string>('');
  const [taggedUsers, setTaggedUsers] = useState<TaggedUser[]>([]);
  // Per-post location opt-in. Default OFF — we NEVER attach coordinates unless
  // the user explicitly turns this on for the current post. Reset after each
  // post / discard so location never silently carries over.
  const [locationEnabled, setLocationEnabled] = useState(false);

  const userId = useAuthStore((s) => s.user?.id);
  const profile = useUserStore((s) => s.profile);
  const setProfile = useUserStore((s) => s.setProfile);
  const requiredTags = useTagStore((s) => s.requiredTags);
  const tagCount = useTagStore((s) => s.maxTags);
  const {
    openTags,
    serverOffsetMs,
    loaded: tagsLoaded,
    late: latePost,
    quiet: quietOpen,
  } = useOpenTags();
  // Slots filled on the tag screen before posting. Read fresh from the server whenever a preview
  // opens — never kept on the phone (they expire).
  const [slots, setSlots] = useState<ScreenSlot[]>([]);
  // The point-earned moment after a post.
  const [celebration, setCelebration] = useState<PointCelebrationContent | null>(null);
  // Who the answer just tagged, said once the +1 flight's card has gone.
  const toastAfterFlight = useRef<string | null>(null);
  // A later answer's point flies into the counter (#116); until it lands the counter keeps the
  // number it had when Post was pressed.
  const [flight, setFlight] = useState<Flight | null>(null);
  const [heldPoints, setHeldPoints] = useState<number | null>(null);
  // "Answered @sam" on the tag pill for a beat, from the post's own result (never guessed from
  // tags leaving the list).
  const [answeredTick, setAnsweredTick] = useState<string | null>(null);
  useEffect(() => {
    if (!answeredTick) return;
    const id = setTimeout(() => setAnsweredTick(null), MOTION.celebrateMs);
    return () => clearTimeout(id);
  }, [answeredTick]);
  const rootRef = useRef<ViewInstance>(null);
  // The first photo, shown in the small window on the live camera until the second is taken.
  const [guidePhotoUri, setGuidePhotoUri] = useState<string | null>(null);
  const [guideIsVideo, setGuideIsVideo] = useState(false);

  // Video posts: flag on AND this build has the video module. Off = today's photo-only camera.
  const videoOn = useVideoPosts();
  // The Photo / Video switch by the shutter: what a tap does. Holding always records.
  const [shotMode, setShotMode] = useState<MediaType>('photo');
  // A hold asked for a video while the switch says Photo.
  const [holdVideo, setHoldVideo] = useState(false);
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Read (never asked) once video is on; asked only when someone first records.
  const [micStatus, setMicStatus] = useState<'unknown' | 'undetermined' | 'granted' | 'denied'>(
    'unknown'
  );
  const recording = recordingSince !== null;
  // "Update ready" never comes up while a post is being made or sent (lib/updateHold.ts).
  useHoldUpdateWhile(
    captureState !== 'idle' || isUploading || recording || frontPhoto !== null || rearPhoto !== null,
    'save'
  );
  const cameraMode = videoOn && (shotMode === 'video' || holdVideo) ? 'video' : 'picture';

  useEffect(() => {
    if (!videoOn) return;
    let live = true;
    Camera.getMicrophonePermissionsAsync()
      .then((p) => {
        if (!live) return;
        setMicStatus(
          p.granted ? 'granted' : p.status === 'undetermined' ? 'undetermined' : 'denied'
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [videoOn]);

  // The recording countdown ticks while recording.
  useEffect(() => {
    if (recordingSince === null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [recordingSince]);

  // Null until the profile has loaded: the counter shows a dash, never a 0 that then changes.
  const pointsCountNow = profile ? profile.streak_current : null;

  // Reactive posting: your first workout, then only while a friend's tag is open. The server's
  // permanent "has posted before" mark decides (deleting every post never gives the first workout
  // back); a post of yours in the feed counts straight away. Nothing here is kept on the device.
  const feedLoaded = useFeedStore((s) => s.loaded);
  const unlockedUntil = useFeedStore((s) => s.unlockedUntil);
  const feedOpen = useFeedStore((s) => s.loaded && !s.locked);
  const hasPosted = hasPostedBefore({
    profileMark: profile ? (profile.has_posted_before ?? false) : null,
    feedLoaded,
    unlockedUntil,
  });
  // One late post after a missed tag (switch `late-posts`), or one post after 3 days with no tag
  // (switch `quiet-posts`), owner 2026-11-11. The server says whether each is open, read fresh
  // with the tags; both earn a point.
  const lateOpen = latePost !== null;
  const gate = reactivePostingGate({
    hasPosted,
    tagsLoaded,
    openTags,
    serverOffsetMs,
    latePost: lateOpen,
    quietPost: quietOpen,
  });
  const lateNow = postIsLate({ hasPosted, latePost: lateOpen, openTags, serverOffsetMs });
  const quietNow = postIsQuiet({
    hasPosted,
    latePost: lateOpen,
    quietPost: quietOpen,
    openTags,
    serverOffsetMs,
  });
  const ownPointNow = lateNow || quietNow;
  const blocked = gate !== 'open';
  // The first post tags 1 mate; every answer passes accountability on to the tag count.
  const firstPostKnown = hasPosted === null ? null : !hasPosted;
  const postRequiredTags = postTagsRequired(requiredTags, { firstPost: firstPostKnown });
  const postMaxTags = maxTagsFor(firstPostKnown, tagCount);
  // Offline at the gym: a failed read would otherwise leave the shutter spinning forever. Say so,
  // with Try again (re-reads the tags and the feed), instead of a spinner with no words.
  const tagsError = useTagStore((s) => s.openTagsError);
  const feedError = useFeedStore((s) => !s.loaded && s.error !== null);
  const tagsSyncing = useTagStore((s) => s.isSyncing);
  const feedSyncing = useFeedStore((s) => s.isSyncing);
  const retrying = tagsSyncing || feedSyncing;
  const offline = gate === 'loading' && (tagsError || feedError);
  const card: {
    title: string;
    line: string;
    button: { label: string; onPress: () => void; busy?: boolean } | null;
  } = offline
    ? {
        title: OFFLINE_TITLE,
        line: OFFLINE_LINE,
        button: {
          label: 'Try again',
          busy: retrying,
          onPress: () => {
            useTagStore.getState().syncOpenTags();
            useFeedStore.getState().sync(true);
          },
        },
      }
    : feedOpen
      ? {
          title: NO_TAGS_TITLE,
          line: NO_TAGS_LINE,
          button: onSeeFeed ? { label: 'See your feed', onPress: onSeeFeed } : null,
        }
      : {
          // Locked feed and nothing to answer (after a miss, or friends gone quiet): the way
          // forward is more friends, as on the feed's lock card (#77).
          title: NO_TAGS_TITLE,
          line: onFindFriends ? QUIET_LINE : NO_TAGS_LINE,
          button: onFindFriends ? { label: 'Find friends', onPress: onFindFriends } : null,
        };

  // Nothing to answer: you can still bring a mate in (owner, 2026-10-07). A link with no tag
  // behind it, made on tap; joining from it makes you follow each other, and no tag starts.
  const [invitingMate, setInvitingMate] = useState(false);
  // The link opens in Mahi's share sheet.
  const { invite: inviteAMate, sheet: inviteSheet } = useInviteAMate();
  const [invitesOpen, setInvitesOpen] = useState(false);
  // "Find friends in your contacts" from contacts (build 13+, no switch).
  const contactsFinder = hasNativeContacts();
  const [findMatesOpen, setFindMatesOpen] = useState(false);
  // The number on "See your invites": read fresh each time the waiting card shows (and after the
  // list closes), never kept on the phone; no number until the server has answered.
  const [myInviteCount, setMyInviteCount] = useState<number | null>(null);
  const waitingCard = gate === 'closed' && !offline;
  // Your mates on the clock: read fresh each time the waiting card shows, never kept on the phone.
  // null while asking (the card shows a spinner, not words that then change); a failed read
  // falls back to "Waiting for a friend to tag you".
  const [mates, setMates] = useState<{ list: MateOnClock[]; offsetMs: number } | null>(null);
  useEffect(() => {
    if (!waitingCard) {
      setMates(null);
      return;
    }
    let live = true;
    void getMatesOnClock().then(({ data }) => {
      if (!live) return;
      const list = data ?? [];
      const offsetMs = list[0] ? Date.parse(list[0].server_now) - Date.now() : 0;
      setMates({ list, offsetMs });
    });
    return () => {
      live = false;
    };
  }, [waitingCard]);
  useEffect(() => {
    if (!waitingCard || invitesOpen) return;
    let live = true;
    void getMyInvites().then(({ data }) => {
      // A failed read shows no number (the list itself says what went wrong when opened).
      if (live) setMyInviteCount(data ? inviteBadgeCount(data) : null);
    });
    return () => {
      live = false;
    };
  }, [waitingCard, invitesOpen]);

  // A roadmap circle: posting steps go back to the camera (close the drawer), waiting for a tag
  // goes to finding friends; a later step says what comes first (owner, 2026-10-08).
  const onRoadmapStep = (action: StepAction) => {
    if (action.kind === 'camera') {
      if (pull.expanded) pull.toggle();
    } else if (action.kind === 'friends') {
      if (onFindFriends) onFindFriends();
      else void inviteMate();
    } else if (action.kind === 'later') {
      useToastStore.getState().show(`First: ${action.first.toLowerCase()}.`);
    }
  };

  const inviteMate = async () => {
    if (invitingMate) return;
    setInvitingMate(true);
    try {
      await inviteAMate();
    } finally {
      setInvitingMate(false);
    }
  };

  // One-time tips: the points pill, the shutter (two photos) and the waiting card. The points
  // pill is drawn under the waiting card's frosted cover, so its tip waits for an open camera.
  const cameraOn = cameraPermission?.granted === true;
  const pointsTip = useCoachAnchor(
    'points',
    cameraOn && gate === 'open' && pointsCountNow !== null
  );
  const shutterTip = useCoachAnchor(
    'twoPhotos',
    cameraOn && !blocked && captureState === 'idle' && guidePhotoUri === null
  );
  // The waiting camera is the front drawer; pulling it down reveals the card behind it (#115).
  const safeTop = useSafeAreaInsets().top;
  const { fontScale } = useWindowDimensions();
  // Standard interaction: this must never depend on a remote flag. If the flag is absent or was
  // switched off, the screen becomes the fixed dead-end card shown in the reported build.
  const pullOn = cameraOn && !offline && !(frontPhoto && rearPhoto) && captureState === 'idle';
  const pull = useCameraPull(pullOn, safeTop, pageWidth, pageHeight, feedDrag);
  // The circle beside the bell (PullHandle below) shows with the frost; the feed page needs to know.
  const pullHandleShown =
    (pullOn || gate === 'closed' || !!offline) && !flight && heldPoints === null;
  useEffect(() => {
    onPullHandle?.(pullHandleShown);
  }, [onPullHandle, pullHandleShown]);
  // The pip window's place on the full camera, and where that maps to on the small camera card:
  // it moves and shrinks with the card (its height share, so it stays inside the card).
  const pipLeft = Math.max(PIP_MARGIN, railRoom);
  const pipTop = previewPipRestTop(pageHeight, PIP_H) - lift;
  // Only plain numbers and the shared value go into the worklet: capturing `pull` itself would
  // drag its gesture along, which the UI thread cannot copy (13.19–13.20 crashed on launch).
  const pullOffset = pull.offset;
  const pullOpen = pull.openOffset;
  // Gone by the peek (the first pull's stop).
  const noticeEnd = pullOpen * MOTION.pull.peekShare;
  const noticeStyle = useAnimatedStyle(() => ({
    opacity: noticeEnd > 0 ? 1 - Math.min(1, Math.max(0, pullOffset.value / noticeEnd)) : 1,
  }));
  // FEED over the shutter fades like the notice as the drawer opens, and as the camera slides up
  // to the feed (gone by the feed's peek). The feed's progress is a shared value, or none.
  const feedProgress = feedDrag?.progress;
  const feedPeek = MOTION.cameraFeed.peekShare;
  const feedCueStyle = useAnimatedStyle(() => {
    const pulled = noticeEnd > 0 ? Math.min(1, Math.max(0, pullOffset.value / noticeEnd)) : 0;
    const lifted = feedProgress ? Math.min(1, Math.max(0, feedProgress.value / feedPeek)) : 0;
    return { opacity: (1 - pulled) * (1 - lifted) };
  });
  const cardX = pull.collapsed.x;
  const cardY = pull.collapsed.y;
  const scaleW = pull.collapsed.width / pull.viewport.width;
  const scaleH = pull.collapsed.height / pull.viewport.height;
  const pipFollowStyle = useAnimatedStyle(() => {
    const p = pullOpen > 0 ? Math.min(1, Math.max(0, pullOffset.value / pullOpen)) : 0;
    const scale = 1 + p * (scaleH - 1);
    return {
      transformOrigin: 'top left',
      transform: [
        { translateX: p * (cardX + pipLeft * (scaleW - scaleH)) },
        { translateY: p * cardY },
        { scale },
      ],
    };
  });
  const { expanded: pullExpanded, toggle: togglePull } = pull;
  useEffect(() => {
    if (!pullExpanded) return;
    AccessibilityInfo.announceForAccessibility('Accountability actions open');
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      togglePull();
      return true;
    });
    return () => back.remove();
  }, [pullExpanded, togglePull]);
  // The waiting-card tip only points at the card once the drawer has actually revealed it.
  const waitingTip = useCoachAnchor('waiting', pullOn && pull.expanded);
  // VoiceOver uses the arrow as a button; the visual coach bubble stays for sighted sessions.
  const screenReader = useScreenReader();
  // Not while the feed is up: the circle it points at has handed over to the feed page's.
  const pullTip = useCoachAnchor(
    'pullDown',
    pullOn && !pull.expanded && !screenReader && !feedShown
  );

  // Tap to focus (flag `camera-tap-focus`): switch on, an iPhone, and a build whose camera can
  // focus on a point (build 11+). OTA updates also reach build 10, which can't: there it's off.
  const tapFocusOn = useFeatureFlag('camera-tap-focus');
  // Apple's shutter sound at the press (build 13+; older builds keep the camera's own).
  const shutterSound = shutterSoundPlan({
    platform: Platform.OS,
    hasModule: loadAppleExtras() != null,
  });
  const pressSound = () => {
    if (!shutterSound.playAtPress) return;
    try {
      loadAppleExtras()?.playShutterSound();
    } catch {
      // No sound is no harm.
    }
  };
  const [nativeFocus, setNativeFocus] = useState(false);
  const focusOn = tapFocusAvailable({ flagOn: tapFocusOn, platform: Platform.OS, nativeFocus });
  const [cameraSize, setCameraSize] = useState({ width: 0, height: 0 });
  // The last tap's square, on the camera it was tapped on (a flip leaves it behind).
  const [focusTap, setFocusTap] = useState<(FocusTap & { facing: 'back' | 'front' }) | null>(null);

  // A tap may only travel so far: a swipe across the camera is not a tap, so it neither focuses
  // the camera nor (two in a row) flips it (2026-10-12).
  const doubleTapToFlip = Gesture.Tap()
    .maxDistance(SWIPE.slop)
    .numberOfTaps(2)
    .runOnJS(true)
    .onEnd(() => {
      if (captureState !== 'idle') return;
      haptic('flip');
      setFacing((f) => (f === 'back' ? 'front' : 'back'));
    });
  // With tap to focus on, a single tap waits out the double-tap window: keep it short.
  if (focusOn) doubleTapToFlip.maxDelay(CAMERA.doubleTapMs);

  const focusAt = (x: number, y: number) => {
    const cam = cameraRef.current;
    const point = focusPoint(x, y, cameraSize.width, cameraSize.height);
    if (!point || !cam?.isFocusAtAvailable?.()) return;
    cam.focusAtAsync(point.x, point.y).catch((err) => {
      console.log('[CameraScreen] focus failed', err);
    });
    const origin = focusSquareOrigin(x, y, FOCUS_SQUARE_SIZE, cameraSize.width, cameraSize.height);
    setFocusTap({ ...origin, id: Date.now(), facing });
  };

  // One tap on the live camera focuses there; two still flip it (the single tap waits for that).
  const tapToFocus = Gesture.Tap()
    .maxDistance(SWIPE.slop)
    .enabled(focusOn && !blocked)
    .runOnJS(true)
    .requireExternalGestureToFail(doubleTapToFlip)
    .onEnd((e, success) => {
      if (!success) return;
      if (captureState !== 'idle' && captureState !== 'awaiting-second') return;
      focusAt(e.x, e.y);
    });

  // The phone's camera question waits until onboarding has settled (intro, welcome cards,
  // privacy, notifications) and nothing else is over the pages: App.tsx holds a coach block
  // (`useCoachBlock(!onboardingSettled)`) until then. Asked once by itself; the card's button
  // asks again after that.
  const coachBlocked = useCoachStore((s) => s.blocks > 0);
  const askedCamera = useRef(false);
  useEffect(() => {
    if (coachBlocked || askedCamera.current) return;
    if (cameraPermission && !cameraPermission.granted && cameraPermission.canAskAgain) {
      askedCamera.current = true;
      requestCameraPermission();
    }
  }, [cameraPermission?.status, coachBlocked]);

  // Query the physical lenses for the active camera. On iOS this resolves to the
  // device's lens ids (incl. ultra-wide on capable devices); on Android it
  // resolves to [] (no per-lens selection) so the 0.5× control stays hidden.
  // Fired from CameraView.onCameraReady and onAvailableLensesChanged so it stays
  // correct across front/back flips. Guarded with a try/catch + mounted ref so a
  // platform without the API never crashes the camera.
  const refreshAvailableLenses = async () => {
    try {
      const lenses = lensIds(await cameraRef.current?.getAvailableLensesAsync?.());
      setAvailableLenses(lenses);
      console.log('[CameraScreen] available lenses', lenses);
    } catch (err) {
      console.log('[CameraScreen] getAvailableLensesAsync failed', err);
      reportError(err, {
        flow: 'camera',
        action: 'availableLenses',
        level: 'warning',
        extra: { facing },
      });
      setAvailableLenses([]);
    }
  };

  // If the ultra-wide lens isn't available for the current camera (e.g. after a
  // flip to the selfie cam, or on a device without one), force back to 1× so we
  // never pass an unsupported lens id to CameraView.
  useEffect(() => {
    if (!ultraWideLens && useUltraWide) {
      setUseUltraWide(false);
    }
  }, [ultraWideLens, useUltraWide]);

  // Android landscape capture. iOS uses responsiveOrientationWhenOrientationLocked
  // on <CameraView>, but that prop is a no-op on Android. So on Android we track
  // physical device tilt via the accelerometer and bake the matching rotation into
  // the shot in takePhoto — the UI stays portrait-locked. Portrait (the common
  // case) records no tilt and applies no rotation, so it is unaffected.
  const deviceTiltRef = useRef<'portrait' | 'landscape-left' | 'landscape-right'>('portrait');
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    Accelerometer.setUpdateInterval(CAMERA.tiltUpdateMs);
    const sub = Accelerometer.addListener(({ x, y }) => {
      // |x| dominating gravity ⇒ held sideways. The +0.35 hysteresis avoids
      // flapping near the diagonal; the sign of x picks the landscape direction.
      if (Math.abs(x) > Math.abs(y) + CAMERA.tiltLead) {
        deviceTiltRef.current = x > 0 ? 'landscape-right' : 'landscape-left';
      } else {
        deviceTiltRef.current = 'portrait';
      }
    });
    return () => sub.remove();
  }, []);

  // Helper: take a photo from whatever camera is currently active
  const takePhoto = async (): Promise<CapturedPhoto | null> => {
    if (!cameraRef.current) return null;
    const photo = await cameraRef.current.takePictureAsync({
      quality: PHOTO_CAPTURE.shotQuality,
      // Off while Mahi plays the shutter at the press, so there is only one.
      ...(shutterSound.cameraShutterSound === false ? { shutterSound: false } : {}),
    });
    if (!photo?.uri) return null;
    // Re-encode to bake EXIF orientation into pixel data. With
    // `responsiveOrientationWhenOrientationLocked` on (iOS), a sideways-held
    // device produces a landscape-EXIF shot even though the app stays
    // portrait-locked; this manipulate step flattens that EXIF into the actual
    // pixels, so the result's width/height already reflect the true orientation.
    // On Android the responsive-orientation prop is a no-op, so rotate the shot
    // to match the physical tilt detected by the accelerometer; iOS bakes the
    // EXIF itself and always uses [] (no rotation). NOTE: the 90/-90 mapping
    // assumes manipulateAsync rotates clockwise for positive degrees — verify on
    // a physical Android device and flip the signs if a landscape shot comes out
    // upside-down. Portrait applies no rotation (unchanged behavior).
    const tiltActions =
      Platform.OS === 'android' && deviceTiltRef.current !== 'portrait'
        ? [{ rotate: deviceTiltRef.current === 'landscape-left' ? 90 : -90 }]
        : [];
    const {
      uri: normalizedUri,
      width,
      height,
    } = await manipulateAsync(photo.uri, tiltActions, {
      // The one JPEG encode that is uploaded (see PHOTO_CAPTURE).
      compress: PHOTO_CAPTURE.jpegQuality,
      format: SaveFormat.JPEG,
    });
    const base64 = await FileSystem.readAsStringAsync(normalizedUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    // Derive aspect from the flattened pixels; fall back to the raw capture
    // dims, then a portrait default, so a missing value never yields NaN/0.
    const w = width || photo.width || 3;
    const h = height || photo.height || 4;
    const aspectRatio = h > 0 ? w / h : 0.75;
    console.log('[CameraScreen] captured', { w, h, aspectRatio });
    return { kind: 'photo', uri: normalizedUri, base64, aspectRatio };
  };

  // A photo shared from Photos, made into a shot the way takePhoto makes one: one JPEG encode,
  // brought down to the camera's size when it's bigger.
  const sharedShot = async (shared: SharedPhoto): Promise<CapturedPhoto> => {
    const { uri, width, height } = await manipulateAsync(
      shared.uri,
      sharedPhotoResize(shared.width, shared.height),
      { compress: PHOTO_CAPTURE.jpegQuality, format: SaveFormat.JPEG }
    );
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { kind: 'photo', uri, base64, aspectRatio: width && height ? width / height : 0.75 };
  };

  // ── Video (flag `video-posts`, and only on builds with the video module) ──────────────────
  // The camera stays in photo mode unless the switch says Video or a held shutter asks for a
  // video; it is muted until the microphone is granted, so turning to video never prompts.
  const stopRequestedRef = useRef(false);
  const recordingRef = useRef(false);
  /** The shutter is being held for a video: letting go stops it (even before it starts). */
  const heldForVideoRef = useRef(false);
  /** This video was started by a hold (kept after letting go, for the "too short" wording). */
  const videoByHoldRef = useRef(false);

  // The first-time line that says what the shutter does (hold to record). Read from the phone
  // once video is on; null until read, so it never shows and then vanishes.
  const [hintUses, setHintUses] = useState<number | null>(null);
  useEffect(() => {
    if (!videoOn || !userId) return;
    let live = true;
    AsyncStorage.getItem(shutterHintKey(userId))
      .then((v) => {
        if (live) setHintUses(Number(v) || 0);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [videoOn, userId]);
  const countShutterHint = () => {
    if (!userId || hintUses === null || hintUses >= SHUTTER_HINT_TIMES) return;
    const next = hintUses + 1;
    setHintUses(next);
    AsyncStorage.setItem(shutterHintKey(userId), String(next)).catch(() => {});
  };

  const recordVideo = async (): Promise<CapturedPhoto | null> => {
    const cam = cameraRef.current;
    if (!cam) return null;
    recordingRef.current = true;
    const startedAt = Date.now();
    setRecordingSince(startedAt);
    setNow(startedAt);
    try {
      // A hold from the Photo switch turns the camera to video first. Until that lands the camera
      // refuses at once ("not ready"), so try again for a moment, while the shutter is held.
      for (;;) {
        if (stopRequestedRef.current) return null;
        const attemptAt = Date.now();
        try {
          const result = await cam.recordAsync({
            maxDuration: VIDEO_RECORDING.maxDuration,
            maxFileSize: VIDEO_RECORDING.maxFileSize,
            codec: VIDEO_RECORDING.codec,
          });
          if (!result?.uri) return null;
          // Phones record upright 9:16 unless turned sideways; the preview only needs a guide.
          return { kind: 'video', uri: result.uri, base64: '', aspectRatio: VIDEO_ASPECT };
        } catch (err) {
          const quick = Date.now() - attemptAt < 300;
          if (!quick || Date.now() - startedAt > 1500) throw err;
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    } catch (err) {
      console.log('[CameraScreen] recording failed', err);
      const seconds = (Date.now() - startedAt) / 1000;
      const press = videoByHoldRef.current ? 'hold' : 'tap';
      if (seconds >= TOO_SHORT_SECONDS) {
        reportError(err, {
          flow: 'camera',
          action: 'recordVideo',
          extra: { seconds, press, facing },
        });
      }
      useToastStore.getState().show(recordingFailedText({ press, seconds }));
      return null;
    } finally {
      recordingRef.current = false;
      setRecordingSince(null);
      setHoldVideo(false);
    }
  };

  const stopVideo = () => {
    stopRequestedRef.current = true;
    cameraRef.current?.stopRecording();
    // A stop that lands just before the recording really began is lost: ask once more.
    setTimeout(() => {
      if (recordingRef.current) cameraRef.current?.stopRecording();
    }, 400);
  };

  /** The first recording asks for the microphone — never before, and never with video off. */
  const askMicIfNew = async (): Promise<boolean> => {
    if (micStatus !== 'undetermined') return false;
    try {
      const p = await Camera.requestMicrophonePermissionsAsync();
      setMicStatus(p.granted ? 'granted' : 'denied');
    } catch {
      setMicStatus('denied');
    }
    return true;
  };

  const shoot = (kind: MediaType) => (kind === 'video' ? recordVideo() : takePhoto());

  // Two-stage capture: tap 1 takes whichever camera is currently showing,
  // then flips to the other side for tap 2. The user picks their starting
  // side with the flip button before capturing.
  const firstPhotoRef = useRef<CapturedPhoto | null>(null);
  const firstFacingRef = useRef<'back' | 'front'>('back');

  const captureFirst = async (kind: MediaType = 'photo') => {
    if (captureState !== 'idle') return;

    // Step 1: capture the current camera side
    setCaptureState('capturing-first');
    firstFacingRef.current = facing;
    if (kind === 'photo') await new Promise((r) => setTimeout(r, 300));
    const photo = await shoot(kind);
    if (!photo) {
      setCaptureState('idle');
      return;
    }
    firstPhotoRef.current = photo;
    if (videoOn) countShutterHint();
    setGuidePhotoUri(photo.uri);
    setGuideIsVideo(photo.kind === 'video');

    // Step 2: flip to the other side and wait for the user to tap again
    setCaptureState('switching');
    setFacing(facing === 'back' ? 'front' : 'back');
    await new Promise((r) => setTimeout(r, 800));
    setCaptureState('awaiting-second');
  };

  const captureSecond = async (kind: MediaType = 'photo') => {
    if (captureState !== 'awaiting-second') return;
    const firstPhoto = firstPhotoRef.current;
    if (!firstPhoto) {
      setCaptureState('idle');
      return;
    }

    setCaptureState('capturing-second');
    const secondPhoto = await shoot(kind);
    // A video that didn't record (let go too soon) keeps the first shot: try the second again.
    if (!secondPhoto && kind === 'video') {
      setCaptureState('awaiting-second');
      return;
    }
    setCaptureState('idle');
    firstPhotoRef.current = null;
    setGuidePhotoUri(null);
    if (!secondPhoto) return;

    // Assign to front/rear based on which camera took which shot
    if (firstFacingRef.current === 'back') {
      setRearPhoto(firstPhoto);
      setFrontPhoto(secondPhoto);
    } else {
      setFrontPhoto(firstPhoto);
      setRearPhoto(secondPhoto);
    }
  };

  const handleShutterPress = () => {
    if (captureState === 'idle') {
      haptic('shutter');
      pressSound();
      captureFirst();
    } else if (captureState === 'awaiting-second') {
      haptic('shutter');
      pressSound();
      captureSecond();
    }
  };

  // With video on: a tap does what the switch says (photo, or start / stop a video); a hold
  // records until let go, or 15 s. Flag off never gets here (today's handleShutterPress runs).
  const handleShutter = async (press: ShutterPress) => {
    const intent = shutterIntent({
      videoOn,
      mode: shotMode,
      recording: recordingRef.current,
      press,
    });
    if (intent === 'none') return;
    if (intent === 'stop-video') {
      heldForVideoRef.current = false;
      stopVideo();
      return;
    }
    if (captureState !== 'idle' && captureState !== 'awaiting-second') return;
    if (intent === 'photo') {
      handleShutterPress();
      return;
    }
    stopRequestedRef.current = false;
    heldForVideoRef.current = press === 'hold';
    videoByHoldRef.current = press === 'hold';
    if (await askMicIfNew()) {
      // The microphone question took the finger off the shutter.
      if (press === 'hold') {
        heldForVideoRef.current = false;
        useToastStore.getState().show('Hold the shutter again to record.');
        return;
      }
    }
    // Let go while the microphone question or the switch to video was still going.
    if (stopRequestedRef.current) return;
    if (shotMode === 'photo') setHoldVideo(true);
    haptic('shutter');
    if (captureState === 'idle') captureFirst('video');
    else captureSecond('video');
  };

  // Letting go of a held shutter stops its video, even one still starting.
  const handleShutterRelease = () => {
    if (!heldForVideoRef.current) return;
    heldForVideoRef.current = false;
    const intent = shutterIntent({ videoOn, mode: shotMode, recording: true, press: 'release' });
    if (intent === 'stop-video') stopVideo();
  };

  // Toggle the per-post location opt-in. Turning OFF is instant. Turning ON the
  // FIRST time triggers the native permission prompt via lib/location.ts (asked
  // once, decision cached in AsyncStorage — re-enabling later never re-prompts).
  // A denial leaves the toggle OFF so the UI reflects the real grant state and
  // we never imply we'll attach coords we can't get. Never throws.
  const handleToggleLocation = async () => {
    if (locationEnabled) {
      setLocationEnabled(false);
      return;
    }
    haptic('selection');
    // requestLocationPermission caches the decision; first call prompts, later
    // calls return the cached grant/deny without re-prompting.
    const granted = await requestLocationPermission();
    console.log('[CameraScreen] location toggle requested permission', { granted });
    setLocationEnabled(granted);
  };

  // A post that failed without a server refusal may still have gone through (the reply was
  // lost). Its photos come back to the preview with the same post id, so a retry is answered with
  // that same post instead of a second one (or a wrong "Your tag has ended"). Memory only.
  const retryRef = useRef<{ clientId: string; front: CapturedPhoto; rear: CapturedPhoto } | null>(
    null
  );
  // The toast's Try again posts with whatever the preview holds by then.
  const uploadRef = useRef<(front: CapturedPhoto, rear: CapturedPhoto) => Promise<void>>(
    async () => {}
  );
  const retryPost = () => {
    const retry = retryRef.current;
    if (retry) void uploadRef.current(retry.front, retry.rear);
  };

  // The "+1" springs up above the shutter and lands in the middle of the points counter.
  const launchFlight = (card: Omit<Flight, 'id' | 'from' | 'to' | 'cardTop'>) => {
    const root = rootRef.current;
    const counter = pointsTip.current;
    const fallback = () => {
      setHeldPoints(null);
      hapticSequence(card.milestone ? ['pointsUp', 'milestone'] : ['pointsUp']);
      useToastStore.getState().show(`${card.title}. ${card.line}`, WAIT.toastLong);
    };
    if (!root || !counter) return fallback();
    root.measureInWindow((rx, ry, rw, rh) => {
      counter.measureInWindow((cx, cy, cw, ch) => {
        if (!rw || !cw) return fallback();
        setFlight({
          ...card,
          id: String(Date.now()),
          from: { x: rw / 2, y: rh - (OFFSET.o32 + lift) - SIZE.z120 },
          to: { x: cx - rx + cw / 2, y: cy - ry + ch / 2 },
          cardTop: openTagsTop(safeTop, fontScale) + SIZE.z44 + SPACE.s12,
        });
      });
    });
  };

  // Upload both photos, create post
  const uploadPhotos = async (front: CapturedPhoto, rear: CapturedPhoto, tags?: PostTags) => {
    if (!userId || !profile) return;
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    setIsUploading(true);
    haptic('postSent');

    const tempId = `pending_${Date.now()}`;
    // A Mahi point for your first ever post, a post that answers a tag, or a late or quiet post
    // (one either way).
    const firstPostNow = hasPosted === false;
    const earnsNow = answersATag(openTags, serverOffsetMs) || ownPointNow;
    const optimisticPoints = profile.streak_current + (firstPostNow || earnsNow ? 1 : 0);
    if (willFly({ firstPost: firstPostNow, answersTag: earnsNow })) {
      setHeldPoints(profile.streak_current);
    }
    const captionValue = caption || null;
    // From the tag screen's Post, its tags (this render's state hasn't caught up yet).
    const taggedUsersSnapshot = tags?.taggedUsers ?? taggedUsers;
    const slotsSnapshot = tags?.slots ?? slots;
    // Snapshot the location opt-in for THIS post before we reset UI state below.
    const locationEnabledSnapshot = locationEnabled;

    setProfile({ ...profile, streak_current: optimisticPoints });

    // Optimistic feed entry — use rear as primary display image
    useFeedStore.getState().addPending({
      id: tempId,
      isPending: true,
      user_id: userId,
      image_url: rear.uri,
      pov_image_url: front.uri,
      caption: captionValue,
      streak_day: optimisticPoints,
      // Optimistic entry carries no coords — the per-post location fix is taken
      // lazily right before createPost (below), and confirmPending later swaps in
      // postData with the real (rounded) coordinates if location was opted in.
      latitude: null,
      longitude: null,
      created_at: new Date().toISOString(),
      // Placeholder until the server's row (dated in the user's time zone) replaces it.
      post_date: new Date().toLocaleDateString('en-CA'),
      client_id: null,
      image_path: null,
      pov_image_path: null,
      rear_media_type: rear.kind,
      front_media_type: front.kind,
      locked: false,
      like_count: 0,
      comment_count: 0,
      liked_by_me: false,
      tagged_users: taggedUsersSnapshot,
      profiles: {
        id: userId,
        username: profile.username,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
      },
    });

    // Dismiss preview immediately so camera returns while upload runs
    setFrontPhoto(null);
    setRearPhoto(null);
    setCaption('');
    setTaggedUsers([]);
    setSlots([]);
    setLocationEnabled(false);
    setIsUploading(false);

    // The same photos coming back after a failure keep their post id (create_post is idempotent
    // on it); new photos get a new one.
    const retry = retryRef.current;
    const clientId =
      retry && retry.front === front && retry.rear === rear ? retry.clientId : randomUUID();
    retryRef.current = null;
    let uploadedPaths: string[] = [];
    let step = 'readMedia';

    try {
      // A photo's bytes are already in memory; a video is read from its file only now.
      const bodyOf = async (shot: CapturedPhoto) =>
        decode(
          shot.kind === 'video'
            ? await FileSystem.readAsStringAsync(shot.uri, {
                encoding: FileSystem.EncodingType.Base64,
              })
            : shot.base64
        );
      const rearBody = await bodyOf(rear);
      const frontBody = await bodyOf(front);
      step = 'upload';
      const { data: paths, error: uploadErr } = await uploadPostMedia({
        userId,
        clientId,
        rear: { shot: { kind: rear.kind, uri: rear.uri }, body: rearBody },
        front: { shot: { kind: front.kind, uri: front.uri }, body: frontBody },
      });
      if (uploadErr || !paths) throw uploadErr ?? new Error('upload failed');
      uploadedPaths = [paths.rearPath, paths.frontPath];

      // Per-post location: ONLY when the user opted in for this post. getCurrentLocation
      // returns null on denial, a too-coarse fix, or any error — and it already
      // rounds to ~city-block precision. A null here means we post with no coords;
      // location must NEVER block or crash the post.
      let coords: { latitude: number; longitude: number } | null = null;
      step = 'createPost';
      if (locationEnabledSnapshot) {
        coords = await getCurrentLocation();
        console.log('[CameraScreen] location for post', coords ? 'attached' : 'unavailable');
      }

      // One server call: post, points, tags, deadlines and pushes, all or nothing.
      const { data: result, error: postErr } = await createPost({
        clientId,
        imagePath: paths.rearPath,
        povImagePath: paths.frontPath,
        caption: captionValue,
        taggedUserIds: taggedUsersSnapshot.map((u) => u.user_id),
        slotIds: slotsSnapshot.map((s) => s.challenge_id),
        latitude: coords?.latitude,
        longitude: coords?.longitude,
        rearMediaType: rear.kind,
        frontMediaType: front.kind,
      });
      if (postErr || !result) throw postErr ?? new Error('post failed');
      step = 'afterPost';

      // The post as the feed shows it; the profile grid (and its post viewer) shows the same.
      const posted = {
        ...result.post,
        like_count: 0,
        comment_count: 0,
        liked_by_me: false,
        profiles: {
          id: userId,
          username: profile.username,
          display_name: profile.display_name,
          avatar_url: profile.avatar_url,
        },
        tagged_users: taggedUsersSnapshot,
        // The photos on screen are the local captures; the next feed read signs the server copies.
        image_url: rear.uri,
        pov_image_url: front.uri,
        rear_media_type: rear.kind,
        front_media_type: front.kind,
        locked: false,
      } satisfies FeedPost;
      useFeedStore.getState().confirmPending(tempId, posted);
      // Tags reached friends, then (when the server says so) a Mahi point was earned. A point
      // that flies into the counter is felt when it lands instead.
      const moment = pointMoment({
        firstPost: firstPostNow,
        answered: result.answered.length,
        replayed: result.replayed === true,
        ownPoint: ownPointNow,
      });
      hapticSequence(
        postedMoments({
          tags: taggedUsersSnapshot.length + slotsSnapshot.length,
          pointsBefore: profile.streak_current,
          pointsAfter: moment === 'fly' ? profile.streak_current : result.streak.streak_current,
          // A milestone line in the toast below gets a small success buzz too.
          bestBefore: profile.streak_highest,
        })
      );
      // Posting unlocks the feed: read it again so friends' posts appear.
      useFeedStore.getState().sync(true);
      useProfilePostsStore.getState().addPost(posted);

      const current = useUserStore.getState().profile;
      if (current) {
        setProfile({
          ...current,
          streak_current: result.streak.streak_current,
          streak_highest: result.streak.streak_highest,
          has_posted_before: true,
        });
      }

      track('tag_sent', {
        post_id: result.post.id,
        tag_count: taggedUsersSnapshot.length,
        invite_count: slotsSnapshot.length,
        replayed: result.replayed === true,
      });
      for (const answered of result.answered) {
        track('tag_answered', {
          tagger_id: answered.tagger_id,
          seconds: answered.seconds,
          post_id: result.post.id,
          replayed: result.replayed === true,
        });
      }

      if (result.answered.length > 0 || firstPostNow) useUserStore.getState().refresh(userId);
      if (result.answered.length > 0) {
        setAnsweredTick(answeredStamp(result.answered.map((a) => a.username)));
      }
      // An answer's toast offers a way to the friend whose tag it answered (the oldest one).
      const tagger = result.answered[0];
      const cheer =
        tagger && onOpenProfileRef.current
          ? {
              label: `Cheer @${tagger.username} on`,
              onPress: () => onOpenProfileRef.current?.(tagger.tagger_id),
            }
          : undefined;
      const taggedCounts = {
        friends: taggedUsersSnapshot.length + slotsSnapshot.filter((x) => x.kind !== 'link').length,
        links: slotsSnapshot.filter((x) => x.kind === 'link').length,
      };
      // The mates whose 60 hours start now, named (in-app requests start once accepted).
      const taggedNow = {
        ...taggedCounts,
        names: [
          ...taggedUsersSnapshot.map((u) => u.username),
          ...slotsSnapshot
            .filter((x) => x.kind === 'friend' && x.username)
            .map((x) => x.username as string),
        ],
      };
      // A post that earns a point gets its full-screen moment; any other post, the toast.
      const celebrate = result.replayed
        ? null
        : pointCelebration({
            answered: result.answered.map((a) => a.username),
            points: result.streak.streak_current,
            bestBefore: profile.streak_highest,
            firstPost: firstPostNow,
            tagged: taggedNow,
          });
      useTagStore.getState().syncOpenTags();
      if (moment === 'fly') {
        // The words saying whose 60 hours this post just started wait until the card has gone
        // (the card itself only names the tagger): one thing at a time.
        toastAfterFlight.current = taggedClockLine(taggedNow);
        launchFlight({
          ...flightCard({
            kind: lateNow ? 'late' : quietNow ? 'quiet' : undefined,
            tagger: tagger?.username ?? null,
            points: result.streak.streak_current,
            bestBefore: profile.streak_highest,
          }),
          cheer,
        });
        return;
      }
      setHeldPoints(null);
      if (celebrate) {
        setCelebration({ ...celebrate, cheer });
        return;
      }
      // Every other post says it worked: it opens the feed and says who it tagged.
      onPosted?.();
      useToastStore.getState().show(
        postedToast({
          answered: result.answered.map((a) => a.username),
          points: result.streak.streak_current,
          // The best before this post (`profile` was read before posting).
          bestBefore: profile.streak_highest,
          tagged: taggedCounts,
          late: lateNow,
        }),
        // A toast with a button stays long enough to reach it (at least as long as toastLong).
        cheer ? { action: cheer } : WAIT.toastLong
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setHeldPoints(null);
      haptic('error');
      useFeedStore.getState().removePending(tempId);
      const current = useUserStore.getState().profile;
      if (current) setProfile({ ...current, streak_current: profile.streak_current });
      // Say what to change, and give the photos back so the post can go again — except when
      // there's no tag to answer (reactive posting), which the preview can't fix.
      const refusal = postRefusal(message);
      // Only a real refusal means no post points at the uploads. A lost reply may have posted.
      if (refusal.refused) removePostPhotos(uploadedPaths).catch(() => {});
      if (refusal.refused) {
        useToastStore.getState().show(refusal.text, WAIT.toastLong);
      } else {
        useToastStore
          .getState()
          .show(refusal.text, { action: { label: 'Try again', onPress: retryPost } });
      }
      if (refusal.keepPhotos) {
        retryRef.current = { clientId, front, rear };
        setFrontPhoto(front);
        setRearPhoto(rear);
        setCaption(captionValue ?? '');
        setTaggedUsers(taggedUsersSnapshot);
        setLocationEnabled(locationEnabledSnapshot);
        useTagStore.getState().loadRequirement();
      } else {
        useTagStore.getState().syncOpenTags();
      }
      if (refusal.report) {
        reportError(err, {
          flow: 'camera',
          action: 'upload',
          extra: {
            userId,
            clientId,
            step,
            retry: retry?.clientId === clientId,
            rearType: rear.kind,
            frontType: front.kind,
            tags: taggedUsersSnapshot.length,
            slots: slotsSnapshot.length,
          },
        });
      }
    } finally {
      uploadingRef.current = false;
    }
  };

  useEffect(() => {
    uploadRef.current = uploadPhotos;
  });

  const hasPreview = frontPhoto !== null && rearPhoto !== null;
  useEffect(() => {
    if (hasPreview) useTagStore.getState().loadRequirement();
  }, [hasPreview]);
  // Slots made earlier (still open on the server) fill this post's slots too.
  useEffect(() => {
    if (!hasPreview) return;
    let stale = false;
    getTagSlots().then(({ data, error }) => {
      if (error) reportError(error, { flow: 'tags', action: 'loadSlotsForPost', level: 'warning' });
      if (!stale && data) setSlots(data);
    });
    return () => {
      stale = true;
    };
  }, [hasPreview]);
  const onComposingRef = useRef(onComposingChange);
  onComposingRef.current = onComposingChange;
  useEffect(() => {
    onComposingRef.current?.(hasPreview);
  }, [hasPreview]);

  // Photos shared from Photos (src/hooks/useSharedPhotos.ts) become the
  // shots: two fill the preview; one is the first shot and the selfie side takes the second. Same
  // posting rules as the shutter. The share extension's copies are deleted once read.
  // Spotlight's Your invites / Find friends in your contacts (switch `spotlight`) open their sheets here.
  const cameraRequest = useCameraRequestStore((s) => s.request);
  useEffect(() => {
    if (!cameraRequest) return;
    if (cameraRequest.kind !== 'shared-photos') {
      useCameraRequestStore.getState().take();
      if (cameraRequest.kind === 'invites') setInvitesOpen(true);
      else if (contactsFinder) setFindMatesOpen(true);
      return;
    }
    if (gate === 'loading') return;
    const request = useCameraRequestStore.getState().take();
    if (request?.kind !== 'shared-photos') return;
    const uris = request.photos.map((p) => p.uri);
    if (gate !== 'open' || captureState !== 'idle' || hasPreview || isUploading) {
      deleteSharedFiles(uris);
      if (gate === 'open')
        useToastStore.getState().show('Finish this post first, then share again.');
      return;
    }
    setCaptureState('capturing-first');
    Promise.all(request.photos.map(sharedShot))
      .then((shots) => {
        const [first, second] = shots;
        if (second) {
          setRearPhoto(first);
          setFrontPhoto(second);
          setCaptureState('idle');
          return;
        }
        firstPhotoRef.current = first;
        firstFacingRef.current = 'back';
        setGuidePhotoUri(first.uri);
        setGuideIsVideo(false);
        setFacing('front');
        setCaptureState('awaiting-second');
      })
      .catch((err) => {
        reportError(err, { flow: 'camera', action: 'sharedPhoto' });
        useToastStore.getState().show('Couldn’t open that photo. Try again.');
        setCaptureState('idle');
      })
      .finally(() => deleteSharedFiles(uris));
    // Runs when a request arrives or the posting gate settles; the rest is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraRequest, gate]);

  const handleDiscard = () => {
    // Uploads from a failed try stay: a lost reply may mean that post is live and uses them.
    retryRef.current = null;
    setFrontPhoto(null);
    setRearPhoto(null);
    setCaption('');
    setTaggedUsers([]);
    setSlots([]);
    setLocationEnabled(false);
  };

  // Capture state label shown while sequencing. After the switch, `facing` is the second side.
  // While recording it counts down the 15 seconds instead.
  const captureLabel = recording
    ? recordingLabel(secondsLeft(recordingSince, now))
    : captureLabelFor(captureState, facing, videoOn ? shotMode : 'photo');
  const captureStep = captureStepLabel(captureState, facing);
  const hintText =
    !captureLabel &&
    captureState === 'idle' &&
    gate === 'open' &&
    hintUses !== null &&
    hintUses < SHUTTER_HINT_TIMES
      ? shutterHint({ videoOn, mode: shotMode })
      : null;

  // Read each new step out to VoiceOver (iOS has no live regions; Android also gets one below).
  // A recording is announced once, not every second.
  const spokenLabel = recording ? 'Recording' : captureLabel;
  useEffect(() => {
    if (spokenLabel) AccessibilityInfo.announceForAccessibility(spokenLabel);
  }, [spokenLabel]);

  // With video posts off the camera never asks for the microphone; with them on, only when
  // someone first records (askMicIfNew).
  if (!cameraPermission) {
    return <View style={styles.root} />;
  }

  const cameraGranted = cameraPermission.granted;
  const shutterRing = COLORS.accent;
  const shutterFill = COLORS.accent;
  const flipColor = COLORS.white;

  const isCapturing = captureState !== 'idle';
  // The shutter is tappable in 'idle' (start) and 'awaiting-second' (take second shot), and
  // while recording (to stop). Everything else is mid-capture and should be locked out.
  const shutterDisabled =
    blocked || (!recording && captureState !== 'idle' && captureState !== 'awaiting-second');
  const switchDisabled =
    recording || (captureState !== 'idle' && captureState !== 'awaiting-second');

  if (!cameraGranted) {
    const cameraDenied = cameraPermission.status === 'denied';
    const settingsOnly = cameraDenied && !cameraPermission.canAskAgain;
    return (
      <View style={styles.root}>
        <View style={styles.permissionCenter}>
          <View style={styles.permissionCard}>
            <View style={styles.permissionIcon}>
              <CameraIcon size={ICON_SIZE.i32} color={COLORS.accent} />
            </View>
            <View style={styles.permissionCopy}>
              <Text style={styles.permissionEyebrow}>Camera access</Text>
              <Text style={styles.permissionTitle}>
                {settingsOnly ? 'Turn on your camera' : 'Share your workout'}
              </Text>
              <Text style={styles.deniedMessage}>
                {settingsOnly
                  ? 'Open your phone’s settings, allow Camera access for Mahi, then come back.'
                  : 'Mahi uses your camera to take the two photos in every workout post.'}
              </Text>
            </View>
            {/* Only once refused (not while the phone's own question is on its way): always a way on. */}
            {cameraDenied && (
              <Pressable
                accessibilityRole="button"
                accessibilityHint={
                  settingsOnly
                    ? 'Opens your phone’s settings'
                    : 'Shows the camera permission prompt'
                }
                style={({ pressed }) => [
                  styles.permissionButton,
                  pressed && { opacity: ALPHA.a80 },
                ]}
                onPress={() =>
                  cameraPermission.canAskAgain ? requestCameraPermission() : Linking.openSettings()
                }
              >
                <Text style={styles.permissionButtonText}>
                  {cameraPermission.canAskAgain ? 'Allow camera' : 'Open settings'}
                </Text>
              </Pressable>
            )}
            <Text style={styles.permissionNote}>
              Your camera stays off until you open this screen.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  // The small window in the preview's photo-in-photo spot: what comes second, then the first photo.
  const guide = pipGuide({
    state: captureState,
    facing,
    hasFirstPhoto: guidePhotoUri !== null,
    blocked,
    cameraGranted,
  });

  // The 0.5× / 1× lens switch (and, with video posts, Photo / Video) above the shutter.
  const lensRow = ((facing === 'back' && !!ultraWideLens) || videoOn) && !blocked;
  // FEED over the shutter (owner, 2026-10-09): on the live and the locked camera only.
  const feedCue = feedCueShows({
    gate,
    captureState,
    previewOpen: hasPreview,
    feedShown,
    drawerOpen: pullExpanded,
  });
  // Over the lens switch it's level with the small window (bottom left): it stays clear of it.
  const feedCuePlace = {
    bottom: (lensRow ? LENS_TOGGLE_TOP : SHUTTER_TOP) + FEED_CUE_GAP + lift,
    left: feedCueLeft({
      pageWidth,
      cueWidth: FEED_CUE_WIDTH,
      clearOf: lensRow && guide ? pipLeft + PIP_W : 0,
    }),
  };

  return (
    <GestureDetector gesture={doubleTapToFlip}>
      <View
        ref={rootRef}
        collapsable={false}
        style={[styles.root, { backgroundColor: themeColors(dark).bg }]}
      >
        {/* The camera layer: pulled down a little while waiting (see CameraPull). */}
        <Reanimated.View style={[styles.cameraLayer, pull.cameraStyle, pull.cardStyle]}>
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            // The saved selfie matches the mirrored preview (front camera only; photo and video).
            mirror={facing === 'front'}
            // Flash: off / on / auto as set; on the selfie side "on" lights the screen instead.
            flash={flashMode(flashChoice, facing)}
            // 0.5× ultra-wide is a back-camera-only physical lens (iOS). Only pass
            // a selectedLens when the user opted in AND we're on the back camera —
            // never feed a back-cam lens id to the selfie cam. undefined ⇒ default
            // wide-angle (1×). No-op on Android (selectedLens is iOS-only).
            selectedLens={
              facing === 'back' && useUltraWide && ultraWideLens ? ultraWideLens : undefined
            }
            onCameraReady={() => {
              refreshAvailableLenses();
              // Build 11+ has native tap to focus; build 10 (reached by OTA) doesn't.
              setNativeFocus(cameraRef.current?.isFocusAtAvailable?.() ?? false);
            }}
            onAvailableLensesChanged={(e) => setAvailableLenses(lensIds(e.lenses))}
            // Landscape capture WITHOUT a global orientation unlock. The app stays
            // portrait-locked (app.config.js orientation:'portrait' — every other
            // screen + the hand-rolled navigators hardcode portrait dimensions, so
            // a global unlock would break them). This iOS-only flag lets ONLY the
            // camera sense physical tilt and bake the matching EXIF orientation into
            // the shot: hold the phone sideways and you get a true landscape photo,
            // while the camera chrome stays upright. No-op on Android (falls back to
            // a portrait-aspect shot), no native dep, no prebuild required.
            responsiveOrientationWhenOrientationLocked
            onResponsiveOrientationChanged={(e) =>
              console.log('[CameraScreen] responsive orientation', e.orientation)
            }
            // Video posts: video mode only while the switch says Video or a hold is recording.
            // Muted until the microphone is granted, so turning to video never asks for it.
            // With video off none of these are passed: the camera is exactly today's.
            mode={videoOn ? cameraMode : undefined}
            mute={videoOn ? micStatus !== 'granted' : undefined}
            videoQuality={videoOn ? VIDEO_RECORDING.quality : undefined}
            videoBitrate={videoOn ? VIDEO_RECORDING.bitrate : undefined}
            videoStabilizationMode={videoOn ? VIDEO_RECORDING.stabilization : undefined}
          />
        </Reanimated.View>

        {/* Tap to focus: the live camera's empty area, under every control. */}
        {focusOn && (
          <GestureDetector gesture={tapToFocus}>
            <View
              style={StyleSheet.absoluteFill}
              onLayout={(e) =>
                setCameraSize({
                  width: e.nativeEvent.layout.width,
                  height: e.nativeEvent.layout.height,
                })
              }
            >
              <FocusSquare tap={focusTap?.facing === facing ? focusTap : null} />
            </View>
          </GestureDetector>
        )}

        <PointsCounter count={heldPoints ?? pointsCountNow} anchorRef={pointsTip} />

        {!blocked && (
          <OpenTagsBanner
            openTags={openTags}
            serverOffsetMs={serverOffsetMs}
            // Never posted (not even a deleted post): "Post your first Mahi.", or who tagged you.
            firstPost={hasPosted === false && tagsLoaded}
            answered={answeredTick}
            late={lateNow && latePost ? { username: latePost.tagger_username } : null}
            quiet={quietNow}
          />
        )}

        {/* The pip window rides with the camera as it shrinks into its card (owner, 2026-10-08). */}
        {guide && (
          <Reanimated.View
            style={[StyleSheet.absoluteFill, pipFollowStyle]}
            pointerEvents="box-none"
          >
            <CapturePipGuide
              guide={guide}
              photoUri={guidePhotoUri}
              photoIsVideo={guideIsVideo}
              frame={{
                left: Math.max(PIP_MARGIN, railRoom),
                top: previewPipRestTop(pageHeight, PIP_H) - lift,
                width: PIP_W,
                height: PIP_H,
              }}
            />
          </Reanimated.View>
        )}

        {/* Capture progress overlay */}
        {captureLabel && (
          <View style={styles.captureLabelWrap} accessibilityLiveRegion="polite">
            <Text style={styles.captureLabel}>{captureLabel}</Text>
          </View>
        )}

        {/* The first two times: what a tap and a hold on the shutter do (video posts only). */}
        {hintText && (
          <View style={styles.captureLabelWrap}>
            <Text style={[styles.captureLabel, styles.shutterHint]}>{hintText}</Text>
          </View>
        )}

        {/* Reactive posting: nothing to answer (or no connection to find out), so no shutter. */}
        {/* While a point flies into the counter the frost waits, so the counter stays clear. */}
        {(pullOn || gate === 'closed' || offline) && !flight && heldPoints === null ? (
          <GestureDetector gesture={pull.gesture}>
            <View style={StyleSheet.absoluteFill}>
              {/* The actions are physically behind the camera cover and only appear as it opens. */}
              <Reanimated.View
                style={[
                  styles.revealOverlay,
                  {
                    // Just under the Mahi points pill (the arrow is in the header now), so the
                    // roadmap and card fill the top half with no empty band (owner, 2026-10-08).
                    paddingTop: openTagsTop(safeTop, fontScale),
                    paddingBottom: pageHeight - pull.openOffset + SPACE.s16,
                  },
                  pull.behindStyle,
                ]}
                pointerEvents={pull.expanded ? 'box-none' : 'none'}
                accessibilityElementsHidden={!pull.expanded}
                importantForAccessibility={pull.expanded ? 'auto' : 'no-hide-descendants'}
              >
                <ScrollView
                  style={styles.waitingScroll}
                  contentContainerStyle={styles.waitingContent}
                  showsVerticalScrollIndicator={false}
                  // Doesn't scroll: an upward swipe anywhere must reach the pull and close the
                  // card (owner, 2026-10-08). The content is short (roadmap + buttons).
                  scrollEnabled={false}
                >
                  <WorkoutRoadmap
                    firstWorkoutDone={hasPosted}
                    tagged={answersATag(openTags, serverOffsetMs)}
                    captured={hasPreview}
                    onStep={onRoadmapStep}
                  />
                  {/* Invite friends: the phone's own share sheet (its Copy copies the link). */}
                  {!offline ? (
                    <View style={styles.roadmapInvite}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.roadmapInviteButton,
                          { backgroundColor: onBg.text },
                          pressed && { opacity: ALPHA.a70 },
                        ]}
                        onPress={() => void inviteMate()}
                        disabled={invitingMate}
                        accessibilityRole="button"
                        accessibilityLabel="Invite friends"
                        accessibilityHint="Makes a link and opens your share sheet. When they join, you’ll follow each other."
                        accessibilityState={{ busy: invitingMate }}
                      >
                        {invitingMate ? (
                          <ActivityIndicator color={onBg.bg} />
                        ) : (
                          <Text style={[styles.roadmapInviteText, { color: onBg.bg }]}>
                            Invite friends
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                  {gate === 'closed' || offline ? (
                    <View ref={waitingTip} style={styles.noTagsCard}>
                      <Reanimated.View style={[styles.actionStage, pull.primaryStyle]}>
                        {card.button ? (
                          <Pressable
                            style={({ pressed }) => [
                              styles.seeFeedButton,
                              { backgroundColor: onBg.text },
                              pressed && { opacity: ALPHA.a70 },
                            ]}
                            android_ripple={{ color: COLORS.offBlack }}
                            onPress={card.button.onPress}
                            disabled={card.button.busy}
                            accessibilityRole="button"
                            accessibilityLabel={card.button.label}
                            accessibilityState={{ busy: card.button.busy }}
                          >
                            {card.button.busy ? (
                              <ActivityIndicator color={onBg.bg} />
                            ) : (
                              <Text style={[styles.seeFeedText, { color: onBg.bg }]}>
                                {card.button.label}
                              </Text>
                            )}
                          </Pressable>
                        ) : null}
                      </Reanimated.View>
                      {gate === 'closed' && !offline ? (
                        <Reanimated.View style={[styles.tertiaryActions, pull.tertiaryStyle]}>
                          <Pressable
                            style={({ pressed }) => [
                              styles.seeInvites,
                              pressed && { opacity: ALPHA.a70 },
                            ]}
                            onPress={() => setInvitesOpen(true)}
                            accessibilityRole="button"
                            accessibilityLabel={
                              myInviteCount
                                ? `See your invites, ${myInviteCount}`
                                : 'See your invites'
                            }
                            accessibilityHint="Shows the links you’ve sent and who joined"
                          >
                            <Text style={[styles.seeInvitesText, { color: onBg.text }]}>
                              Your invites
                            </Text>
                            <CountBadge count={myInviteCount ?? 0} />
                          </Pressable>
                          {contactsFinder ? (
                            <Pressable
                              style={({ pressed }) => [
                                styles.seeInvites,
                                pressed && { opacity: ALPHA.a70 },
                              ]}
                              onPress={() => setFindMatesOpen(true)}
                              accessibilityRole="button"
                              accessibilityLabel="Find friends in your contacts"
                            >
                              <Text style={[styles.seeInvitesText, { color: onBg.text }]}>
                                Contacts
                              </Text>
                            </Pressable>
                          ) : null}
                        </Reanimated.View>
                      ) : null}
                    </View>
                  ) : null}
                </ScrollView>
              </Reanimated.View>
              {/* This is the front camera sheet. Pulling its arrow uncovers the card above it. */}
              {pullOn ? (
                <Reanimated.View
                  style={[
                    styles.cameraLayer,
                    styles.cameraPullCover,
                    pull.frostStyle,
                    pull.cardStyle,
                  ]}
                  pointerEvents="none"
                  accessibilityElementsHidden={pull.expanded}
                  importantForAccessibility={pull.expanded ? 'no-hide-descendants' : 'auto'}
                >
                  <BlurView
                    intensity={waitingCard ? BLUR_INTENSITY.i60 : 0}
                    tint="dark"
                    style={StyleSheet.absoluteFill}
                    pointerEvents="none"
                  />
                  <Reanimated.View
                    pointerEvents="none"
                    style={[styles.cameraEdge, pull.edgeStyle]}
                  />
                </Reanimated.View>
              ) : null}
              {/* Why it's frosted, and the live clock, on the front (fades as the drawer opens). */}
              {pullOn && !feedShown && (gate === 'closed' || offline) ? (
                <Reanimated.View
                  style={[styles.waitingNoticeSpot, noticeStyle]}
                  pointerEvents={pull.expanded ? 'none' : 'box-none'}
                >
                  <WaitingNotice
                    title={card.title}
                    line={card.line}
                    mates={waitingCard ? mates : undefined}
                    onPress={pull.toggle}
                  />
                </Reanimated.View>
              ) : null}
              {/* FEED over the shutter: swipe up or tap for the feed. In the pull's view, so a
                  swipe up that starts on it still moves the feed. */}
              {onSeeFeed && feedCue ? (
                <Reanimated.View
                  style={[styles.feedCueSpot, feedCuePlace, feedCueStyle]}
                  pointerEvents="box-none"
                >
                  <FeedCue onPress={onSeeFeed} />
                </Reanimated.View>
              ) : null}
              {/* Stays mounted while the feed is up (it hides itself once the feed moves), so it
                  doesn't hop again each time the camera comes back. */}
              <PullHandle
                // In the header row, beside the bell (the bell pill is 36 tall; this taps as 44);
                // open, it rides down to the small camera card's top edge.
                top={safeTop - (SIZE.z44 - SIZE.z36) / 2}
                openTop={pull.openOffset + SPACE.s8 - (SIZE.z44 - SIZE.z36) / 2}
                offset={pull.offset}
                openOffset={pull.openOffset}
                expanded={pull.expanded}
                anchorRef={pullTip}
                onPress={pull.toggle}
                feedProgress={feedProgress}
              />
            </View>
          </GestureDetector>
        ) : null}

        {gate === 'loading' && !offline ? (
          <View
            style={styles.gateLoading}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Checking your tags"
            accessibilityLiveRegion="polite"
          >
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.gateLoadingText}>Checking your tags…</Text>
          </View>
        ) : null}

        {/* 0.5× / 1× lens toggle — back camera only. Hidden entirely when the
          device has no ultra-wide lens (Android, or older iPhones), so it never
          offers an option we can't honour. Locked out mid-capture and after
          posting is blocked, matching the shutter gating. Sits just above the
          shutter row so it reads as a capture-config affordance. With video
          posts on, the Photo / Video switch sits beside it in the same row. */}
        {lensRow && (
          <View
            style={[styles.lensToggleWrap, lift > 0 && { bottom: LENS_TOGGLE_BOTTOM + lift }]}
            pointerEvents="box-none"
          >
            <View style={styles.toggleRow}>
              {facing === 'back' && ultraWideLens && (
                <CameraSegments
                  groupLabel="Lens"
                  segments={LENS_SEGMENTS}
                  value={useUltraWide ? 'wide' : 'normal'}
                  disabled={isCapturing}
                  onChange={(key) => {
                    const wide = key === 'wide';
                    if (wide === useUltraWide) return;
                    haptic('selection');
                    setUseUltraWide(wide);
                  }}
                  fallback={
                    <View
                      style={styles.lensToggle}
                      accessibilityRole="radiogroup"
                      accessibilityLabel="Lens"
                    >
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityLabel="Normal lens, 1×"
                        accessibilityState={{ checked: !useUltraWide, disabled: isCapturing }}
                        hitSlop={SLOP_LENS}
                        style={({ pressed }) => [
                          styles.lensOption,
                          !useUltraWide && styles.lensOptionActive,
                          pressed && { opacity: ALPHA.a80 },
                        ]}
                        disabled={isCapturing}
                        onPress={() => {
                          if (!useUltraWide) return;
                          haptic('selection');
                          setUseUltraWide(false);
                        }}
                      >
                        <Text
                          style={[
                            styles.lensOptionText,
                            !useUltraWide && styles.lensOptionTextActive,
                          ]}
                        >
                          1×
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityLabel="Wide lens, 0.5×"
                        accessibilityState={{ checked: useUltraWide, disabled: isCapturing }}
                        hitSlop={SLOP_LENS}
                        style={({ pressed }) => [
                          styles.lensOption,
                          useUltraWide && styles.lensOptionActive,
                          pressed && { opacity: ALPHA.a80 },
                        ]}
                        disabled={isCapturing}
                        onPress={() => {
                          if (useUltraWide) return;
                          haptic('selection');
                          setUseUltraWide(true);
                        }}
                      >
                        <Text
                          style={[
                            styles.lensOptionText,
                            useUltraWide && styles.lensOptionTextActive,
                          ]}
                        >
                          0.5×
                        </Text>
                      </Pressable>
                    </View>
                  }
                />
              )}
              {videoOn && (
                <CameraSegments
                  groupLabel="Photo or video"
                  segments={SHOT_SEGMENTS}
                  value={shotMode}
                  disabled={switchDisabled}
                  onChange={(m) => {
                    if (shotMode === m) return;
                    haptic('selection');
                    setShotMode(m);
                  }}
                  fallback={
                    <View
                      style={styles.lensToggle}
                      accessibilityRole="radiogroup"
                      accessibilityLabel="Photo or video"
                    >
                      {(['photo', 'video'] as const).map((m) => (
                        <Pressable
                          key={m}
                          style={({ pressed }) => [
                            styles.lensOption,
                            shotMode === m && styles.lensOptionActive,
                            pressed && { opacity: ALPHA.a80 },
                          ]}
                          disabled={switchDisabled}
                          hitSlop={SLOP_LENS}
                          accessibilityRole="radio"
                          accessibilityLabel={m === 'photo' ? 'Photo' : 'Video'}
                          accessibilityHint={
                            m === 'photo'
                              ? 'Tap the shutter for a photo. Hold it to record a video.'
                              : 'Tap the shutter to start and stop a video of up to 15 seconds.'
                          }
                          accessibilityState={{ checked: shotMode === m, disabled: switchDisabled }}
                          onPress={() => {
                            if (shotMode === m) return;
                            haptic('selection');
                            setShotMode(m);
                          }}
                        >
                          <Text
                            style={[
                              styles.lensOptionText,
                              shotMode === m && styles.lensOptionTextActive,
                            ]}
                          >
                            {m === 'photo' ? 'Photo' : 'Video'}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  }
                />
              )}
            </View>
          </View>
        )}

        {/* Can't post yet: the shutter stays, greyed with a padlock (owner, 2026-10-08). A tap
            says no and opens what to do; it fades with the notice as the drawer opens. */}
        {blocked && pullOn && !feedShown && (gate === 'closed' || offline) ? (
          <Reanimated.View
            style={[styles.controlsRow, lift > 0 && { bottom: OFFSET.o32 + lift }, noticeStyle]}
            pointerEvents={pull.expanded ? 'none' : 'box-none'}
          >
            <View style={styles.lockedShutterRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.shutterOuter,
                  styles.lockedShutter,
                  pressed && { opacity: ALPHA.a70 },
                ]}
                onPress={() => {
                  haptic('tick');
                  pull.toggle();
                }}
                accessibilityRole="button"
                accessibilityLabel={`Shutter locked. ${card.title}`}
                accessibilityHint="Shows what you can do"
              >
                <View style={[styles.shutterInner, styles.lockedShutterInner]}>
                  <LockIcon size={ICON_SIZE.i24} color={COLORS.offWhite} />
                </View>
              </Pressable>
            </View>
          </Reanimated.View>
        ) : null}

        {!blocked ? (
          <View style={[styles.controlsRow, lift > 0 && { bottom: OFFSET.o32 + lift }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Switch camera"
              style={({ pressed }) => [
                styles.flipButton,
                { opacity: captureState !== 'idle' ? ALPHA.a30 : 1 },
                pressed && { opacity: ALPHA.a70 },
              ]}
              disabled={captureState !== 'idle'}
              onPress={() => {
                haptic('flip');
                setFacing((f) => (f === 'back' ? 'front' : 'back'));
              }}
            >
              <FlipIcon color={flipColor} />
            </Pressable>

            <View ref={shutterTip} style={styles.shutterSlot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={shutterLabel({
                  videoOn,
                  mode: shotMode,
                  recording,
                  second: captureState === 'awaiting-second',
                })}
                accessibilityValue={captureStep ? { text: captureStep } : undefined}
                style={({ pressed }) => [
                  styles.shutterOuter,
                  {
                    borderColor: recording ? COLORS.danger : shutterRing,
                    shadowColor: dark ? COLORS.black : COLORS.offBlack,
                    opacity: shutterDisabled ? ALPHA.a30 : 1,
                  },
                  pressed && { opacity: ALPHA.a82 },
                ]}
                disabled={shutterDisabled}
                // Video off: exactly today's shutter (a tap, no hold).
                onPress={videoOn ? () => handleShutter('tap') : handleShutterPress}
                onLongPress={videoOn ? () => handleShutter('hold') : undefined}
                delayLongPress={videoOn ? HOLD_TO_RECORD_MS : undefined}
                onPressOut={videoOn ? handleShutterRelease : undefined}
              >
                {recording ? (
                  <View style={styles.shutterRecording} />
                ) : (
                  <View
                    style={[
                      styles.shutterInner,
                      {
                        backgroundColor:
                          videoOn && shotMode === 'video' ? COLORS.danger : shutterFill,
                      },
                    ]}
                  />
                )}
              </Pressable>
              {captureStep ? (
                <Text style={styles.captureStep} maxFontSizeMultiplier={LAYOUT.largeTextScale}>
                  {captureStep}
                </Text>
              ) : null}
            </View>

            {/* Flash — photos only, so it steps aside while the switch says Video. */}
            {videoOn && shotMode === 'video' ? (
              <View style={styles.flipButton} />
            ) : (
              <FlashButton choice={flashChoice} onPress={cycleFlash} disabled={switchDisabled} />
            )}
          </View>
        ) : null}

        <DualPhotoPreview
          frontPhoto={frontPhoto}
          rearPhoto={rearPhoto}
          onDiscard={handleDiscard}
          onPost={uploadPhotos}
          isUploading={isUploading}
          caption={caption}
          onCaptionChange={setCaption}
          taggedUsers={taggedUsers}
          onTaggedUsersChange={setTaggedUsers}
          slots={slots}
          onSlotsChange={setSlots}
          requiredTags={postRequiredTags}
          maxTags={postMaxTags}
          firstPost={hasPosted === false}
          answering={answersATag(openTags, serverOffsetMs) ? openTags.map((t) => t.username) : []}
          locationEnabled={locationEnabled}
          onToggleLocation={handleToggleLocation}
        />

        <MyInvitesSheet visible={invitesOpen} onClose={() => setInvitesOpen(false)} dark={dark} />
        <FindMatesSheet
          visible={findMatesOpen}
          onClose={() => setFindMatesOpen(false)}
          dark={dark}
        />
        {inviteSheet}

        <PointFlight
          flight={flight}
          onLanded={() => {
            setHeldPoints(null);
            hapticSequence(flight?.milestone ? ['pointsUp', 'milestone'] : ['pointsUp']);
          }}
          onDone={() => {
            setFlight(null);
            const tagged = toastAfterFlight.current;
            toastAfterFlight.current = null;
            if (tagged) useToastStore.getState().show(tagged, WAIT.toastLong);
          }}
        />

        <PointCelebration content={celebration} onClose={() => setCelebration(null)} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.ink,
  },
  pointsSpot: {
    position: 'absolute',
    right: OFFSET.o24,
  },
  pointsCounter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s6,
    minHeight: SIZE.z36,
    paddingHorizontal: SPACE.s12,
    paddingVertical: SPACE.s8,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.w1,
    borderColor: withAlpha(COLORS.accent, ALPHA.a50),
    backgroundColor: COLORS.bgDark,
  },
  pointsNumber: {
    ...TYPOGRAPHY.h3,
    color: COLORS.white,
  },
  pointsLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.offWhite,
    opacity: ALPHA.a75,
  },
  captureLabelWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
  },
  captureLabel: {
    ...TYPOGRAPHY.h3,
    color: COLORS.white,
    opacity: ALPHA.a90,
  },
  shutterHint: {
    textAlign: 'center',
    paddingHorizontal: SPACE.s32,
  },
  // No side padding: the roadmap carousel runs edge to edge; the buttons keep their own room.
  revealOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  cameraPullCover: {
    backgroundColor: withAlpha(COLORS.ink, ALPHA.a35),
    overflow: 'hidden',
  },
  cameraLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
  },
  cameraEdge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: SIZE.z2,
    backgroundColor: COLORS.accent,
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: SIZE.z4 },
    shadowOpacity: ALPHA.a40,
    shadowRadius: SHADOW_BLUR.b8,
    elevation: ELEVATION.e8,
  },
  // Reactive posting closed: one card in the middle, in the app's card style (the locked feed's
  // card, and the camera's open-tags pill: frosted, an accent outline, the accent for the icon).
  // Under the roadmap: Invite friends (the share sheet).
  roadmapInvite: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACE.s8,
    paddingHorizontal: SPACE.s32,
    marginBottom: SPACE.s8,
  },
  roadmapInviteButton: {
    flex: 1,
    maxWidth: SIZE.z320,
    minHeight: SIZE.z44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.s16,
  },
  roadmapInviteText: {
    ...TYPOGRAPHY.button,
  },
  // The notice on the frosted camera: centred, dark glass, white words.
  waitingNoticeSpot: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.s32,
  },
  // FEED over the shutter: its left and bottom come from feedCuePlace.
  feedCueSpot: {
    position: 'absolute',
  },
  waitingNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s12,
    maxWidth: SIZE.z320,
    paddingVertical: SPACE.s14,
    paddingHorizontal: SPACE.s16,
    borderRadius: RADIUS.r20,
    backgroundColor: withAlpha(COLORS.ink, ALPHA.a60),
  },
  waitingLock: {
    width: SIZE.z40,
    height: SIZE.z40,
    borderRadius: RADIUS.r20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: BORDER_WIDTH.w1,
    borderColor: COLORS.offWhite,
  },
  waitingWords: {
    flexShrink: 1,
    gap: SPACE.s3,
  },
  waitingTitle: {
    ...TYPOGRAPHY.bodyStrong,
    color: COLORS.white,
  },
  waitingLine: {
    ...TYPOGRAPHY.small,
    color: COLORS.offWhite,
  },
  noTagsCard: {
    width: '100%',
    maxWidth: SIZE.z320,
    alignItems: 'center',
    gap: SPACE.s8,
    paddingVertical: SPACE.s12,
    paddingHorizontal: SPACE.s32,
    borderRadius: RADIUS.r16,
    flexShrink: 0,
  },
  waitingScroll: { width: '100%', flex: 1 },
  waitingContent: { alignItems: 'center', paddingBottom: SPACE.s16 },
  actionStage: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: SPACE.s8,
  },
  tertiaryActions: {
    minHeight: SIZE.z44,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.s4,
  },
  // The app's one main-button style (ListState's): accent pill, dark words.
  seeFeedButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    backgroundColor: COLORS.offWhite,
    borderRadius: RADIUS.pill,
    paddingVertical: SPACE.s12,
    paddingHorizontal: SPACE.s24,
    minHeight: SIZE.z44,
    justifyContent: 'center',
  },
  seeFeedText: {
    ...TYPOGRAPHY.button,
    color: COLORS.offBlack,
  },
  // A quiet text link under the card's buttons, with a full-size tap area.
  seeInvites: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s8,
    justifyContent: 'center',
    minHeight: SIZE.z44,
    paddingHorizontal: SPACE.s12,
  },
  seeInvitesText: {
    ...TYPOGRAPHY.bodyMedium,
    color: withAlpha(COLORS.offWhite, ALPHA.a80),
  },
  controlsRow: {
    position: 'absolute',
    bottom: OFFSET.o32,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.s48,
  },
  shutterSlot: {
    width: SIZE.z130,
    height: SIZE.z72,
    alignItems: 'center',
  },
  captureStep: {
    ...TYPOGRAPHY.captionStrong,
    position: 'absolute',
    top: '100%',
    left: -SIZE.z24,
    right: -SIZE.z24,
    marginTop: SPACE.s4,
    color: COLORS.white,
    textAlign: 'center',
    textShadowColor: withAlpha(COLORS.black, ALPHA.a72),
    textShadowOffset: { width: 0, height: SIZE.z1 },
    textShadowRadius: SHADOW_BLUR.b3,
  },
  flipButton: {
    width: SIZE.z44,
    height: SIZE.z44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuter: {
    width: SIZE.z72,
    height: SIZE.z72,
    borderRadius: RADIUS.r36,
    borderWidth: BORDER_WIDTH.w2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: SIZE.z4 },
    shadowOpacity: ALPHA.a25,
    shadowRadius: SHADOW_BLUR.b10,
    elevation: ELEVATION.e8,
  },
  shutterInner: {
    width: SIZE.z58,
    height: SIZE.z58,
    borderRadius: RADIUS.r29,
  },
  // The locked shutter: the same ring, see-through inside, a padlock in the middle.
  lockedShutterRow: {
    flex: 1,
    alignItems: 'center',
  },
  lockedShutter: {
    borderColor: withAlpha(COLORS.offWhite, ALPHA.a60),
  },
  lockedShutterInner: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: withAlpha(COLORS.offWhite, ALPHA.a20),
  },
  // Recording: the round button turns into a small red square (tap or let go to stop).
  shutterRecording: {
    width: SIZE.z28,
    height: SIZE.z28,
    borderRadius: RADIUS.r8,
    backgroundColor: COLORS.danger,
  },
  // The lens toggle and (video posts) the Photo / Video switch, side by side.
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s12,
  },
  // ── 0.5× / 1× lens toggle ──────────────────────────────────────────────────
  lensToggleWrap: {
    position: 'absolute',
    bottom: LENS_TOGGLE_BOTTOM,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  lensToggle: {
    flexDirection: 'row',
    borderRadius: RADIUS.r20,
    padding: SPACE.s3,
    backgroundColor: withAlpha(COLORS.black, ALPHA.a35),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: withAlpha(COLORS.white, ALPHA.a18),
  },
  lensOption: {
    minWidth: SIZE.z44,
    minHeight: SIZE.z30,
    paddingHorizontal: SPACE.s12,
    borderRadius: RADIUS.r17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensOptionActive: {
    backgroundColor: COLORS.accent,
  },
  lensOptionText: {
    ...TYPOGRAPHY.captionMedium,
    color: withAlpha(COLORS.white, ALPHA.a70),
  },
  lensOptionTextActive: {
    color: COLORS.offBlack,
  },
  // ── Preview panel ─────────────────────────────────────────────────────────
  previewPanel: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    backgroundColor: COLORS.ink,
  },
  pip: {
    position: 'absolute',
    width: PIP_W,
    height: PIP_H,
    borderRadius: RADIUS.r12,
    overflow: 'hidden',
    borderWidth: BORDER_WIDTH.w2,
    borderColor: withAlpha(COLORS.white, ALPHA.a60),
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: SIZE.z4 },
    shadowOpacity: ALPHA.a40,
    shadowRadius: SHADOW_BLUR.b8,
    elevation: ELEVATION.e8,
  },
  pipVideo: {
    borderRadius: RADIUS.r12,
    overflow: 'hidden',
  },
  // Video posts: the sound button mirrors the discard ✕, top left.
  previewSound: {
    position: 'absolute',
    left: OFFSET.o24,
  },
  discardButton: {
    position: 'absolute',
    right: OFFSET.o24,
    width: SIZE.z36,
    height: SIZE.z36,
    borderRadius: RADIUS.r18,
    backgroundColor: withAlpha(COLORS.white, ALPHA.a90),
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardX: {
    ...GLYPH.icon,
    color: COLORS.ink,
  },
  postButtonFloat: {
    position: 'absolute',
    bottom: OFFSET.o32,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  postButton: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.r50,
    paddingVertical: SPACE.s20,
    // Room for the longest label ("Tag 2 more friends to post") on a small phone.
    paddingHorizontal: SPACE.s32,
  },
  postButtonText: {
    ...TYPOGRAPHY.pillLabel,
    color: COLORS.ink,
  },
  // "Hold up ✋" over the preview: a dim layer and one card, black and white.
  holdUpLayer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: withAlpha(COLORS.black, ALPHA.a50),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.s24,
  },
  holdUpCard: {
    width: '100%',
    maxWidth: SIZE.z320,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.r24,
    padding: SPACE.s24,
    gap: SPACE.s12,
    alignItems: 'center',
  },
  holdUpTitle: {
    ...TYPOGRAPHY.sheetTitle,
    color: COLORS.ink,
  },
  holdUpLine: {
    ...TYPOGRAPHY.small,
    color: COLORS.ink,
    textAlign: 'center',
  },
  holdUpButton: {
    alignSelf: 'stretch',
    marginTop: SPACE.s4,
    backgroundColor: COLORS.ink,
    borderRadius: RADIUS.r50,
    paddingVertical: SPACE.s16,
    alignItems: 'center',
  },
  holdUpButtonText: {
    ...TYPOGRAPHY.button,
    color: COLORS.white,
  },
  captionPill: {
    minHeight: SIZE.z36,
    paddingVertical: SPACE.s8,
    borderRadius: RADIUS.r18,
    paddingHorizontal: SPACE.s18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Without Liquid Glass: the hairline edge and dark wash that glass draws for itself.
  captionPillFill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: withAlpha(COLORS.white, ALPHA.a18),
    backgroundColor: withAlpha(COLORS.black, ALPHA.a35),
  },
  captionPillText: {
    ...TYPOGRAPHY.chipLabel,
    color: withAlpha(COLORS.white, ALPHA.a75),
  },
  // Location pill in its opted-in (ON) state — fills with the accent so the
  // explicit opt-in reads at a glance. Mirrors lensOptionActive's accent fill.
  locationPillActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  // ── Caption bottom sheet
  sheetPanel: {
    backgroundColor: COLORS.bgDark,
    borderTopLeftRadius: RADIUS.r24,
    borderTopRightRadius: RADIUS.r24,
    paddingHorizontal: SPACE.s20,
    paddingTop: SPACE.s12,
    // The closing KeyboardInset adds one more gap, so 12 here keeps 24 below Done.
    paddingBottom: SPACE.s12,
    gap: SPACE.s12,
  },
  // Tag sheet: fills the system page sheet; the results list takes the spare height.
  tagSheetPanel: {
    flex: 1,
    backgroundColor: COLORS.bgDark,
    paddingHorizontal: SPACE.s20,
    paddingTop: SPACE.s20,
    paddingBottom: SPACE.s12,
    gap: SPACE.s12,
  },
  sheetHeaderEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s8,
  },
  sheetHandle: {
    width: SIZE.z40,
    height: SIZE.z4,
    borderRadius: RADIUS.r2,
    backgroundColor: withAlpha(COLORS.white, ALPHA.a25),
    alignSelf: 'center',
    marginBottom: SPACE.s4,
  },
  sheetLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sheetLabel: {
    ...TYPOGRAPHY.sheetTitle,
    flex: 1,
    color: COLORS.offWhite,
  },
  accountabilityPrompt: {
    ...TYPOGRAPHY.body,
    color: themeColors(true).muted,
  },
  sheetCounter: {
    ...TYPOGRAPHY.caption,
    color: themeColors(true).muted,
  },
  sheetInput: {
    ...TYPOGRAPHY.input,
    minHeight: SIZE.z96,
    maxHeight: SIZE.z160,
    color: COLORS.offWhite,
    paddingVertical: SPACE.s8,
    paddingHorizontal: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: withAlpha(COLORS.white, ALPHA.a15),
  },
  // "Need an idea?" under the caption: a text link, 44 pt tall to tap.
  ideaLink: {
    alignSelf: 'flex-start',
    minHeight: SIZE.z44,
    justifyContent: 'center',
  },
  ideaLinkText: {
    ...TYPOGRAPHY.bodyMedium,
    color: COLORS.accent,
  },
  sheetDone: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.r50,
    paddingVertical: SPACE.s16,
    alignItems: 'center',
    marginTop: SPACE.s4,
  },
  sheetDoneText: {
    ...TYPOGRAPHY.button,
    color: COLORS.offBlack,
  },
  // ── Tag sheet (search + user rows)
  sheetCloseX: {
    width: SIZE.z28,
    height: SIZE.z28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseXText: {
    ...GLYPH.icon,
    color: themeColors(true).muted,
  },
  tagSearchInput: {
    ...FIELD_TEXT,
    minHeight: SIZE.z44,
    color: COLORS.offWhite,
    paddingHorizontal: SPACE.s14,
    borderRadius: RADIUS.r50,
    backgroundColor: withAlpha(COLORS.white, ALPHA.a08),
  },
  tagResultsList: {
    flex: 1,
  },
  tagEmptyText: {
    ...TYPOGRAPHY.small,
    color: themeColors(true).muted,
    textAlign: 'center',
    paddingVertical: SPACE.s16,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.s4,
    paddingVertical: SPACE.s10,
    gap: SPACE.s12,
  },
  tagRowSelected: {
    backgroundColor: withAlpha(COLORS.accent, ALPHA.a08),
    borderRadius: RADIUS.r8,
  },
  tagRowName: {
    ...TYPOGRAPHY.bodyStrong,
    color: COLORS.offWhite,
  },
  tagRowHandle: {
    ...TYPOGRAPHY.caption,
    color: themeColors(true).muted,
    marginTop: SPACE.s1,
  },
  tagRowNudge: {
    ...TYPOGRAPHY.microStrong,
    marginTop: SPACE.s2,
  },
  tagRowCheck: {
    ...GLYPH.icon,
    color: COLORS.accent,
  },
  // ── Permissions ───────────────────────────────────────────────────────────
  permissionCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.s24,
  },
  permissionCard: {
    width: '100%',
    maxWidth: SIZE.z400,
    alignItems: 'center',
    paddingHorizontal: SPACE.s24,
    paddingVertical: SPACE.s32,
    borderRadius: RADIUS.r24,
    borderWidth: BORDER_WIDTH.w1,
    borderColor: withAlpha(COLORS.offWhite, ALPHA.a15),
    backgroundColor: COLORS.surfaceDark2,
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: SIZE.z4 },
    shadowOpacity: ALPHA.a25,
    shadowRadius: SHADOW_BLUR.b12,
    elevation: ELEVATION.e8,
  },
  permissionIcon: {
    width: SIZE.z64,
    height: SIZE.z64,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: BORDER_WIDTH.w1,
    borderColor: withAlpha(COLORS.accent, ALPHA.a50),
    backgroundColor: withAlpha(COLORS.accent, ALPHA.a12),
    marginBottom: SPACE.s20,
  },
  permissionCopy: {
    alignItems: 'center',
  },
  permissionEyebrow: {
    ...TYPOGRAPHY.sectionHeader,
    color: COLORS.accent,
    marginBottom: SPACE.s4,
  },
  permissionTitle: {
    ...TYPOGRAPHY.h2,
    color: COLORS.white,
    textAlign: 'center',
    marginBottom: SPACE.s8,
  },
  deniedMessage: {
    ...TYPOGRAPHY.body,
    color: withAlpha(COLORS.offWhite, ALPHA.a80),
    textAlign: 'center',
  },
  permissionButton: {
    width: '100%',
    minHeight: SIZE.z52,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.r50,
    paddingVertical: SPACE.s14,
    paddingHorizontal: SPACE.s24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACE.s24,
  },
  permissionButtonText: {
    ...TYPOGRAPHY.button,
    color: COLORS.offBlack,
  },
  permissionNote: {
    ...TYPOGRAPHY.caption,
    color: themeColors(true).muted,
    textAlign: 'center',
    marginTop: SPACE.s16,
  },
  gateLoading: {
    position: 'absolute',
    left: SPACE.s32,
    right: SPACE.s32,
    top: '50%',
    minHeight: SIZE.z56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.s12,
    borderRadius: RADIUS.r20,
    borderWidth: BORDER_WIDTH.w1,
    borderColor: withAlpha(COLORS.offWhite, ALPHA.a15),
    backgroundColor: withAlpha(COLORS.black, ALPHA.a55),
  },
  gateLoadingText: {
    ...TYPOGRAPHY.body,
    color: COLORS.offWhite,
  },
});
