import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';

import { executeWithFailover, fetchMediaSwatches } from '../api';
import { MONO_FONT, RADIUS, SPACE, TYPE } from '../design/tokens';
import {
  formatCount,
  getMetaParts,
  isThreadsPost,
  isVideoMedia,
  isXhsPost,
  sortMedia,
  SYSTEM_TAGS,
} from '../format';
import { tFor, useI18n } from '../i18n';
import { extractSwatches, normalizeSwatches } from '../paletteExtract';
import type { Palette } from '../theme';
import type { Locale, MediaItem, Post, ServerProfile, Tag } from '../types';
import {
  BottomSheet,
  Button,
  Chip,
  Divider,
  Icon,
  IconButton,
  ScalePressable,
} from './ui';

function formatAspectBadge(
  w: number | null | undefined,
  h: number | null | undefined,
  locale: Locale,
): string | null {
  if (!w || !h || w <= 0 || h <= 0) return null;
  const r = w / h;
  if (Math.abs(r - 1) < 0.06) return '1:1';
  if (Math.abs(r - 16 / 9) < 0.08) return '16:9';
  if (Math.abs(r - 9 / 16) < 0.06) return '9:16';
  if (Math.abs(r - 4 / 3) < 0.06) return '4:3';
  if (Math.abs(r - 3 / 4) < 0.06) return '3:4';
  if (r < 0.56) return tFor(locale, 'detail.tallBadge');
  return `${r.toFixed(2)}:1`;
}

