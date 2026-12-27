import { memo } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { SPACE, TYPE } from '../../design/tokens';
import { useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import type { MediaItem, Post } from '../../types';
import { Icon, IconButton, ScalePressable } from '../ui';

export const FeedSlideFooter = memo(function FeedSlideFooter({
  post,
  handle,
  displayName,
  cleanCaption,
  currentMedia,
  safeIdx,
  bottomInset,
  palette,
  focusMode,
  chromeOpacity,
  chromeShiftY,
  onFilterAuthor,
  onSaveCurrent,
  onOpenDetail,
}: {
  post: Post;
  handle: string | null;
  displayName: string;
  cleanCaption: string;
  currentMedia: MediaItem | null;
  safeIdx: number;
  bottomInset: number;
  palette: Palette;
  focusMode: boolean;
  chromeOpacity: Animated.AnimatedInterpolation<number>;
  chromeShiftY: Animated.AnimatedInterpolation<number>;
  onFilterAuthor: (handle: string) => void;
  onSaveCurrent: (post: Post, media: MediaItem | null) => void;
  onOpenDetail: (post: Post, mediaIndex: number) => void;
}) {
  const { t } = useI18n();

  return (
    <Animated.View
      pointerEvents={focusMode ? 'none' : 'auto'}
      style={[
        styles.creditFooter,
        {
          paddingBottom: Math.max(14, bottomInset + 4),
          opacity: chromeOpacity,
          transform: [{ translateY: chromeShiftY }],
        },
      ]}
    >
      <View style={styles.creditRow}>
        <ScalePressable
          pressScale={0.94}
          haptic="selection"
          disabled={!handle}
          onPress={() => {
            if (handle) onFilterAuthor(handle);
          }}
          hitSlop={4}
          accessibilityRole={handle ? 'button' : undefined}
          accessibilityLabel={
            handle ? t('slide.viewAuthorPostsA11y', { handle }) : displayName
          }
          style={styles.creditAuthorFlex}
          contentStyle={styles.creditAuthorBtn}
        >
          {post.author_avatar ? (
            <Image
              source={{ uri: post.author_avatar }}
              contentFit="cover"
              style={[
                styles.creditAvatar,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.hairline,
                },
              ]}
            />
          ) : (
            <View
              style={[
                styles.creditAvatar,
                styles.creditAvatarFallback,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.hairline,
                },
              ]}
            >
              <Text
                style={[
                  TYPE.micro,
                  styles.creditAvatarText,
                  { color: palette.text },
                ]}
              >
                {displayName.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
          <Text
            numberOfLines={1}
            style={[TYPE.callout, styles.creditName, { color: palette.text }]}
          >
            {displayName}
          </Text>
          {post.author_verified ? (
            <Icon name="check-circle" size={13} color={palette.info} />
          ) : null}
          {handle && post.author_name ? (
            <Text
              numberOfLines={1}
              style={[
                TYPE.caption,
                styles.creditHandle,
                { color: palette.subtle },
              ]}
            >
              @{handle}
            </Text>
          ) : null}
        </ScalePressable>

        <View style={styles.creditActions}>
          <IconButton
            icon="download"
            iconSize={17}
            size={34}
            color={palette.muted}
            palette={palette}
            accessibilityLabel={t('slide.saveMediaA11y')}
            onPress={() => onSaveCurrent(post, currentMedia)}
          />
          <IconButton
            icon="more"
            iconSize={17}
            size={34}
            color={palette.muted}
            palette={palette}
            accessibilityLabel={t('slide.viewDetailsA11y')}
            onPress={() => onOpenDetail(post, safeIdx)}
          />
        </View>
      </View>

      {cleanCaption ? (
        <Pressable
          onPress={() => onOpenDetail(post, safeIdx)}
          hitSlop={{ top: 4, bottom: 6, left: 0, right: 0 }}
          accessibilityRole="button"
          accessibilityLabel={t('slide.viewFullCaptionA11y')}
        >
          <Text
            numberOfLines={2}
            style={[
              TYPE.subhead,
              styles.creditCaption,
              { color: palette.muted },
            ]}
          >
            {cleanCaption}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  creditFooter: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.xs,
    gap: 4,
  },
  creditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  creditAuthorFlex: {
    flex: 1,
    minWidth: 0,
  },
  creditAuthorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minWidth: 0,
  },
  creditActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginRight: -6,
    flexShrink: 0,
  },
  creditAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  creditAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  creditAvatarText: {
    fontWeight: '700',
    fontSize: 9,
  },
  creditName: {
    fontWeight: '600',
    flexShrink: 1,
  },
  creditHandle: {
    fontWeight: '400',
    flexShrink: 2,
  },
  creditCaption: {
    lineHeight: 20,
    fontWeight: '400',
  },
});
