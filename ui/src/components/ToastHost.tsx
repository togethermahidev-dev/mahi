import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SnackbarHostRef } from '@expo/ui/jetpack-compose';
import { useToastStore } from '@/store/toastStore';
import { useAppTheme } from '@/hooks/useAppTheme';
import {
  hasNativeControls,
  loadCompose,
  type Compose,
  type ComposeModifiers,
} from '@/lib/expoUiModule';
import { toastKind, toastStays } from '@/lib/nativeSheets';
import { loadScreens } from '@/lib/screensModule';
import { toastLines } from '@/lib/toast';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  DURATION,
  ELEVATION,
  OFFSET,
  RADIUS,
  SHADOW_BLUR,
  SIZE,
  SPACE,
  WAIT,
} from '@/constants/tokens';

/**
 * Single, app-wide toast sink. Subscribes to toastStore and renders a small toast with a
 * fade/slide animation whenever `message != null`, kept clear of the phone's tab bar (and at the
 * top while the post preview is up). It can carry one button. Auto-dismisses after `durationMs`
 * (an action toast stays the longest while a screen reader is on). Mounted once near the app root.
 *
 * On iPhone builds with react-native-screens (build 11+) it is drawn in its own window above
 * everything, so a toast raised under an open sheet (comments, notifications, the tag screen) is
 * still seen. Build 10: as before, under any open sheet.
 *
 * Android with the phone's own controls: Material 3's snackbar, in the same place, with the same
 * one button and the same times (src/lib/nativeSheets.ts); TalkBack reads it. A new toast takes
 * over at once, as ours does. Older Android builds: ours, as before, under any open sheet.
 */
export function ToastHost(): React.JSX.Element | null {
  const compose = toastKind(Platform.OS, hasNativeControls()) === 'material' ? loadCompose() : null;
  return compose ? <MaterialToast compose={compose} /> : <OurToast />;
}

/** Where the toast sits: clear of the tab bar, the Camera's controls, or the preview's ×. */
function useToastPlace() {
  const room = useToastStore((s) => s.room);
  const insets = useSafeAreaInsets();
  // Above the tab bar when it shows, and above the Camera's shutter row and lens switch on the
  // Camera page; at the top, under the preview's ×, while composing.
  return room.top
    ? { top: insets.top + OFFSET.o48 + SIZE.z36 + SPACE.s12 }
    : room.camera > 0
      ? { bottom: room.tabBar + room.camera + SPACE.s8 }
      : { bottom: room.tabBar > 0 ? room.tabBar + SPACE.s8 : insets.bottom + OFFSET.o14 };
}

function MaterialToast({
  compose,
}: {
  compose: { ui: Compose; modifiers: ComposeModifiers };
}): React.JSX.Element {
  const message = useToastStore((s) => s.message);
  const id = useToastStore((s) => s.id);
  const durationMs = useToastStore((s) => s.durationMs);
  const action = useToastStore((s) => s.action);
  const hide = useToastStore((s) => s.hide);
  const place = useToastPlace();
  // A snackbar host that isn't ready yet: our own toast shows this one instead, never dropped.
  const [oursInstead, setOursInstead] = useState(false);
  // Two hosts take turns. Material has no way to close a snackbar early, so the one showing is
  // closed by drawing its host afresh (a new key), while the newest shows at once on the other,
  // which has been ready all along.
  const hosts = useRef<(SnackbarHostRef | null)[]>([null, null]);
  const turn = useRef({ active: 0, showing: false });
  const [keys, setKeys] = useState([0, 0]);
  const clear = (slot: number) => setKeys((k) => k.map((n, i) => (i === slot ? n + 1 : n)));

  useEffect(() => {
    const t = turn.current;
    if (message == null) {
      if (t.showing) clear(t.active);
      t.showing = false;
      setOursInstead(false);
      return;
    }
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const old = t.active;
    const slot = 1 - old;
    if (t.showing) clear(old);
    t.active = slot;
    t.showing = true;
    const host = hosts.current[slot];
    if (!host) {
      // Ours shows it and closes it at its own time (it reads the same toast).
      t.showing = false;
      setOursInstead(true);
      return;
    }
    setOursInstead(false);
    // Shown until we close it, at our own times (src/lib/nativeSheets.ts).
    host
      .showSnackbar({
        message,
        ...(action ? { actionLabel: action.label } : {}),
        duration: 'indefinite',
      })
      .then(
        (result) => {
          if (result !== 'actionPerformed') return;
          action?.onPress();
          if (!stale) hide();
        },
        () => {
          if (!stale) hide();
        }
      );
    const startTimer = (ms: number) => {
      timer = setTimeout(() => {
        if (!stale) hide();
      }, ms);
    };
    if (action) {
      AccessibilityInfo.isScreenReaderEnabled()
        .then((on) => {
          if (!stale) startTimer(toastStays(durationMs, true, on));
        })
        .catch(() => {
          if (!stale) startTimer(durationMs);
        });
    } else {
      startTimer(toastStays(durationMs, false, false));
    }
    return () => {
      stale = true;
      if (timer) clearTimeout(timer);
    };
  }, [message, durationMs, action, hide, id]);

  // Material's own host (not Apple's: it keeps no safe areas of its own). It stays where the
  // keyboard leaves it, as ours does.
  const { Host: MaterialHost, Box, SnackbarHost, Snackbar } = compose.ui;
  const { padding } = compose.modifiers;
  return (
    <>
      {oursInstead ? <OurToast /> : null}
      <MaterialHost
        matchContents={{ vertical: true }}
        ignoreSafeAreaKeyboardInsets
        pointerEvents={action ? 'auto' : 'none'}
        seedColor={COLORS.accent}
        style={[styles.material, place]}
      >
        <Box>
          {keys.map((key, slot) => (
            <SnackbarHost
              key={`${slot}-${key}`}
              ref={(host) => {
                hosts.current[slot] = host;
              }}
              modifiers={[padding(SPACE.s24, 0, SPACE.s24, 0)]}
            >
              <Snackbar
                containerColor={COLORS.offBlack}
                contentColor={COLORS.offWhite}
                actionContentColor={COLORS.accent}
              />
            </SnackbarHost>
          ))}
        </Box>
      </MaterialHost>
    </>
  );
}

