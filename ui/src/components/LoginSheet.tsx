import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated from 'react-native-reanimated';
import { posthog } from '@/lib/posthog';
import { clearOTP, requestIdFor, reusableSentAt, OTP_LENGTH } from '@/lib/otp';
import { sanitiseOtp } from '@/lib/otpCode';
import { logInWithCode, sendCode as askForCode, signInWithToken } from '@/api/auth';
import OtpCodeInput from '@/components/OtpCodeInput';
import KeyboardInset from '@/components/KeyboardInset';
import {
  CodeQuestion,
  HoldTight,
  ResendLink,
  TextButton,
  TickTile,
  stepText,
  useCodeClock,
} from '@/components/SignInPieces';
import { authErrorText } from '@/lib/account';
import { reportAuthError } from '@/lib/authReport';
import { stepEntering, stepExiting } from '@/onboarding/motion';
import { GLYPH, TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  BORDER_WIDTH,
  OFFSET,
  RADIUS,
  SIGN_UP_TILES,
  SIZE,
  SPACE,
  withAlpha,
} from '@/constants/tokens';
import { themeColors, useAppTheme } from '@/hooks/useAppTheme';
import { useHoldUpdateWhile } from '@/lib/updateHold';

const DOMAINS = ['gmail.com', 'icloud.com', 'outlook.com', 'yahoo.com'];
const HIT_SLOP = { top: OFFSET.o8, bottom: OFFSET.o8, left: OFFSET.o8, right: OFFSET.o8 };

interface Props {
  visible: boolean;
  onDismiss: () => void;
  onAuthComplete: () => void;
}

type Screen = 'email' | 'hold' | 'code' | 'tick';

/**
 * Log in with an emailed code, like sign-up and like Bump's (owner, 2026-12-13: no password at
 * all): "What's your email?" → "Hold tight…" while the code is emailed (send-otp, for log-in) →
 * the code, its digits dropping in as Mahi-blue tiles → login-with-code checks it and answers with
 * a one-time token → a tick pops → the token is traded for the session. Nothing on screen says
 * whether the email has an account: an unknown email gets the same code screen, which says plainly
 * that a code comes only if there's a Mahi account for the email. The code is checked with the
 * request id send-otp answered (review 2026-12-13), so nobody else can use it up.
 */
