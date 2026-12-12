/**
 * AvatarPicker
 *
 * Displays the user's profile avatar and — when `isSelf` is true — a "+" button
 * that lets the owner replace it with a new photo.
 *
 * ## Hooks used
 * - `useState`                               react
 * - `useCallback`                            react
 * - `ImagePicker.useCameraPermissions`       expo-image-picker
 * - `ImagePicker.useMediaLibraryPermissions` expo-image-picker
 *
 * ## Upload flow
 * 1. User taps "+" → `handleEditPress` shows an ActionSheet (iOS) or Alert (Android).
 * 2. Selection routes to `handleCamera` or `handleLibrary`.
 * 3. Both run the shared permission guard before launching the native picker.
 * 4. On image selection, `processAndUpload` is called (awaited to prevent parallel uploads):
 *    a. Sets `localUri` for an optimistic preview.
 *    b. Reads the file as Base64 via `FileSystem.readAsStringAsync`.
 *    c. Decodes to an ArrayBuffer and uploads to the Supabase `avatars` bucket
 *       at path `{userId}/avatar.jpg` with `upsert: true`.
 *    d. Calls `updateAvatarUrl` to persist the stable public URL to `profiles.avatar_url`.
 *    e. Calls `onUpdate` with a cache-busted URL so React Native Image re-renders
 *       immediately (the base URL is stable; `?t=` is in-memory only).
 *
 * ## Permissions
 * - If permission is denied and `canAskAgain` is true, requests it before opening the picker.
 * - If permanently denied, shows an Alert in plain words with an "Open settings" deep-link.
 *
 * ## Related files
 * - `@/api/profile`   — `updateAvatarUrl(userId, url)` writes to `profiles` table
 * - `@/lib/supabase`  — Supabase client (anon key, RLS enforced server-side)
 * - Supabase Storage  — `avatars` bucket, public, RLS: foldername[1] = auth.uid()
 */

import React, { useState, useCallback, useRef } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  StyleSheet,
  Text,
  Pressable,
  View,
  type ViewInstance,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AVATAR_MAX_EDGE, sharedPhotoResize } from '@/lib/sharedPhoto';
import { decode } from 'base64-arraybuffer';
import { supabase } from '@/lib/supabase';
import { reportError } from '@/lib/sentry';
import { updateAvatarUrl } from '@/api/profile';
import AvatarViewer from '@/components/AvatarViewer';
import { NativeIcon } from '@/components/ScreenIcons';
import type { MorphSource } from '@/lib/morph';
import { TYPOGRAPHY } from '@/constants/typography';
import {
  COLORS,
  ALPHA,
  ELEVATION,
  OFFSET,
  RADIUS,
  SHADOW_BLUR,
  SIZE,
  SPACE,
  withAlpha,
} from '@/constants/tokens';

// ─── Types ───────────────────────────────────────────────────────────────────

interface AvatarPickerProps {
  /** Current avatar URL from `profiles.avatar_url`, or null if not set. */
  avatarUrl: string | null;
  /** When true renders the "+" edit button. Pass `userId === profile.id`. */
  isSelf: boolean;
  /** Authenticated user's UUID — used as the storage folder prefix. */
  userId: string;
  /** Theme colors forwarded from the parent screen. */
  colors: { bg: string; text: string; muted: string };
  /**
   * Called after a successful upload with the new cache-busted URL.
   * The caller should spread this into the Zustand profile: `setProfile({ ...profile, avatar_url: newUrl })`.
   */
  onUpdate: (newUrl: string) => void;
}

type PermissionKind = 'camera' | 'photos';

/** What the refused-permission alert says, in plain words (lower-case "settings", as the buttons). */
const PERMISSION_TEXT: Record<PermissionKind, { title: string; message: string }> = {
  camera: {
    title: 'Mahi can’t use your camera',
    message: 'To take a profile photo, let Mahi use your camera in settings.',
  },
  photos: {
    title: 'Mahi can’t see your photos',
    message: 'To add a profile photo, let Mahi use your photos in settings.',
  },
};

