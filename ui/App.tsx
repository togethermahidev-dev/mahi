import React, { useState, useCallback, useEffect } from 'react';
import { ActivityIndicator, AppState, LogBox, Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';

// Suppress known harmless development warnings
LogBox.ignoreLogs(['Tried to register two views with the same name', 'RNDateTimePicker']);
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
// One face each, from its own folder: the package's index would pull all 18 faces into the update.
import { Montserrat_400Regular } from '@expo-google-fonts/montserrat/400Regular';
import { Montserrat_500Medium } from '@expo-google-fonts/montserrat/500Medium';
import { Montserrat_600SemiBold } from '@expo-google-fonts/montserrat/600SemiBold';
import { FONTS } from '@/constants/fonts';

import SplashScreenComponent from '@/screens/SplashScreen';
import WelcomeScreen from '@/screens/WelcomeScreen';
import InAppAnimationScreen from '@/screens/InAppAnimationScreen';
import HorizontalNavigator from '@/screens/HorizontalNavigator';
import TabsNavigator from '@/screens/TabsNavigator';
import { nativeTabsAvailable } from '@/lib/nativeTabs';
import { hasNativeScreens } from '@/lib/screensModule';
import { supabase } from '@/lib/supabase';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useAuthStore,
  useUserStore,
  useFeedStore,
  useMessagesStore,
  useConversationStore,
  useNotificationsStore,
  useProfilePostsStore,
  useFollowStore,
  useFollowRequestStore,
  useSuggestStore,
  useBlockStore,
  useSocialStore,
  usePushStore,
  useTagStore,
  useInviteStore,
  useChromeStore,
  useSignUpStore,
} from '@/store';
import { rehydrateTheme } from '@/store/themeStore';
import { useIdentityStore } from '@/store/identityStore';
import { useCameraRequestStore } from '@/store/cameraRequestStore';
import { usePurchasesStore } from '@/store/purchasesStore';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useInviteLink } from '@/hooks/useInviteLink';
import { useLiveTag } from '@/hooks/useLiveTag';
import { useOnboardingActivity } from '@/hooks/useOnboardingActivity';
import { onboardingPage, type OnboardingStage } from '@/lib/onboardingActivity';
import { trackOnboarding } from '@/lib/onboardingTracker';
import { primeSetupSteps, setupStepNow, type SetupStep } from '@/lib/setupSteps';
import OnboardingFlow from '@/onboarding/OnboardingFlow';
import { dropSavedSignUp } from '@/lib/signUpResume';
import { useAppleExtras } from '@/hooks/useAppleExtras';
import { useWidgetRefresh } from '@/lib/widgetRefreshTask';
import { getAppGate, getProfile, signOut, updateTimezone } from '@/api';
import { gateVerdict, type AppGate } from '@/lib/versionGate';
import { APP_BUILD, APP_VERSION } from '@/lib/appBuild';
import UpdateRequiredScreen from '@/components/UpdateRequiredScreen';
import OtaUpdate, { UpdateScreenBoundary } from '@/components/OtaUpdate';
import { setUpdateSpot, type UpdateSpot } from '@/lib/updateHold';
import AccountStanding from '@/components/AccountStanding';
import WelcomeCards from '@/components/WelcomeCards';
import CreateAccountSheet from '@/components/CreateAccountSheet';
import ListState from '@/components/ListState';
import {
  PROFILE_LOAD_ERROR,
  socialProvider,
  profileStep,
  type ProfileStatus,
} from '@/lib/appleSignIn';
import MissMoment from '@/components/MissMoment';
import InviteConfirmSheet from '@/components/InviteConfirmSheet';
import PushPrimer from '@/components/PushPrimer';
import PrivacyChoiceStep from '@/components/PrivacyChoiceStep';
import { useCoachBlock } from '@/hooks/useCoachMarks';
import { reportError, Sentry } from '@/lib/sentry';
import { posthog } from '@/lib/posthog';
import { syncAnalyticsIdentity } from '@/lib/analytics';
import { clearSavedMedia } from '@/lib/savedMedia';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ToastHost } from '@/components/ToastHost';
import { ObserveReady, withObserveRoot } from '@/lib/observeModule';