export default function LoginSheet({
  visible,
  onDismiss,
  onAuthComplete,
}: Props): React.JSX.Element {
  // No update screen while signing in (lib/updateHold.ts).
  useHoldUpdateWhile(visible, 'signin');
  const { dark } = useAppTheme();
  const bg = dark ? COLORS.bgDark : COLORS.white;
  const text = dark ? COLORS.white : COLORS.inkDeep;
  const { muted, border } = themeColors(dark);
  const iconSurface = dark
    ? withAlpha(COLORS.offWhite, ALPHA.a08)
    : withAlpha(COLORS.offBlack, ALPHA.a05);
  const red = dark ? COLORS.dangerSoft : COLORS.dangerDeep;

  const [screen, setScreen] = useState<Screen>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [codeSentAt, setCodeSentAt] = useState<number | null>(null);
  // The request id of the code on screen (send-otp's answer); checking the code needs it.
  const [requestId, setRequestId] = useState<string | null>(null);
  const clock = useCodeClock(screen === 'code' ? codeSentAt : null);
  const fieldRef = useRef<TextInputInstance>(null);
  // "Hold tight…" ends once the code has gone and the picture has left, whichever is last.
  const hold = useRef({ sent: false, heroGone: false });
  // The tick has left: the session can land (the app moves on from this screen as it does).
  const tickGone = useRef<(() => void) | null>(null);
  // A token login-with-code gave that couldn't be traded yet (no connection): Try again uses it.
  const [heldToken, setHeldToken] = useState<string | null>(null);

  // Each screen opens with its field selected; the hold and the tick have none.
  useEffect(() => {
    if (!visible) return;
    if (screen === 'hold' || screen === 'tick') Keyboard.dismiss();
    else fieldRef.current?.focus();
  }, [visible, screen]);

  const holdPartDone = (part: 'sent' | 'heroGone') => {
    hold.current = { ...hold.current, [part]: true };
    if (hold.current.sent && hold.current.heroGone) setScreen('code');
  };

  const sendCode = async () => {
    if (loading) return;
    const address = email.trim();
    if (!address) {
      setError('Enter your email.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      // The code already sent still works: back to it (asking again so soon is refused).
      const sentAt = await reusableSentAt(address, Date.now(), 'login');
      if (sentAt != null) {
        setRequestId(requestIdFor(address, 'login'));
        setCodeSentAt(sentAt);
        setScreen('code');
        return;
      }
      hold.current = { sent: false, heroGone: false };
      setScreen('hold');
      const sent = await askForCode(address, 'login');
      setRequestId(sent.requestId);
      posthog.capture('login_otp_sent');
      setOtp('');
      setHeldToken(null);
      setCodeSentAt(Date.now());
      holdPartDone('sent');
    } catch (e: any) {
      setScreen('email');
      reportAuthError(e, 'login', 'send_otp');
      setError(authErrorText(e?.message, 'send-code'));
    } finally {
      setLoading(false);
    }
  };

  // The tick pops; resolves once it has left (or after its time, should the motion not report).
  const showTick = (): Promise<void> =>
    new Promise((resolve) => {
      const fallback = setTimeout(
        () => resolve(),
        SIGN_UP_TILES.tickHoldMs + SIGN_UP_TILES.leaveMs + SIGN_UP_TILES.leaveMs
      );
      tickGone.current = () => {
        clearTimeout(fallback);
        resolve();
      };
      setScreen('tick');
    });

  // The token becomes the session; onAuthStateChange in App.tsx moves the app on.
  const signInWith = async (token: string) => {
    setError('');
    setLoading(true);
    try {
      const { userId } = await signInWithToken(token);
      setHeldToken(null);
      await clearOTP();
      posthog.capture('login_success', { user_id: userId });
      onAuthComplete();
    } catch (e: any) {
      setHeldToken(token);
      setScreen('code');
      reportAuthError(e, 'login', 'sign_in');
      setError(authErrorText(e?.message, 'login'));
    } finally {
      setLoading(false);
    }
  };

  const checkCode = async (code: string) => {
    if (loading) return;
    setError('');
    setLoading(true);
    let token: string;
    try {
      ({ tokenHash: token } = await logInWithCode({ email: email.trim(), code, requestId }));
    } catch (e: any) {
      posthog.capture('login_failed', { error: e?.message });
      reportAuthError(e, 'login', 'login_with_code');
      setError(authErrorText(e?.message, 'check-code'));
      setOtp('');
      setLoading(false);
      fieldRef.current?.focus();
      return;
    }
    setLoading(false);
    await showTick();
    await signInWith(token);
  };

  const handleOtpChange = (raw: string) => {
    const code = sanitiseOtp(raw, OTP_LENGTH);
    setOtp(code);
    setError('');
    if (code.length === OTP_LENGTH) void checkCode(code);
  };

  const handleResend = async () => {
    if (loading || clock.resendInMs > 0) return;
    setError('');
    setLoading(true);
    try {
      const sent = await askForCode(email.trim(), 'login');
      setRequestId(sent.requestId);
      setOtp('');
      setHeldToken(null);
      setCodeSentAt(Date.now());
      fieldRef.current?.focus();
    } catch (e: any) {
      reportAuthError(e, 'login', 'resend_otp');
      setError(authErrorText(e?.message, 'send-code'));
    } finally {
      setLoading(false);
    }
  };

  // Closed: back to the email next time (the sent-code record is kept, so the same email goes
  // straight back to its code).
  const handleDismiss = () => {
    setScreen('email');
    setOtp('');
    setError('');
    setLoading(false);
    setHeldToken(null);
    hold.current = { sent: false, heroGone: false };
    onDismiss();
  };

  const handleBack = () => {
    if (loading || screen === 'hold' || screen === 'tick') return;
    setError('');
    if (screen === 'code') setScreen('email');
    else handleDismiss();
  };

  const atIndex = email.indexOf('@');
  const showPills = atIndex !== -1 && email.slice(atIndex + 1).length <= 1;
  const localPart = atIndex !== -1 ? email.slice(0, atIndex + 1) : email + '@';

  const screens: Record<Screen, React.ReactNode> = {
    email: (
      <>
        <Text style={[stepText.question, { color: text }]} accessibilityRole="header">
          What’s your email?
        </Text>
        <TextInput
          ref={fieldRef}
          style={[stepText.field, { color: text }]}
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setError('');
          }}
          placeholder="you@email.com"
          placeholderTextColor={muted}
          selectionColor={COLORS.accent}
          keyboardAppearance={dark ? 'dark' : 'light'}
          keyboardType="email-address"
          // The phone offers your own addresses above the keyboard.
          textContentType="emailAddress"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => void sendCode()}
          accessibilityLabel="Email"
        />
        {showPills && (
          <View style={styles.pillRow}>
            {DOMAINS.map((domain) => (
              <Pressable
                key={domain}
                style={({ pressed }) => [
                  styles.pill,
                  { borderColor: text },
                  pressed && styles.pressed,
                ]}
                onPress={() => setEmail(localPart + domain)}
                accessibilityRole="button"
                accessibilityLabel={`Use @${domain}`}
              >
                <Text style={[styles.pillText, { color: text }]}>@{domain}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Text style={[stepText.note, { color: muted }]}>We’ll email you a code to log in.</Text>
      </>
    ),
    hold: (
      <>
        <Text style={[stepText.question, { color: text }]} accessibilityRole="header">
          Hold tight, we’re just checking it’s you…
        </Text>
        <HoldTight onGone={() => holdPartDone('heroGone')} />
      </>
    ),
    code: (
      <>
        <CodeQuestion email={email.trim()} colour={text} />
        <Text style={[stepText.note, { color: muted }]}>
          If there’s a Mahi account for this email, a code is on its way.
        </Text>
        <OtpCodeInput
          ref={fieldRef}
          value={otp}
          onChange={handleOtpChange}
          length={OTP_LENGTH}
          textColor={text}
          autoFocus
        />
        {heldToken && !loading ? (
          <TextButton label="Try again" colour={text} onPress={() => void signInWith(heldToken)} />
        ) : (
          <ResendLink
            resendInMs={clock.resendInMs}
            expired={codeSentAt != null && clock.secondsLeft === 0}
            colour={text}
            muted={muted}
            onPress={() => void handleResend()}
          />
        )}
      </>
    ),
    tick: <TickTile onGone={() => tickGone.current?.()} />,
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      // Android's back button goes back a screen, like the arrow.
      onRequestClose={handleBack}
    >
      <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: bg }]}>
        <View style={styles.topBar}>
          <Pressable
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: iconSurface, borderColor: border },
              pressed && styles.pressed,
            ]}
            onPress={handleBack}
            disabled={loading || screen === 'hold' || screen === 'tick'}
            accessibilityRole="button"
            accessibilityLabel={screen === 'email' ? 'Close' : 'Back'}
            hitSlop={HIT_SLOP}
          >
            <Text style={[styles.backArrow, { color: text }]}>‹</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          {/* Each question leaves upward as the next rises in. */}
          <Reanimated.View
            key={screen}
            entering={stepEntering}
            exiting={stepExiting}
            style={styles.screen}
          >
            {screens[screen]}
          </Reanimated.View>
          {error !== '' && (
            <Text style={[stepText.note, { color: red }]} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
          {loading && (screen === 'email' || screen === 'code') ? (
            <ActivityIndicator color={text} />
          ) : null}
        </ScrollView>
        <KeyboardInset />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { paddingHorizontal: SPACE.s20, paddingTop: SPACE.s8 },
  iconButton: {
    width: SIZE.z44,
    height: SIZE.z44,
    borderRadius: RADIUS.r22,
    borderWidth: BORDER_WIDTH.w1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backArrow: { ...GLYPH.icon },
  content: {
    paddingHorizontal: SPACE.s24,
    paddingTop: SPACE.s40,
    paddingBottom: SPACE.s24,
    gap: SPACE.s16,
  },
  screen: { gap: SPACE.s16 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.s8 },
  pill: {
    borderWidth: BORDER_WIDTH.w1_5,
    borderRadius: RADIUS.r50,
    paddingHorizontal: SPACE.s14,
    paddingVertical: SPACE.s8,
  },
  pillText: { ...TYPOGRAPHY.labelStrong },
  pressed: { opacity: ALPHA.a70 },
});
