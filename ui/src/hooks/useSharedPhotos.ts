import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { loadShareIntent } from '@/lib/shareIntentModule';
import {
  SHARE_KEY,
  isShareLink,
  sharedFilePaths,
  sharedPhotoProblem,
  sharedPhotos,
} from '@/lib/sharedPhoto';
import { reportError } from '@/lib/sentry';
import { useCameraRequestStore } from '@/store/cameraRequestStore';
import { useToastStore } from '@/store/toastStore';

/** Deletes the share extension's copies; a file already gone is fine. */
export function deleteSharedFiles(uris: string[]): void {
  for (const uri of uris) {
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

/**
 * Photos shared from Photos to Mahi (build 13+): opens the Camera page with them as the shots
 * (CameraScreen takes the request). A share that isn't 1–2 photos is let go: the copies are
 * deleted and a toast says why. Does nothing on builds without the share extension. Mounted once,
 * beside the push routing.
 */
export function useSharedPhotos(openCamera: () => void): void {
  const openRef = useRef(openCamera);
  useEffect(() => {
    openRef.current = openCamera;
  });

  useEffect(() => {
    const share = loadShareIntent();
    if (!share) return;
    const changed = share.addListener('onChange', ({ value }) => {
      share.clearShareIntent(SHARE_KEY);
      const verdict = sharedPhotos(value);
      if (!verdict.ok) {
        deleteSharedFiles(sharedFilePaths(value));
        const problem = sharedPhotoProblem(verdict.reason);
        if (problem) useToastStore.getState().show(problem);
        return;
      }
      useCameraRequestStore.getState().ask({ kind: 'shared-photos', photos: verdict.photos });
      openRef.current();
    });
    const take = (url: string | null) => {
      if (!isShareLink(url)) return;
      share
        .getShareIntent(url as string)
        .catch((err) => reportError(err, { flow: 'camera', action: 'getShareIntent' }));
    };
    Linking.getInitialURL()
      .then((url) => take(url ?? null))
      .catch(() => {});
    const opened = Linking.addEventListener('url', ({ url }) => take(url));
    return () => {
      changed.remove();
      opened.remove();
    };
  }, []);
}
