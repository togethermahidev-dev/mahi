// app.config.js
/** The brand colour (COLORS.accent in src/constants/tokens.ts; designTokens.test.ts checks they match). */
const ACCENT = '#59c2d7';
// The middle of the splash picture (assets/splash.png, the app icon's own gradient): behind the
// picture on iPhone, and Android's whole splash (Android 12+ allows only a plain colour there).
const SPLASH_BACKGROUND = '#27cacc';

/**
 * Why Mahi would read motion. Only the Android camera reads the tilt sensor (CameraScreen.tsx),
 * to turn a photo taken sideways the right way up; the iPhone never asks. One text for the two
 * plugins that write the same iPhone key, so whichever runs last says the same thing.
 */
const MOTION_TEXT =
  'Mahi uses your phone’s motion sensor to tell when you hold it sideways, so your workout photos come out the right way up.';

/** One entry of the iPhone privacy manifest: never used for tracking. */
const collected = (type, linked, purposes) => ({
  NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${type}`,
  NSPrivacyCollectedDataTypeLinked: linked,
  NSPrivacyCollectedDataTypeTracking: false,
  NSPrivacyCollectedDataTypePurposes: purposes.map((p) => `NSPrivacyCollectedDataTypePurpose${p}`),
});

/** @type {import('expo/config').ExpoConfig} */
const config = {
  name: 'Mahi',
  slug: 'mahi',
  owner: 'togethermahis-organization',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  scheme: 'mahi',
  extra: {
    eas: {
      projectId: 'e05bad51-f352-464e-b344-78d7d60b5ce4',
    },
    // Read back from each over-the-air update (src/lib/otaUpdate.ts isRequired): every update is
    // sent required (installed at the next full start behind "Downloading update") unless it is
    // published with MAHI_UPDATE_OPTIONAL=1, which only offers "Update ready".
    update: { mandatory: process.env.MAHI_UPDATE_OPTIONAL !== '1' },
  },
  plugins: [
    'expo-dev-client',
    'expo-updates',
    'expo-font',
    'expo-status-bar',
    // Start-up timing (src/lib/observeModule.ts): how long Mahi takes to open and to become
    // usable, sent from release builds only. expo-insights (no plugin) counts app opens.
    'expo-observe',
    ['expo-sensors', { motionPermission: MOTION_TEXT }],
    // Expo SDK 58 uses the UIKit scene life cycle by default, which apps built with the iOS 27 SDK
    // need to launch on iOS 27 (SDK 57 needed expo-build-properties' enableSceneSupport for it).
    'expo-build-properties',
    '@react-native-community/datetimepicker',
    // The sign-in session's keychain (src/lib/sessionStorage.ts). On Android it keeps its data out
    // of Auto Backup; no Face ID text, as Mahi never asks for Face ID.
    ['expo-secure-store', { configureAndroidBackup: true, faceIDPermission: false }],
    // Sign in with Apple (build 13+; src/lib/appleAuthModule.ts). Adds the capability.
    'expo-apple-authentication',
    // Google sign-in (build 14+; src/lib/googleAuthModule.ts, switch `auth-google-signin`). Adds
    // the URL scheme Google's sheet returns to: the iPhone OAuth client ID turned around. Must
    // match GOOGLE_IOS_CLIENT_ID in src/lib/googleSignIn.ts (a test checks).
    [
      '@react-native-google-signin/google-signin',
      {
        iosUrlScheme: 'com.googleusercontent.apps.951153820499-2ci6or7hpikj9ga6cfv8ajt8vs488dgf',
      },
    ],
    ['expo-notifications', { color: ACCENT, defaultChannel: 'default' }],
    // Mahi's own Swift (build 13+): the Control Centre / lock screen button "Post a workout" (iOS
    // 18+, switch `control-post-workout`), added to the widget extension below, and its intents,
    // in the app too; the App Shortcuts "Post a workout in Mahi", "Open my invites in Mahi", "Find
    // friends on Mahi" (switch `siri-shortcuts`), in the app only. Must stay ABOVE expo-widgets
    // (see the plugin's notes).
    './modules/mahi-apple-extras/app.plugin.js',
    // Invite buttons for Snapchat and Instagram (switch `social-invites`): lets Mahi ask whether
    // each app is on the phone (iPhone URL schemes, Android <queries>).
    './modules/mahi-social-share/app.plugin.js',
    // Long press on the app icon: Post a workout, Find mates, Messages (switch `quick-actions`,
    // src/hooks/useQuickActions.ts). Each only opens a page. iPhone icons are SF Symbols.
    'expo-quick-actions',
    // A mate's tag on the lock screen and Dynamic Island (Live Activity) and a home-screen widget
    // (build 13+; src/widgets/liveTagWidgets.tsx). Adds the widget extension target, the App Group
    // both share, and NSSupportsLiveActivities. The widget's name must match createWidget's.
    [
      'expo-widgets',
      {
        bundleIdentifier: 'com.mahi.app.widgets',
        groupIdentifier: 'group.com.mahi.app',
        widgets: [
          {
            name: 'MahiTag',
            displayName: 'Mahi',
            description: 'A friend’s tag and how long you have left, or your Mahi points.',
            ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
          },
        ],
      },
    ],
    // iOS wakes Mahi now and then (15 minutes at the least) to refresh the widget and the Live
    // Activity (build 13+; src/lib/widgetRefreshTask.ts).
    // Adds the "processing" background mode and the task's identifier.
    'expo-background-task',
    // Share one or two photos from Photos to Mahi (build 13+;
    // src/hooks/useSharedPhotos.ts). Adds the share extension com.mahi.app.share-extension,
    // shown as "Post to Mahi", in the same App Group. Photos only, at most two; iPhone only.
    [
      'expo-share-intent',
      {
        iosActivationRules: { NSExtensionActivationSupportsImageWithMaxCount: 2 },
        iosAppGroupIdentifier: 'group.com.mahi.app',
        iosShareExtensionName: 'Post to Mahi',
        disableAndroid: true,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Mahi uses your photos so you can pick a profile photo.',
      },
    ],
    [
      'expo-contacts',
      {
        contactsPermission:
          'Mahi uses your contacts to find friends already on Mahi and to invite the ones who aren’t. If you text someone an invite, Mahi keeps their name and number with that invite.',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: 'Mahi uses your camera to take your workout photos and videos.',
        microphonePermission: 'Mahi uses the microphone to record sound in your workout videos.',
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Mahi uses your location to optionally tag where a post was taken.',
        // Mahi never asks for precise location (posts keep a rounded place), but the plugin would
        // otherwise add its generic text for it.
        locationFullAccuracyPermission:
          'Mahi uses your location only to tag roughly where a post was taken, when you choose to.',
        motionUsagePermission: MOTION_TEXT,
        // Mahi only ever asks while it's in use: no "always" wording for App Review to ask about
        // (security review, 2026-10-15). false leaves the key out.
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
      },
    ],
    [
      '@sentry/react-native/expo',
      {
        organization: 'mahi-org',
        project: 'react-native',
        url: 'https://sentry.io/',
      },
    ],
    // Didit identity checks (flag identity-verification, dormant in build 11). NFC passport
    // reading off, automatic capture on: no NFC capability, entitlement or usage text needed.
    // The plugin's preferred keys; its legacy iosNfcEnabled/androidNfcEnabled: false would give
    // Android the smaller 'core' variant (manual capture) instead.
    [
      '@didit-protocol/sdk-react-native',
      { iosVariant: 'autodetection', androidVariant: 'autodetection' },
    ],
    [
      'expo-splash-screen',
      {
        backgroundColor: SPLASH_BACKGROUND,
        dark: {
          backgroundColor: SPLASH_BACKGROUND,
        },
        // iPhone: the picture fills the screen edge to edge (pinned to every side, cropped to
        // fit), the same way src/screens/SplashScreen.tsx shows it. SDK 58 does this only
        // through the full-screen image setting; its default is a small centred logo.
        ios: {
          image: './assets/splash.png',
          enableFullScreenImage_legacy: true,
          resizeMode: 'cover',
        },
      },
    ],
  ],
  ios: {
    // iPhone only: the app was never checked on an iPad (store review, owner's standing rule).
    supportsTablet: false,
    bundleIdentifier: 'com.mahi.app',
    // Sign in with Apple entitlement (EAS turns the capability on for com.mahi.app).
    usesAppleSignIn: true,
    // One build number for every lane (eas.json appVersionSource "local"). Moved only by
    // `pnpm release:prepare`, never by hand or by EAS.
    buildNumber: '14',
    // Invite, shared-post and profile links open the app when it is installed.
    // Needs apple-app-site-association served from that domain.
    associatedDomains: ['applinks:togethermahi.com', 'applinks:www.togethermahi.com'],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription: 'Mahi uses your camera to take your workout photos and videos.',
      NSMicrophoneUsageDescription:
        'Mahi uses the microphone to record sound in your workout videos.',
      NSPhotoLibraryUsageDescription: 'Mahi uses your photos so you can pick a profile photo.',
      NSLocationWhenInUseUsageDescription:
        'Mahi uses your location to optionally tag where a post was taken.',
      NSMotionUsageDescription: MOTION_TEXT,
      // No NSUserTrackingUsageDescription: nothing in the app asks to track (no App Tracking
      // Transparency prompt, no advertising ID). Takes effect at the next native build.
    },
    // The app's own privacy manifest (each package adds its own too). No tracking. Linked = tied
    // to the account. Keep it in step with the App Store privacy answers.
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyAccessedAPITypes: [
        {
          // CA92.1: the app's own settings. 1C8F.1: the App Group shared with the App Clip, the
          // widget and the share extension.
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
          NSPrivacyAccessedAPITypeReasons: ['CA92.1', '1C8F.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
          NSPrivacyAccessedAPITypeReasons: ['C617.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime',
          NSPrivacyAccessedAPITypeReasons: ['35F9.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace',
          NSPrivacyAccessedAPITypeReasons: ['E174.1'],
        },
      ],
      NSPrivacyCollectedDataTypes: [
        // The account: email, first name and username, the account id, date of birth, the phone
        // number asked at sign-up.
        collected('EmailAddress', true, ['AppFunctionality']),
        collected('Name', true, ['AppFunctionality']),
        collected('PhoneNumber', true, ['AppFunctionality']),
        collected('UserID', true, ['AppFunctionality', 'Analytics']),
        collected('OtherDataTypes', true, ['AppFunctionality']),
        // Workout photos and videos (with their sound), and messages between mates.
        collected('PhotosorVideos', true, ['AppFunctionality']),
        collected('AudioData', true, ['AppFunctionality']),
        collected('EmailsOrTextMessages', true, ['AppFunctionality']),
        // Captions, comments and the bio.
        collected('OtherUserContent', true, ['AppFunctionality']),
        // Recent searches (the people searched for), kept on the server.
        collected('SearchHistory', true, ['AppFunctionality']),
        // Find friends: hashed numbers and emails; a texted invite keeps that name and number.
        collected('Contacts', true, ['AppFunctionality']),
        // A post's place, rounded to about a kilometre (2 decimal places), only when chosen.
        collected('CoarseLocation', true, ['AppFunctionality']),
        // Crash reports and speed (crash reporter, start-up timing) and in-app analytics.
        collected('CrashData', true, ['AppFunctionality']),
        collected('PerformanceData', true, ['AppFunctionality', 'Analytics']),
        collected('ProductInteraction', true, ['Analytics']),
        // Start-up timing's own install id and device details, not tied to the account.
        collected('DeviceID', false, ['AppFunctionality', 'Analytics']),
        collected('OtherDiagnosticData', false, ['AppFunctionality']),
      ],
    },
  },
  updates: {
    url: 'https://u.expo.dev/e05bad51-f352-464e-b344-78d7d60b5ce4',
    checkAutomatically: 'ON_LOAD',
    // Open at once from the code already on the phone; the launch check runs behind the app and
    // an update it finds shows "Downloading update" (src/hooks/useOtaUpdate.ts). Native: takes
    // effect from the next build.
    fallbackToCacheTimeout: 0,
    enableBsdiffPatchSupport: true,
  },
  // Follows `version`, so an OTA reaches exactly the builds of that version. Never set by hand.
  runtimeVersion: { policy: 'appVersion' },
  android: {
    // Same number as ios.buildNumber, every lane. Moved only by `pnpm release:prepare`.
    versionCode: 14,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: ACCENT,
    },
    edgeToEdgeEnabled: true,
    predictiveBackGestureEnabled: false,
    // No Android backups of Mahi's data (the sign-in session lives in secure-store; see its
    // plugin above). Takes effect at the next native build.
    allowBackup: false,
    // Never granted, even if a package asks: Mahi only reads contacts, never draws over other
    // apps, never tracks your activity and never asks for your precise location.
    blockedPermissions: [
      'android.permission.WRITE_CONTACTS',
      'android.permission.SYSTEM_ALERT_WINDOW',
      // The camera reads only the tilt sensor, which needs no permission.
      'android.permission.ACTIVITY_RECOGNITION',
      // Approximate location only: a post keeps its place to about a kilometre, so precise
      // location is never asked for, and nothing reads location in the background.
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
    ],
    // The Android half of the same invite, post and profile links. Needs
    // web/public/.well-known/assetlinks.json on the domain, with this app's signing fingerprints.
    // The trailing slash keeps other pages (/privacy, /index…) in the browser.
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: 'togethermahi.com', pathPrefix: '/i/' },
          { scheme: 'https', host: 'www.togethermahi.com', pathPrefix: '/i/' },
          { scheme: 'https', host: 'togethermahi.com', pathPrefix: '/p/' },
          { scheme: 'https', host: 'www.togethermahi.com', pathPrefix: '/p/' },
          { scheme: 'https', host: 'togethermahi.com', pathPrefix: '/u/' },
          { scheme: 'https', host: 'www.togethermahi.com', pathPrefix: '/u/' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    favicon: './assets/favicon.png',
  },
};

// ─── App Clip (build 13+) — begin ─────────────────────────────────────────────────────────────
// Invite links (togethermahi.com/i/<token>) on an iPhone without Mahi open a tiny native App Clip
// (clip/MahiClip, SwiftUI, bundle id com.mahi.app.Clip) with "Get Mahi". Its own
// '@bacons/apple-targets' entry reads only ./clip, so it never picks up (or doubles) targets in
// ./targets read by any other entry. The app gets `appclips:` too, as Apple asks for both.
// Off: remove the App Clip experience in App Store Connect.
config.plugins.push(['@bacons/apple-targets', { root: './clip', appleTeamId: '733RLXDJNY' }]);
config.ios.associatedDomains.push('appclips:togethermahi.com');
// ─── App Clip — end ───────────────────────────────────────────────────────────────────────────

module.exports = config;