/** Said when you pick a new profile photo: it needn't be your face, and who can see it. */
const PHOTO_HINT =
  'Any photo that’s you: your face, your trainers, your dog. Everyone on Mahi can see it.';

// ─── Hook: useAvatarUpload ────────────────────────────────────────────────────

/**
 * Encapsulates all upload logic so `AvatarPicker` stays a thin presentation layer.
 *
 * @returns `{ uploading, localUri, handleEditPress }`
 */
function useAvatarUpload(userId: string, onUpdate: (url: string) => void) {
  const [uploading, setUploading] = useState(false);
  const [localUri, setLocalUri] = useState<string | null>(null);

  // expo-image-picker permission hooks — separate from expo-camera's hooks.
  // These are scoped to ImagePicker usage and do not interfere with CameraScreen.
  const [cameraPermission, requestCameraPermission] = ImagePicker.useCameraPermissions();
  const [libraryPermission, requestLibraryPermission] = ImagePicker.useMediaLibraryPermissions();

  /**
   * Shows a non-blocking alert directing the user to the phone's settings. Only shown once the
   * phone won't ask again, so "in settings" is the one way left. Words use the names the phone
   * uses ("camera", "photos"), not "media library".
   */
  const showPermissionAlert = useCallback((type: PermissionKind) => {
    const { title, message } = PERMISSION_TEXT[type];
    Alert.alert(title, message, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => Linking.openSettings() },
    ]);
  }, []);

  /**
   * Core upload pipeline. Must be awaited by callers to prevent parallel uploads.
   *
   * Steps: read file → base64 → ArrayBuffer → Supabase Storage → DB update → notify parent.
   */
  const processAndUpload = useCallback(
    async (picked: { uri: string; width: number; height: number }) => {
      setLocalUri(picked.uri); // optimistic preview
      setUploading(true);
      let step = 'resize';
      let bytes: number | undefined;
      try {
        // Brought down to AVATAR_MAX_EDGE: every list downloads this photo for a small circle.
        const resize = sharedPhotoResize(picked.width, picked.height, AVATAR_MAX_EDGE);
        const uri = resize.length
          ? (await manipulateAsync(picked.uri, resize, { compress: 0.8, format: SaveFormat.JPEG }))
              .uri
          : picked.uri;
        step = 'read';
        // Read as Base64 (matches the pattern used in CameraScreen.tsx)
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const buffer = decode(base64);
        bytes = buffer.byteLength;
        step = 'upload';

        // Deterministic path — upsert overwrites the previous avatar in-place.
        const storagePath = `${userId}/avatar.jpg`;

        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(storagePath, buffer, {
            contentType: 'image/jpeg',
            upsert: true,
          });
        if (uploadError) throw uploadError;

        // Stable public URL written to DB. Cache-buster applied in-memory only
        // so RN Image always re-renders after re-upload without polluting the DB
        // with ephemeral timestamps.
        const publicUrl = supabase.storage.from('avatars').getPublicUrl(storagePath).data.publicUrl;

        step = 'saveUrl';
        const { error: dbError } = await updateAvatarUrl(userId, publicUrl);
        if (dbError) throw dbError;

        onUpdate(`${publicUrl}?t=${Date.now()}`);
        setLocalUri(null); // clear optimistic preview; parent now holds the persisted URL
      } catch (e) {
        reportError(e, { flow: 'profile', action: 'uploadAvatar', extra: { userId, step, bytes } });
        // No clean-up: the file path never changes, so the stored file is the photo the profile
        // already shows (the old one if the upload failed). Deleting it broke the current photo.
        setLocalUri(null);
        Alert.alert('Couldn’t update your photo', 'Check your connection and try again.');
      } finally {
        setUploading(false);
      }
    },
    [userId, onUpdate]
  );

  /**
   * Shared permission guard.
   * Returns `true` if the permission is (or becomes) granted, `false` otherwise.
   */
  const ensurePermission = useCallback(
    async (
      permission: ImagePicker.PermissionResponse | null,
      request: () => Promise<ImagePicker.PermissionResponse>,
      type: PermissionKind
    ): Promise<boolean> => {
      let perm = permission;
      if (!perm?.granted) {
        if (perm?.canAskAgain) {
          perm = await request();
        }
        if (!perm?.granted) {
          showPermissionAlert(type);
          return false;
        }
      }
      return true;
    },
    [showPermissionAlert]
  );

  /** Opens the native camera. Awaits upload to prevent parallel requests. */
  const handleCamera = useCallback(async () => {
    const ok = await ensurePermission(cameraPermission, requestCameraPermission, 'camera');
    if (!ok) return;

    // The same square crop as the library, so the circle shows what was framed.
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchCameraAsync({
        mediaTypes: 'images',
        quality: 0.8,
        allowsEditing: true,
        aspect: [1, 1],
      });
    } catch (e) {
      reportError(e, { flow: 'profile', action: 'openCamera' });
      Alert.alert(
        'Couldn’t open the camera',
        'Try again. If it keeps happening, close and reopen Mahi.'
      );
      return;
    }
    if (!result.canceled && result.assets[0]) {
      await processAndUpload(result.assets[0]);
    }
  }, [cameraPermission, requestCameraPermission, ensurePermission, processAndUpload]);

  /** Opens the native media library with a 1:1 crop. Awaits upload to prevent parallel requests. */
  const handleLibrary = useCallback(async () => {
    const ok = await ensurePermission(libraryPermission, requestLibraryPermission, 'photos');
    if (!ok) return;

    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        quality: 0.8,
        allowsEditing: true,
        aspect: [1, 1],
      });
    } catch (e) {
      reportError(e, { flow: 'profile', action: 'openLibrary' });
      Alert.alert(
        'Couldn’t open your photos',
        'Try again. If it keeps happening, close and reopen Mahi.'
      );
      return;
    }
    if (!result.canceled && result.assets[0]) {
      await processAndUpload(result.assets[0]);
    }
  }, [libraryPermission, requestLibraryPermission, ensurePermission, processAndUpload]);

  /**
   * Entry point for the "+" button.
   * Uses `ActionSheetIOS` on iOS for native feel; falls back to `Alert` on Android.
   */
  const handleEditPress = useCallback(() => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          message: PHOTO_HINT,
          options: ['Cancel', 'Take photo', 'Choose from library'],
          cancelButtonIndex: 0,
        },
        (i) => {
          if (i === 1) handleCamera();
          else if (i === 2) handleLibrary();
        }
      );
    } else {
      Alert.alert('Profile photo', PHOTO_HINT, [
        { text: 'Take photo', onPress: handleCamera },
        { text: 'Choose from library', onPress: handleLibrary },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  }, [handleCamera, handleLibrary]);

  return { uploading, localUri, handleEditPress };
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AvatarPicker({
  avatarUrl,
  isSelf,
  userId,
  colors,
  onUpdate,
}: AvatarPickerProps): React.JSX.Element {
  const { uploading, localUri, handleEditPress } = useAvatarUpload(userId, onUpdate);

  // The full-screen viewer — presentation only, so it stays in the component rather than the
  // upload hook. Only opens when there is a real image to show.
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerSource, setViewerSource] = useState<MorphSource | null>(null);
  const avatarRef = useRef<ViewInstance>(null);

  // Show local optimistic preview while uploading, otherwise the persisted URL.
  const displayUri = localUri ?? avatarUrl;

  return (
    <View style={styles.container}>
      {/* Avatar — image or person silhouette placeholder.
          Tapping a real image opens it full screen (pinch to zoom, swipe to close). The
          silhouette has nothing to show: on your own profile it adds a photo instead. */}
      {displayUri ? (
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel="View profile photo"
          ref={avatarRef}
          onPress={() => {
            setViewerSource(null);
            if (!avatarRef.current) {
              setViewerOpen(true);
              return;
            }
            avatarRef.current.measureInWindow((x, y, width, height) => {
              if (width > 0 && height > 0) {
                setViewerSource({
                  x,
                  y,
                  width,
                  height,
                  uri: displayUri,
                  borderRadius: width / 2,
                });
              }
              setViewerOpen(true);
            });
          }}
          style={({ pressed }) => pressed && { opacity: ALPHA.a90 }}
        >
          <Image source={{ uri: displayUri }} style={styles.avatar} />
        </Pressable>
      ) : (
        <Pressable
          disabled={!isSelf || uploading}
          onPress={handleEditPress}
          accessible={isSelf}
          accessibilityRole="button"
          accessibilityLabel="Add profile photo"
          style={({ pressed }) => [
            styles.avatar,
            styles.fallback,
            { backgroundColor: colors.muted },
            pressed && { opacity: ALPHA.a90 },
          ]}
        >
          {/* The empty photo: Apple's solid person on iPhone; the drawing elsewhere. */}
          <NativeIcon icon="avatar" size={SIZE.z48} color={withAlpha(colors.bg, ALPHA.a90)}>
            <Svg width={SIZE.z48} height={SIZE.z48} viewBox="0 0 24 24" fill="none">
              <Path
                d="M12 12C14.21 12 16 10.21 16 8C16 5.79 14.21 4 12 4C9.79 4 8 5.79 8 8C8 10.21 9.79 12 12 12Z"
                fill={colors.bg}
                opacity={ALPHA.a90}
              />
              <Path
                d="M12 14C8.13 14 5 17.13 5 21H19C19 17.13 15.87 14 12 14Z"
                fill={colors.bg}
                opacity={ALPHA.a90}
              />
            </Svg>
          </NativeIcon>
        </Pressable>
      )}

      {/* Upload spinner overlay */}
      {uploading && (
        <View style={styles.uploadOverlay}>
          <ActivityIndicator color={COLORS.white} />
        </View>
      )}

      {/* Edit button — visible only to the profile owner, hidden while uploading.
          Rendered as a sibling ON TOP of the avatar's Pressable (separate
          absolute hit area) so its "+" tap opens the picker and is NOT swallowed
          by the avatar's enlarge tap. */}
      {isSelf && !uploading && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={displayUri ? 'Change profile photo' : 'Add profile photo'}
          style={({ pressed }) => [styles.editButton, pressed && { opacity: ALPHA.a80 }]}
          onPress={handleEditPress}
          // Ten points of slop all round make the small button 44 pt to tap.
          hitSlop={OFFSET.o10}
        >
          <Text style={styles.editLabel}>Edit</Text>
        </Pressable>
      )}

      {/* Full screen: pinch to zoom; swipe away, ✕ or back to close. */}
      <AvatarViewer
        uri={viewerOpen ? displayUri : null}
        source={viewerSource}
        onClose={() => setViewerOpen(false)}
        label="Your profile photo"
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    position: 'relative',
  },
  avatar: {
    width: SIZE.z96,
    height: SIZE.z96,
    borderRadius: RADIUS.r48,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  uploadOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: RADIUS.r48,
    backgroundColor: withAlpha(COLORS.black, ALPHA.a45),
    alignItems: 'center',
    justifyContent: 'center',
  },
  editButton: {
    position: 'absolute',
    bottom: -OFFSET.o4,
    right: -OFFSET.o4,
    width: SIZE.z48,
    height: SIZE.z28,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: ELEVATION.e3,
    shadowColor: COLORS.black,
    shadowOpacity: ALPHA.a25,
    shadowRadius: SHADOW_BLUR.b3,
    shadowOffset: { width: 0, height: SIZE.z1 },
  },
  editLabel: {
    ...TYPOGRAPHY.captionStrong,
    color: COLORS.offBlack,
  },
});
