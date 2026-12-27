import { memo, useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ImageLoadEventData } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import { RADIUS, TYPE } from '../../design/tokens';
import { useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import type { MediaItem } from '../../types';
import { Icon, ProgressiveImage } from '../ui';

export const MIN_STAGE_RATIO = 0.56; // 9:16 soft clamp prevents skinny tall bookmark strips
export const MAX_STAGE_RATIO = 1.91;

export function getDisplayRatio(item?: MediaItem | null, fallbackRatio = 1): number {
  const raw =
    item?.width && item?.height && item.width > 0 && item.height > 0
      ? item.width / item.height
      : fallbackRatio;
  return Math.max(MIN_STAGE_RATIO, Math.min(MAX_STAGE_RATIO, raw));
}

/**
 * Aspect-ratio fitted image frame with soft 9:16 clamping for ultra-tall
 * infographics/palettes, tap-to-lightbox, long-press Gallery Focus, and
 * hairline border overlay. Zero corner buttons so artwork corners stay 100% pure.
 */
export const TightImageFrame = memo(function TightImageFrame({
  item,
  maxWidth,
  maxHeight,
  palette,
  onPress,
  onLongPress,
  onPressOut,
  onRatioResolved,
}: {
  item: MediaItem;
  maxWidth: number;
  maxHeight: number;
  palette: Palette;
  onPress: () => void;
  onLongPress: () => void;
  onPressOut: () => void;
  onRatioResolved?: (ratio: number) => void;
}) {
  const { t } = useI18n();
  const [loadedRatio, setLoadedRatio] = useState<number | null>(null);

  const rawRatio =
    item.width && item.height && item.width > 0 && item.height > 0
      ? item.width / item.height
      : (loadedRatio ?? 1);

  const isUltraTall = rawRatio < MIN_STAGE_RATIO;
  const displayRatio = Math.max(
    MIN_STAGE_RATIO,
    Math.min(MAX_STAGE_RATIO, rawRatio),
  );

  const maxW = Math.max(120, maxWidth);
  const maxH = Math.max(120, maxHeight);
  const fitW = Math.min(maxW, maxH * displayRatio);
  const fitH = fitW / displayRatio;

  const handleLoad = useCallback(
    (e: ImageLoadEventData) => {
      const w = e.source?.width;
      const h = e.source?.height;
      if (w && h && w > 0 && h > 0) {
        const r = w / h;
        setLoadedRatio(r);
        onRatioResolved?.(r);
      }
    },
    [onRatioResolved],
  );

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      onPressOut={onPressOut}
      delayLongPress={260}
      accessibilityRole="button"
      accessibilityLabel={
        isUltraTall ? t('slide.tallImageA11y') : t('slide.viewImageA11y')
      }
      style={[
        styles.imgFrame,
        {
          width: fitW,
          height: fitH,
          backgroundColor: palette.surface,
        },
      ]}
    >
      <ProgressiveImage
        uri={item.url}
        palette={palette}
        contentFit="cover"
        contentPosition="center"
        priority="high"
        transition={220}
        showCenterSpinner
        retryable
        onLoad={handleLoad}
        style={styles.fullImg}
      />

      {isUltraTall ? (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.44)']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.tallFade}
          />
          <View pointerEvents="none" style={styles.tallBadge}>
            <Icon name="expand" size={11} color="#FFFFFF" />
            <Text style={[TYPE.micro, styles.tallBadgeText]}>
              {t('slide.tallBadge')}
            </Text>
          </View>
        </>
      ) : null}

      <View
        pointerEvents="none"
        style={[styles.imgBorderOverlay, { borderColor: palette.hairline }]}
      />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  imgFrame: {
    borderRadius: RADIUS.xl,
    overflow: 'hidden',
    position: 'relative',
  },
  imgBorderOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: RADIUS.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  tallFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 44,
  },
  tallBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    backgroundColor: 'rgba(16, 16, 18, 0.62)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  tallBadgeText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
});
