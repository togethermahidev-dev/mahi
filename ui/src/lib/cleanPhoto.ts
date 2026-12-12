import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { sharedPhotoResize } from './sharedPhoto';

/**
 * Saves a picked photo again as a fresh JPEG, brought down to `maxEdge` when it is bigger. Always
 * saved again, even when no resize is needed: the photo picker can hand back the original file
 * (iPhone HEIC) or copy its EXIF onto the crop (Android), GPS included, and a fresh JPEG carries
 * no location (security lesson S-040).
 */
export async function cleanPhoto(
  picked: { uri: string; width: number | null; height: number | null },
  maxEdge: number,
  compress: number
): Promise<{ uri: string; width: number; height: number }> {
  return manipulateAsync(picked.uri, sharedPhotoResize(picked.width, picked.height, maxEdge), {
    compress,
    format: SaveFormat.JPEG,
  });
}