export function DetailModal({
  visible,
  palette,
  server,
  post,
  mediaIndex,
  tags,
  onClose,
  onFilterAuthor,
  onFilterTag,
  onSaveCurrent,
  onSaveAll,
  onToast,
}: {
  visible: boolean;
  palette: Palette;
  server?: ServerProfile;
  post: Post | null;
  mediaIndex: number;
  tags: Tag[];
  onClose: () => void;
  onFilterAuthor: (handle: string) => void;
  onFilterTag: (tag: string) => void;
  onSaveCurrent: (post: Post, media: MediaItem | null) => void;
  onSaveAll: (post: Post) => void;
  onToast: (msg: string, colorDot?: string | null) => void;
}) {
  const { locale, t, formatTagName } = useI18n();
  // Keep last non-null post cached so BottomSheet plays full 190ms exit animation (P0-4)
  const lastPostRef = useRef<Post | null>(post);
  if (post) lastPostRef.current = post;
  const activePost = post ?? lastPostRef.current;

  const media = useMemo(
    () => (activePost ? sortMedia(activePost) : []),
    [activePost],
  );
  const currentMedia = media.length
    ? media[Math.min(mediaIndex, media.length - 1)]
    : null;
  const swatchUri = currentMedia
    ? isVideoMedia(currentMedia)
      ? activePost?.poster_url
      : currentMedia.url
    : activePost?.poster_url;

  const [swatches, setSwatches] = useState<string[]>([]);
  const [pickedHex, setPickedHex] = useState<string | null>(null);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
    };
  }, []);

  const currentMediaId = currentMedia?.id ?? null;
  const inlineSwatches = useMemo(
    () => normalizeSwatches(currentMedia?.swatches),
    [currentMedia?.swatches],
  );

  useEffect(() => {
    if (!visible || !activePost) return;
    let cancelled = false;
    setPickedHex(null);
    setCopiedHex(null);
    setLinkCopied(false);

    if (inlineSwatches.length > 0) {
      setSwatches(inlineSwatches);
      return;
    }

    setSwatches([]);
    const fetchRemote =
      server && typeof currentMediaId === 'number'
        ? async () => {
            const { result } = await executeWithFailover(server, (url, timeoutMs) =>
              fetchMediaSwatches(url, currentMediaId, server.apiToken, timeoutMs),
            );
            return result;
          }
        : undefined;

    void extractSwatches(swatchUri, {
      mediaId: currentMediaId,
      serverSwatches: currentMedia?.swatches,
      fetchRemote,
    }).then((cols) => {
      if (!cancelled) setSwatches(cols);
    });
    return () => {
      cancelled = true;
    };
  }, [
    visible,
    swatchUri,
    activePost,
    currentMediaId,
    currentMedia?.swatches,
    inlineSwatches,
    server,
  ]);

  if (!activePost) return null;

  const handle = activePost.author_handle?.replace(/^@/, '') || null;
  const topicTags = (activePost.tags ?? []).filter((tg) => !SYSTEM_TAGS.has(tg));
  const metaParts = getMetaParts(activePost, media, currentMedia, locale);
  const aspectLabel = formatAspectBadge(
    currentMedia?.width ?? activePost.width,
    currentMedia?.height ?? activePost.height,
    locale,
  );
  const exifParts = [aspectLabel, ...metaParts].filter((v): v is string =>
    Boolean(v),
  );
  const tagColor = (name: string) =>
    tags.find((t) => t.name === name)?.color ?? undefined;

  const handleCopy = async () => {
    await Clipboard.setStringAsync(activePost.url);
    setLinkCopied(true);
    if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
    linkTimerRef.current = setTimeout(() => setLinkCopied(false), 1600);
  };

  const handlePickSwatch = async (hex: string) => {
    setPickedHex(hex);
    setCopiedHex(hex);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedHex(null), 1600);
    await Clipboard.setStringAsync(hex);
  };

  return (
    <BottomSheet
      visible={visible}
      palette={palette}
      onClose={onClose}
      maxHeight="80%"
      header={
        <View style={styles.headerRow}>
          <View style={styles.authorRow}>
            {activePost.author_avatar ? (
              <Image
                source={{ uri: activePost.author_avatar }}
                style={[
                  styles.avatar,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.hairline,
                  },
                ]}
                contentFit="cover"
              />
            ) : (
              <View
                style={[
                  styles.avatar,
                  styles.avatarFallback,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.hairline,
                  },
                ]}
              >
                <Text style={[TYPE.caption, styles.avatarText, { color: palette.text }]}>
                  {(activePost.author_name || handle || '?').slice(0, 2).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.authorInfo}>
              <View style={styles.nameRow}>
                <Text
                  numberOfLines={1}
                  style={[TYPE.callout, styles.authorName, { color: palette.text }]}
                >
                  {activePost.author_name || handle || t('common.unknownAuthor')}
                </Text>
                {activePost.author_verified ? (
                  <Icon
                    name="check-circle"
                    size={15}
                    color={palette.info}
                  />
                ) : null}
              </View>
              {handle ? (
                <Pressable
                  onPress={() => {
                    onFilterAuthor(handle);
                    onClose();
                  }}
                >
                  <Text style={[TYPE.caption, { color: palette.muted }]}>
                    {t('detail.viewAllByHandle', { handle })}
                  </Text>
                </Pressable>
              ) : (
                <Text style={[TYPE.caption, { color: palette.subtle }]}>
                  {t('detail.archived')}
                </Text>
              )}
            </View>
          </View>
          <IconButton
            icon="close"
            variant="surface"
            palette={palette}
            color={palette.muted}
            size={32}
            iconSize={16}
            accessibilityLabel={t('detail.closeA11y')}
            onPress={onClose}
          />
        </View>
      }
      footer={
        media.length > 0 ? (
          <Button
            label={t('detail.saveCurrent')}
            icon="download"
            palette={palette}
            variant="primary"
            size="lg"
            flex
            onPress={() => {
              onSaveCurrent(activePost, currentMedia);
              onClose();
            }}
          />
        ) : undefined
      }
    >
      {activePost.text ? (
        <Text
          selectable
          style={[TYPE.body, styles.caption, { color: palette.text }]}
        >
          {activePost.text}
        </Text>
      ) : null}

      {/* 5-Color Interactive Swatch Strip (Idea 6) */}
      {swatches.length > 0 ? (
        <View
          style={[
            styles.swatchCard,
            { backgroundColor: palette.groupSurface },
          ]}
        >
          <View style={styles.swatchList}>
            {swatches.map((hex) => {
              const picked = pickedHex === hex;
              return (
                <ScalePressable
                  key={hex}
                  pressScale={0.86}
                  haptic="selection"
                  onPress={() => void handlePickSwatch(hex)}
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.copyHexA11y', { hex })}
                  contentStyle={[
                    styles.swatchRing,
                    picked && {
                      borderColor: palette.text,
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.swatchDot,
                      {
                        backgroundColor: hex,
                        borderColor: palette.hairline,
                      },
                    ]}
                  />
                </ScalePressable>
              );
            })}
          </View>
          <View style={styles.swatchReadout}>
            {copiedHex ? (
              <Icon
                name="check-circle"
                size={13}
                color={palette.success}
              />
            ) : null}
            <Text
              style={[
                TYPE.caption,
                MONO_FONT,
                styles.swatchHex,
                { color: copiedHex ? palette.text : palette.muted },
              ]}
            >
              {copiedHex
                ? t('detail.copiedHex', { hex: copiedHex })
                : (pickedHex ?? swatches[Math.min(2, swatches.length - 1)])}
            </Text>
          </View>
        </View>
      ) : null}

      {topicTags.length > 0 ? (
        <View style={styles.tagsWrap}>
          {topicTags.map((tg) => (
            <Chip
              key={tg}
              label={formatTagName(tg)}
              dotColor={tagColor(tg)}
              palette={palette}
              onPress={() => {
                onFilterTag(tg);
                onClose();
              }}
            />
          ))}
        </View>
      ) : null}

      <Divider palette={palette} variant="subtle" inset="none" />

      {/* Leica EXIF Spec Row (Idea 6) */}
      <View style={styles.metaRow}>
        <Text style={[TYPE.caption, MONO_FONT, styles.exifText, { color: palette.subtle }]}>
          {exifParts.join(' · ')}
        </Text>
        <View style={styles.stats}>
          <View style={styles.statItem}>
            <Icon name="heart" size={13} color={palette.subtle} />
            <Text style={[TYPE.caption, MONO_FONT, { color: palette.subtle }]}>
              {formatCount(activePost.favorite_count ?? 0)}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Icon
              name="comment"
              size={12}
              color={palette.subtle}
            />
            <Text style={[TYPE.caption, MONO_FONT, { color: palette.subtle }]}>
              {formatCount(activePost.reply_count ?? 0)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actions}>
        {media.length > 1 ? (
          <Button
            label={t('detail.downloadZip', { count: media.length })}
            icon="layers"
            palette={palette}
            variant="secondary"
            size="md"
            fullWidth
            onPress={() => {
              onSaveAll(activePost);
              onClose();
            }}
          />
        ) : null}

        <View style={styles.rowActions}>
          <Button
            label={linkCopied ? t('detail.linkCopied') : t('detail.copyLink')}
            icon={linkCopied ? 'check-circle' : 'link'}
            palette={palette}
            variant="secondary"
            size="md"
            flex
            onPress={() => void handleCopy()}
          />
          <Button
            label={
              isThreadsPost(activePost)
                ? t('detail.openOnThreads')
                : isXhsPost(activePost)
                  ? t('detail.openOnXhs')
                  : t('detail.openOnX')
            }
            icon="external"
            palette={palette}
            variant="secondary"
            size="md"
            flex
            onPress={() => {
              void Linking.openURL(activePost.url);
            }}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  authorRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontWeight: '700',
  },
  authorInfo: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xxs,
  },
  authorName: {
    fontWeight: '600',
    flexShrink: 1,
  },
  caption: {
    lineHeight: 24,
  },
  swatchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    borderRadius: RADIUS.lg + 2,
  },
  swatchList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  swatchRing: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  swatchReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  swatchHex: {
    fontWeight: '600',
    letterSpacing: 0.35,
  },
  exifText: {
    fontSize: 11.5,
    letterSpacing: 0.2,
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xxs,
  },
  actions: {
    gap: 9,
  },
  rowActions: {
    flexDirection: 'row',
    gap: 9,
  },
});