/** The phone's own tab bar on builds that have it (build 11+), else the swipe pages. */
function MainNavigator(): React.JSX.Element {
  return nativeTabsAvailable(Platform.OS, hasNativeScreens()) ? (
    <TabsNavigator />
  ) : (
    <HorizontalNavigator />
  );
}

// Prevent the native OS splash from auto-hiding before our custom one is drawn.
SplashScreen.preventAutoHideAsync();

/**
 * Keep the profile's time zone in step with the phone's, so the server dates
 * posts in the user's local day. Fire-and-forget: a failure only means the
 * server keeps using the previous zone.
 */
function syncTimezone(userId: string, current: string): void {
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!deviceTz || deviceTz === current) return;
  updateTimezone(userId, deviceTz).then(({ error }) => {
    if (error) {
      reportError(error, {
        flow: 'auth',
        action: 'updateTimezone',
        extra: { timezone: deviceTz, previous: current },
      });
    }
  });
}

/**
 * Hydrate all per-user state after a session is established. Shared by the
 * cold-start getSession() path and the onAuthStateChange path so the
 * profile-fetch + store-sync logic lives in exactly one place. Each store sync
 * guards against duplicate/concurrent work, so calling this twice on cold start
 * (getSession + INITIAL_SESSION event) is safe.
 */
async function hydrateForUser(
  userId: string,
  onProfile: (status: ProfileStatus) => void
): Promise<void> {
  try {
    // One retry for a bad signal: an Apple or Google account whose read fails gets an error step.
    let { data, error } = await getProfile(userId);
    if (error) ({ data, error } = await getProfile(userId));
    if (error) reportError(error, { flow: 'auth', action: 'getProfile', extra: { userId } });
    // A new Apple or Google account has no profile row yet; App then shows the profile steps.
    onProfile(error ? 'error' : data ? 'present' : 'missing');
    if (data) {
      if (data.is_banned) {
        signOut()
          .then(({ error: signOutError }) => {
            if (signOutError) reportError(signOutError, { flow: 'auth', action: 'signOutBanned' });
          })
          .catch((err) => reportError(err, { flow: 'auth', action: 'signOutBanned' }));
        return;
      }
      useUserStore.getState().setProfile(data);
      syncTimezone(userId, data.timezone);
    }
  } catch (err) {
    // Never let the profile fetch reject silently (e.g. revoked/expired session).
    console.error('[App] hydrateForUser getProfile failed', err);
    onProfile('error');
    reportError(err, { flow: 'auth', action: 'getProfile', extra: { userId } });
  }

  // Background-hydrate stores (non-blocking). Each guards against duplicate work. The feed and
  // the open tags also drive the camera's posting gate, so they load here, not on a screen.
  useFeedStore.getState().sync();
  useTagStore.getState().syncOpenTags();
  useMessagesStore.getState().sync();
  useNotificationsStore.getState().sync(userId);
  useBlockStore.getState().sync(userId);
}

