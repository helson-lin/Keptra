import { Linking, Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { getPostDownloadUrl } from './api';
import { isVideoMedia } from './format';
import { tCurrent } from './i18n';
import type { MediaItem, Post } from './types';

function guessExtension(item: MediaItem): string {
  const fromUrl = item.url.split('?')[0].split('.').pop()?.toLowerCase();
  if (fromUrl && /^[a-z0-9]{2,5}$/.test(fromUrl)) return fromUrl;
  if (isVideoMedia(item)) return 'mp4';
  if (item.mime?.includes('png')) return 'png';
  if (item.mime?.includes('webp')) return 'webp';
  return 'jpg';
}

export async function saveMediaItem(
  item: MediaItem,
  postId: string,
): Promise<{ ok: boolean; message: string }> {
  if (Platform.OS === 'web') {
    try {
      const a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.download = `keptra-${postId}.${guessExtension(item)}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, message: tCurrent('save.downloadStarted') };
    } catch {
      await Linking.openURL(item.url);
      return { ok: true, message: tCurrent('save.linkOpened') };
    }
  }

  const ext = guessExtension(item);
  const filename = `keptra_${postId}_${Date.now()}.${ext}`;
  const target = new File(Paths.cache, filename);

  let localUri: string;
  try {
    const downloaded = await File.downloadFileAsync(item.url, target, {
      idempotent: true,
    });
    localUri = downloaded.uri;
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? tCurrent('save.downloadFailedDetail', { detail: err.message })
          : tCurrent('save.downloadFailed'),
    };
  }

  try {
    const perm = await requestPermissionsAsync(true);
    if (perm.granted) {
      await Asset.create(localUri);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      return { ok: true, message: tCurrent('save.savedToPhotos') };
    }
  } catch {
    /* fallback to share sheet */
  }

  try {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(localUri);
      return { ok: true, message: tCurrent('save.shareSheetOpened') };
    }
  } catch {
    /* fall through */
  }

  return { ok: false, message: tCurrent('save.photosPermissionDenied') };
}

export async function downloadPostBundle(
  baseUrl: string,
  post: Post,
  apiToken?: string,
): Promise<{ ok: boolean; message: string }> {
  const url = getPostDownloadUrl(baseUrl, post.id, apiToken);
  try {
    if (Platform.OS === 'web') {
      const a = document.createElement('a');
      a.href = url;
      a.download = `keptra-${post.id}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, message: tCurrent('save.bundleStarted') };
    }
    await Linking.openURL(url);
    return { ok: true, message: tCurrent('save.bundleOpenedBrowser') };
  } catch {
    return { ok: false, message: tCurrent('save.bundleFailed') };
  }
}