function OurToast(): React.JSX.Element | null {
  const message = useToastStore((s) => s.message);
  const id = useToastStore((s) => s.id);
  const durationMs = useToastStore((s) => s.durationMs);
  const action = useToastStore((s) => s.action);
  const room = useToastStore((s) => s.room);
  const hide = useToastStore((s) => s.hide);
  const { colors } = useAppTheme();
  const place = useToastPlace();
  // More lines at large text, so a toast isn't cut off mid-sentence.
  const lines = toastLines(useWindowDimensions().fontScale);

  // Slides in from the edge it sits on.
  const from = room.top ? -OFFSET.o12 : OFFSET.o12;
  // Made once and kept (state, not a ref, so nothing reads a ref while drawing).
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(from));

  useEffect(() => {
    if (message == null) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // VoiceOver / TalkBack read the toast out, since it never takes focus.
    AccessibilityInfo.announceForAccessibility(
      action ? `${message} ${action.label}, button.` : message
    );

    translateY.setValue(from);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: DURATION.d180, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: DURATION.d180, useNativeDriver: true }),
    ]).start();

    const startTimer = (ms: number) => {
      timer = setTimeout(() => {
        Animated.parallel([
          Animated.timing(opacity, { toValue: 0, duration: DURATION.d180, useNativeDriver: true }),
          Animated.timing(translateY, {
            toValue: from,
            duration: DURATION.d180,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished) hide();
        });
      }, ms);
    };

    if (action) {
      // A button needs time to be found by touch reading: the most time with a screen reader.
      AccessibilityInfo.isScreenReaderEnabled()
        .then((on) => {
          if (!stale) startTimer(on ? Math.max(durationMs, WAIT.toastMax) : durationMs);
        })
        .catch(() => {
          if (!stale) startTimer(durationMs);
        });
    } else {
      startTimer(durationMs);
    }

    return () => {
      stale = true;
      if (timer) clearTimeout(timer);
    };
    // `from` follows `room.top`, which is read when the toast appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, durationMs, action, hide, id, opacity, translateY]);

  if (message == null) return null;

  const toast = (
    <View pointerEvents={action ? 'box-none' : 'none'} style={[styles.container, place]}>
      <Animated.View
        style={[
          styles.toast,
          action && styles.toastWithAction,
          {
            backgroundColor: colors.offBlack,
            opacity,
            transform: [{ translateY }],
          },
        ]}
      >
        <Text
          style={[styles.text, action && styles.textWithAction, { color: colors.offWhite }]}
          numberOfLines={lines}
        >
          {message}
        </Text>
        {action ? (
          <Pressable
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            onPress={() => {
              action.onPress();
              hide();
            }}
            accessibilityRole="button"
            accessibilityLabel={action.label}
          >
            <Text style={styles.actionText}>{action.label}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );

  // iPhone with react-native-screens: its own window, above sheets and pop-ups.
  const FullWindowOverlay = Platform.OS === 'ios' ? loadScreens()?.FullWindowOverlay : undefined;
  if (FullWindowOverlay) {
    return (
      <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
        {toast}
      </FullWindowOverlay>
    );
  }
  return toast;
}

const styles = StyleSheet.create({
  material: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: SPACE.s24,
  },
  toast: {
    maxWidth: SIZE.z420,
    paddingVertical: SPACE.s12,
    paddingHorizontal: SPACE.s18,
    borderRadius: RADIUS.r12,
    // Minimal shadow scrim — allowed hardcoded value.
    shadowColor: COLORS.black,
    shadowOpacity: ALPHA.a25,
    shadowRadius: SHADOW_BLUR.b8,
    shadowOffset: { width: 0, height: SIZE.z2 },
    elevation: ELEVATION.e4,
  },
  toastWithAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.s8,
    paddingVertical: SPACE.s4,
    paddingRight: SPACE.s4,
  },
  text: {
    ...TYPOGRAPHY.bodyMedium,
    textAlign: 'center',
  },
  textWithAction: {
    flexShrink: 1,
    textAlign: 'left',
    paddingVertical: SPACE.s8,
  },
  action: {
    minHeight: SIZE.z44,
    paddingHorizontal: SPACE.s12,
    justifyContent: 'center',
  },
  actionText: {
    ...TYPOGRAPHY.labelStrong,
    color: COLORS.accent,
  },
  pressed: {
    opacity: ALPHA.a70,
  },
});