function App(): React.JSX.Element {
  const [splashDone, setSplashDone] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  // The setup screens after an account is made on this phone, like Bump's (owner, 2026-12-13;
  // src/onboarding): the mates card, permissions, share link, mates, accountable. Whether they are
  // owed is read once while the splash is up, so no blank page shows before the intro.
  const [setupRead, setSetupRead] = useState(false);
  const [setupDone, setSetupDone] = useState(false);
  // The setup screens were shown this time: their last one said the rules, so no welcome cards.
  const [justSetUp, setJustSetUp] = useState(false);
  // Onboarding, in order (owner, 2026-10-09): setup screens (when owed) → intro animation →
  // welcome cards → public or private → turn on notifications (switch `push-core`) → camera. Each
  // page opens once the one before is out of the way, and says when it is settled itself.
  const [welcomeSettled, setWelcomeSettled] = useState(false);
  const [privacySettled, setPrivacySettled] = useState(false);
  const [pushSettled, setPushSettled] = useState(false);
  // Every onboarding page is done.
  const onboardingSettled = welcomeSettled && privacySettled && pushSettled;
  // One-time tips, the tag reminder and the camera's permission question wait until then.
  useCoachBlock(!onboardingSettled);
  const [fontsLoaded] = useFonts({
    [FONTS.regular]: Montserrat_400Regular,
    [FONTS.medium]: Montserrat_500Medium,
    [FONTS.semiBold]: Montserrat_600SemiBold,
  });

  const { session, isLoading, setSession, setIsLoading } = useAuthStore();
  // What the first profile read found: a new Apple or Google account (no profile yet) goes through
  // the profile steps before the app.
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('loading');
  const profileId = useUserStore((s) => s.profile?.id);

  // Invite links: one that opened the app, one that arrives while it's running, and the
  // claim once there's an account to claim it for.
  useInviteLink();
  // A mate's tag on the lock screen and the home-screen widget (build 13+, switch `live-tag`);
  // ended and cleared on sign-out.
  useLiveTag();
  // Build 13's iPhone extras: their switches, written where the extensions can read them.
  useAppleExtras();
  // The widget and Live Activity, refreshed in the background (build 13+).
  useWidgetRefresh();
  const [blockingGate, setBlockingGate] = useState<AppGate | null>(null);
  // The gate as read, also when it lets this build in: it can require a newer over-the-air update.
  const [appGate, setAppGate] = useState<AppGate | null>(null);
  const { colorScheme, colors } = useAppTheme();

  // Restore persisted session on cold start + handle all auth events (sign in,
  // sign out, token refresh). autoRefreshToken + persistSession are already
  // enabled on the supabase client via AsyncStorage in src/lib/supabase.ts.
  useEffect(() => {
    // Rehydrate theme preference before any screen renders
    rehydrateTheme().catch((err) =>
      reportError(err, { flow: 'settings', action: 'rehydrateTheme', level: 'warning' })
    );

    supabase.auth.getSession().then(({ data: { session: s }, error }) => {
      if (error) reportError(error, { flow: 'auth', action: 'getSession' });
      setSession(s);
      setIsLoading(false);
      // Load the profile and hydrate stores on cold-start restore
      if (s?.user) hydrateForUser(s.user.id, setProfileStatus);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setIsLoading(false);

      if (s?.user) {
        hydrateForUser(s.user.id, setProfileStatus);
        // The account id only: no email goes to Sentry (docs/security.md).
        Sentry.setUser({ id: s.user.id });
        void syncAnalyticsIdentity(s.user);
        // Re-evaluate feature flags for the now-identified user.
        posthog
          .reloadFeatureFlagsAsync()
          .catch((err) =>
            reportError(err, { flow: 'flags', action: 'reloadFeatureFlags', level: 'warning' })
          );
      } else {
        setProfileStatus('loading');
        useUserStore.getState().reset();
        useFeedStore.getState().reset();
        useMessagesStore.getState().reset();
        useConversationStore.getState().reset();
        useNotificationsStore.getState().reset();
        useProfilePostsStore.getState().reset();
        useFollowStore.getState().reset();
        useFollowRequestStore.getState().reset();
        useSuggestStore.getState().reset();
        useBlockStore.getState().reset();
        useSocialStore.getState().reset();
        usePushStore.getState().reset();
        useTagStore.getState().reset();
        useInviteStore.getState().reset();
        useChromeStore.getState().reset();
        useCameraRequestStore.getState().reset();
        useIdentityStore.getState().reset();
        // Logs RevenueCat out only if it was configured (flag `purchases`); otherwise a no-op.
        usePurchasesStore.getState().reset();
        void clearSavedMedia();
        Sentry.setUser(null);
        // Forgets the account only if this phone was carrying one: a signed-out launch keeps
        // its one anonymous id instead of counting as a new person every time.
        void syncAnalyticsIdentity(null);
      }
    });

    // One foreground listener for what expires: the feed's lock and the open tags.
    const foreground = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !useAuthStore.getState().user) return;
      useFeedStore.getState().sync(true);
      useTagStore.getState().syncOpenTags();
    });

    return () => {
      subscription.unsubscribe();
      foreground.remove();
    };
  }, []);

  useEffect(() => {
    primeSetupSteps()
      .catch((err) => reportError(err, { flow: 'setup', action: 'prime', level: 'warning' }))
      .finally(() => setSetupRead(true));
  }, []);

  // Update gate: checked on every launch, signed in or not. A failed or slow check never
  // blocks, and the gate stays switched off on the server until the owner turns it on.
  useEffect(() => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
    getAppGate(Platform.OS).then(({ data, error }) => {
      if (error) {
        reportError(error, {
          flow: 'settings',
          action: 'getAppGate',
          level: 'warning',
          extra: { platform: Platform.OS, rpc: 'get_app_gate' },
        });
      }
      setAppGate(data);
      if (gateVerdict({ version: APP_VERSION, build: APP_BUILD }, data) === 'blocked')
        setBlockingGate(data);
    });
  }, []);

  // Reset camera gate on sign-out so returning users always see the animation
  useEffect(() => {
    if (!session) {
      setShowCamera(false);
      setIntroDone(false);
      setSetupDone(false);
      setJustSetUp(false);
      setWelcomeSettled(false);
      setPrivacySettled(false);
      setPushSettled(false);
    }
  }, [session]);

  const onSplashLayout = useCallback(() => {
    SplashScreen.hideAsync()
      .catch((err) => reportError(err, { flow: 'startup', action: 'hideSplash' }))
      .finally(() => setSplashDone(true));
  }, []);

  const provider = session ? socialProvider(session.user) : null;
  // This app run is finishing its own email sign-up: no profile screens meanwhile.
  const savingSignUp = useSignUpStore((s) => s.saving);
  const signUpStep = session
    ? profileStep({
        social: provider != null,
        status: profileStatus,
        hasProfile: profileId === session.user.id,
        savingSignUp,
      })
    : 'app';

  // Signed in: a half-finished sign-up with nothing left to reopen is deleted from the keychain (an
  // email one at once; an Apple or Google one once its profile exists, or for any other account).
  const signedInId = session?.user.id ?? null;
  const signedInEmail = session?.user.email ?? null;
  const hasProfile = signedInId != null && profileId === signedInId;
  useEffect(() => {
    if (signedInId) {
      void dropSavedSignUp({ userId: signedInId, hasProfile, email: signedInEmail });
    }
  }, [signedInId, hasProfile, signedInEmail]);

  // The setup screens show for a signed-in account that owes them, before the intro animation.
  const inSetup =
    !!session && signUpStep === 'app' && !setupDone && setupStepNow(session.user.id) != null;
  // Each setup screen moves the tracker itself (until the tracker knows the setup's names, a cast).
  const socialAccount = provider != null;
  const onSetupStep = useCallback(
    (step: SetupStep) => trackOnboarding(step as OnboardingStage, socialAccount),
    [socialAccount]
  );
  const finishSetupScreens = useCallback((shown: boolean) => {
    setSetupDone(true);
    setJustSetUp(shown);
  }, []);
  // The lock-screen and Dynamic Island onboarding tracker follows the pages after sign-up too (the
  // sign-up screens move it themselves) and ends with the first post (useOnboardingActivity.ts).
  const postedBefore = useUserStore((s) => s.profile?.has_posted_before ?? null);
  useOnboardingActivity(
    onboardingPage({
      // Never while the setup screens are up: they report their own step.
      ready: !!session && signUpStep === 'app' && introDone && !inSetup,
      welcomeSettled,
      privacySettled,
      pushSettled,
      postedBefore,
    }),
    provider != null
  );

  // Where the update screens may appear (lib/updateHold.ts): never over sign-up or onboarding.
  const starting = !splashDone || !fontsLoaded || isLoading || !setupRead;
  let updateSpot: UpdateSpot;
  if (starting) updateSpot = 'starting';
  else if (blockingGate) updateSpot = 'blocked';
  else if (!session) updateSpot = 'welcome';
  else if (signUpStep === 'profile') updateSpot = 'signup';
  else if (signUpStep !== 'app' || inSetup || !introDone) updateSpot = 'starting';
  else updateSpot = onboardingSettled ? 'app' : 'onboarding';
  useEffect(() => setUpdateSpot(updateSpot), [updateSpot]);

  let content: React.JSX.Element;

  // Keep the custom splash on screen while fonts load, the session is restoring or whether setup
  // is owed is being read
  if (starting) {
    content = (
      <>
        <SplashScreenComponent onLayout={onSplashLayout} />
        <StatusBar style="light" />
      </>
    );
  } else if (blockingGate) {
    content = (
      <>
        <UpdateRequiredScreen
          minimum={blockingGate.min_version}
          storeUrl={blockingGate.store_url}
          message={blockingGate.message}
        />
        <ObserveReady />
        <StatusBar style="auto" />
      </>
    );
  } else if (session && signUpStep === 'wait') {
    // A signed-in Apple or Google account while its profile loads: a plain wait, never the camera first.
    content = (
      <>
        <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.muted} />
        </View>
        <StatusBar style="auto" />
      </>
    );
  } else if (session && signUpStep === 'error') {
    // An Apple or Google account whose profile couldn't be read (tried twice): say so, with Try again,
    // rather than let it into the app where posting would quietly do nothing.
    const userId = session.user.id;
    content = (
      <>
        <View style={{ flex: 1, backgroundColor: colors.bg }}>
          <ListState
            kind="error"
            dark={colorScheme === 'dark'}
            title={PROFILE_LOAD_ERROR.title}
            line={PROFILE_LOAD_ERROR.body}
            actionLabel={PROFILE_LOAD_ERROR.button}
            onAction={() => {
              setProfileStatus('loading');
              void hydrateForUser(userId, setProfileStatus);
            }}
          />
        </View>
        <StatusBar style="auto" />
      </>
    );
  } else if (session && signUpStep === 'profile') {
    // An account with no profile (a new Apple or Google account, or an email account whose
    // sign-up was cut off): the profile steps, pre-filled with the name it gave or the saved
    // sign-up. Cancel signs out, back to the welcome screen.
    content = (
      <>
        <View style={{ flex: 1, backgroundColor: colors.bg }} />
        <CreateAccountSheet
          visible
          socialUserId={session.user.id}
          socialProvider={provider}
          onDismiss={() => {
            signOut()
              .then(({ error }) => {
                if (error) reportError(error, { flow: 'signup', action: 'appleCancelSignOut' });
              })
              .catch((err) => reportError(err, { flow: 'signup', action: 'appleCancelSignOut' }));
          }}
          onAuthComplete={() => {}}
        />
        <ObserveReady />
        <StatusBar style="auto" />
      </>
    );
  } else if (session && inSetup) {
    content = (
      <>
        <OnboardingFlow
          userId={session.user.id}
          onFinished={finishSetupScreens}
          onStep={onSetupStep}
        />
        <ObserveReady />
        <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      </>
    );
  } else if (session) {
    content = (
      <>
        {showCamera && <MainNavigator />}
        {showCamera && <ObserveReady />}
        {introDone && (
          <>
            <WelcomeCards
              userId={session.user.id}
              onSettled={setWelcomeSettled}
              skip={justSetUp}
            />
            <PrivacyChoiceStep after={welcomeSettled} onSettled={setPrivacySettled} />
            <PushPrimer after={welcomeSettled && privacySettled} onSettled={setPushSettled} />
            <AccountStanding userId={session.user.id} />
            <MissMoment userId={session.user.id} />
            <InviteConfirmSheet userId={session.user.id} />
          </>
        )}
        {!introDone && (
          <InAppAnimationScreen
            onReveal={() => setShowCamera(true)}
            onComplete={() => setIntroDone(true)}
          />
        )}
        <StatusBar style={!introDone ? 'light' : colorScheme === 'dark' ? 'light' : 'dark'} />
      </>
    );
  } else {
    content = (
      <>
        {/* onAuthComplete is a no-op — onAuthStateChange above drives the
            screen transition. The prop exists for WelcomeScreen's exit animation. */}
        <WelcomeScreen onAuthComplete={() => {}} />
        <ObserveReady />
        <StatusBar style="auto" />
      </>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          {content}
          <ToastHost />
          {/* Over-the-air updates: Downloading → Applying → restart, or "Update ready". */}
          <UpdateScreenBoundary>
            <OtaUpdate gate={appGate} blocked={blockingGate != null} />
          </UpdateScreenBoundary>
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

// Start-up timing on builds that have it (src/lib/observeModule.ts); the app unchanged otherwise.
export default withObserveRoot(App);
