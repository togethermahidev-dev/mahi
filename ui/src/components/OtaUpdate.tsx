import React from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useOtaUpdate } from '@/hooks/useOtaUpdate';
import { UPDATE_WORDS } from '@/constants/updates';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  ALPHA,
  BORDER_WIDTH,
  COLORS,
  LAYOUT,
  RADIUS,
  SIZE,
  SPACE,
  withAlpha,
} from '@/constants/tokens';
import type { AppGate } from '@/lib/versionGate';
import { reportError } from '@/lib/sentry';

// Neither the full screen nor "Update ready" can be closed: Android's back does nothing.
const stayOpen = () => {};

/**
 * The over-the-air update screens (logic: hooks/useOtaUpdate.ts), in the look of the store
 * "Update Mahi" screen (UpdateRequiredScreen):
 *   - "Downloading update" with its real percent, then "Applying update" with the phone's spinner:
 *     a full screen nobody can close, only at a full start, never longer than
 *     UPDATE_TIMING.launchScreenMaxMs. The app restarts by itself once it is on show.
 *   - "Update ready" with only "Restart now": no "Later", can't be closed, only offered at a safe
 *     moment (lib/updateHold.ts).
 * Hidden while the store "Update Mahi" screen is up (`blocked`): only the store helps then.
 */
export default function OtaUpdate({
  gate,
  blocked,
}: {
  gate: AppGate | null;
  blocked: boolean;
}): React.JSX.Element {
  const ota = useOtaUpdate(gate);
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  // A pop-up over the whole screen measures the screen itself, not the page under it.
  const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;

  const downloading = ota.stage === 'downloading';
  const busy = !blocked && (downloading || ota.stage === 'applying');
  const ready = !blocked && !busy && ota.readyShown;

  return (
    <>
      <Modal
        testID="update-screen-modal"
        visible={busy}
        animationType={reduceMotion ? 'none' : 'fade'}
        statusBarTranslucent
        onShow={ota.onScreenShown}
        onRequestClose={stayOpen}
      >
        <View
          testID="update-screen"
          style={[styles.screen, { backgroundColor: colors.bg }]}
          accessibilityViewIsModal
        >
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {downloading ? UPDATE_WORDS.downloadTitle : UPDATE_WORDS.applyingTitle}
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>
            {downloading ? UPDATE_WORDS.downloadBody : UPDATE_WORDS.applyingBody}
          </Text>
          {downloading ? (
            <View style={styles.progress}>
              <View
                testID="update-progress"
                style={[styles.track, { borderColor: colors.text }]}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={UPDATE_WORDS.downloadTitle}
                accessibilityValue={{ min: 0, max: LAYOUT.percentFull, now: ota.percent }}
              >
                <View
                  testID="update-progress-fill"
                  style={[styles.fill, { backgroundColor: colors.text, width: `${ota.percent}%` }]}
                />
              </View>
              <Text style={[styles.percent, { color: colors.text }]} importantForAccessibility="no">
                {UPDATE_WORDS.downloadProgress(ota.percent)}
              </Text>
            </View>
          ) : (
            <ActivityIndicator
              testID="update-applying-spinner"
              style={styles.spinner}
              size="large"
              color={colors.text}
              accessibilityLabel={UPDATE_WORDS.applyingTitle}
            />
          )}
        </View>
      </Modal>

      <Modal
        testID="update-ready-modal"
        visible={ready}
        transparent
        animationType={reduceMotion ? 'fade' : 'slide'}
        statusBarTranslucent
        onRequestClose={stayOpen}
      >
        <View style={styles.scrim}>
          <View
            style={[
              styles.card,
              { backgroundColor: colors.bg, paddingBottom: bottomInset + SPACE.s32 },
            ]}
            accessibilityViewIsModal
          >
            <Text style={[styles.cardTitle, { color: colors.text }]} accessibilityRole="header">
              {UPDATE_WORDS.readyTitle}
            </Text>
            <Text style={[styles.body, { color: colors.text }]}>{UPDATE_WORDS.readyBody}</Text>
            <Pressable
              testID="update-ready-restart"
              accessibilityRole="button"
              accessibilityLabel={UPDATE_WORDS.restart}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: colors.text },
                pressed && { opacity: ALPHA.a80 },
              ]}
              onPress={ota.restart}
            >
              <Text style={[styles.buttonText, { color: colors.bg }]}>{UPDATE_WORDS.restart}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

/** A fault inside the update screens shows nothing (reported) — never a crash of the app. */
export class UpdateScreenBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    reportError(error, { flow: 'updates', action: 'screen' });
  }

  render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.s32,
  },
  title: {
    ...TYPOGRAPHY.h1,
    marginBottom: SPACE.s16,
    textAlign: 'center',
  },
  body: {
    ...TYPOGRAPHY.bodyLarge,
    textAlign: 'center',
  },
  progress: {
    alignSelf: 'stretch',
    alignItems: 'center',
    marginTop: SPACE.s28,
  },
  track: {
    alignSelf: 'stretch',
    height: SIZE.z8,
    borderWidth: BORDER_WIDTH.w1,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
  percent: {
    ...TYPOGRAPHY.caption,
    marginTop: SPACE.s12,
  },
  spinner: {
    marginTop: SPACE.s28,
  },
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: withAlpha(COLORS.black, ALPHA.a45),
  },
  card: {
    alignItems: 'center',
    paddingTop: SPACE.s32,
    paddingHorizontal: SPACE.s32,
    borderTopLeftRadius: RADIUS.r28,
    borderTopRightRadius: RADIUS.r28,
  },
  cardTitle: {
    ...TYPOGRAPHY.sheetTitle,
    marginBottom: SPACE.s12,
    textAlign: 'center',
  },
  button: {
    alignSelf: 'stretch',
    alignItems: 'center',
    marginTop: SPACE.s28,
    paddingVertical: SPACE.s16,
    borderRadius: RADIUS.r50,
  },
  buttonText: {
    ...TYPOGRAPHY.h3,
  },
});
