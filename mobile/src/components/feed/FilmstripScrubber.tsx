import {
  type ComponentRef,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  PanResponder,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import { MONO_FONT, SHADOW, TYPE } from '../../design/tokens';
import { isVideoMedia } from '../../format';
import { useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import type { MediaItem } from '../../types';
import { Icon, ProgressiveImage, ScalePressable } from '../ui';

// Apple Photos morphing filmstrip geometry
const SLICE_W = 18;
const SLICE_H = 30;
const ACTIVE_TILE_W = 34;
export const ACTIVE_TILE_H = 36;
const SLICE_GAP = 4;
const ACTIVE_BREATH_MARGIN = 5;

/**
 * Frameless Apple Photos-style morphing filmstrip scrubber:
 * - Uses absolute pageX + measureInWindow so real-device touch scrubbing never jumps across child slices
 * - Inactive slices collapse to 18x30 (dark opacity 0.72 so dark artworks stay crisp)
 * - Active tile morphs smoothly to 34x36 with 5pt breathing margins on both sides
 * - Compact subtle tabular counter sits right beside the filmstrip so artwork corners remain 100% pure
 */
export const FilmstripScrubber = memo(function FilmstripScrubber({
  media,
  posterUrl,
  activeIndex,
  palette,
  maxWidth,
  onSelect,
}: {
  media: MediaItem[];
  posterUrl?: string | null;
  activeIndex: number;
  palette: Palette;
  maxWidth: number;
  onSelect: (idx: number, animated?: boolean) => void;
}) {
  const { t } = useI18n();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const stripRef = useRef<ComponentRef<typeof View>>(null);
  const stripMetricsRef = useRef({ left: 0, width: 0 });
  const lastScrubIdxRef = useRef(activeIndex);
  const mediaLenRef = useRef(media.length);
  mediaLenRef.current = media.length;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const counterReserve = 42;
  const availW = Math.max(120, maxWidth - 32 - counterReserve);
  const estimatedContentW =
    (media.length - 1) * (SLICE_W + SLICE_GAP) +
    ACTIVE_TILE_W +
    ACTIVE_BREATH_MARGIN * 2 +
    16;
  const overflows = estimatedContentW > availW;

  useEffect(() => {
    if (!overflows) return;
    const approxX = activeIndex * (SLICE_W + SLICE_GAP);
    const target = Math.max(0, approxX - availW / 2 + ACTIVE_TILE_W / 2);
    scrollRef.current?.scrollTo({ x: target, animated: true });
  }, [activeIndex, availW, overflows]);

  const measureStrip = useCallback(() => {
    stripRef.current?.measureInWindow((x, _y, w) => {
      if (w > 0) {
        stripMetricsRef.current = { left: x, width: w };
      }
    });
  }, []);

  const pickIndexFromPageX = useCallback((pageX: number) => {
    const { left, width } = stripMetricsRef.current;
    if (width <= 0) return;
    const ratio = Math.max(0, Math.min(0.9999, (pageX - left) / width));
    const idx = Math.min(
      mediaLenRef.current - 1,
      Math.max(0, Math.floor(ratio * mediaLenRef.current)),
    );
    if (idx !== lastScrubIdxRef.current) {
      lastScrubIdxRef.current = idx;
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync().catch(() => {});
      }
      onSelectRef.current(idx, false);
    }
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          !overflows &&
          Math.abs(g.dx) > 6 &&
          Math.abs(g.dx) > Math.abs(g.dy) * 1.35,
        onPanResponderGrant: (e) => {
          lastScrubIdxRef.current = activeIndex;
          const pageX = e.nativeEvent.pageX;
          if (stripMetricsRef.current.width > 0) {
            pickIndexFromPageX(pageX);
          } else {
            stripRef.current?.measureInWindow((x, _y, w) => {
              if (w > 0) {
                stripMetricsRef.current = { left: x, width: w };
                pickIndexFromPageX(pageX);
              }
            });
          }
        },
        onPanResponderMove: (e) => {
          pickIndexFromPageX(e.nativeEvent.pageX);
        },
      }),
    [activeIndex, overflows, pickIndexFromPageX],
  );

  const fadeLeftColors = palette.isDark
    ? ([palette.bg, 'rgba(16, 16, 16, 0)'] as const)
    : ([palette.bg, 'rgba(255, 255, 255, 0)'] as const);
  const fadeRightColors = palette.isDark
    ? (['rgba(16, 16, 16, 0)', palette.bg] as const)
    : (['rgba(255, 255, 255, 0)', palette.bg] as const);

  const inactiveOpacity = palette.isDark ? 0.72 : 0.58;

  const tiles = media.map((m, j) => {
    const active = j === activeIndex;
    const vid = isVideoMedia(m);
    const thumbUri = vid ? posterUrl : m.url;
    return (
      <ScalePressable
        key={String(m.id ?? `${m.url}-${j}`)}
        pressScale={0.9}
        haptic="selection"
        hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
        onPress={() => onSelect(j, true)}
        accessibilityLabel={t('slide.frameA11y', { index: j + 1 })}
        style={active ? styles.activeTileOuter : undefined}
        contentStyle={[
          active ? styles.activeTile : styles.sliceTile,
          active && !palette.isDark && SHADOW.thumb,
          {
            backgroundColor: palette.surface,
            borderColor: active ? palette.text : palette.hairline,
            borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
            opacity: active ? 1 : inactiveOpacity,
          },
        ]}
      >
        {thumbUri ? (
          <ProgressiveImage
            uri={thumbUri}
            palette={palette}
            contentFit="cover"
            transition={140}
            style={styles.fullImg}
          />
        ) : null}
        {vid ? (
          <View style={styles.thumbPlayOverlay}>
            <Icon name="play" size={active ? 11 : 8} color="#FFFFFF" />
          </View>
        ) : null}
      </ScalePressable>
    );
  });

  return (
    <View style={[styles.filmstripRow, { maxWidth: maxWidth - 32 }]}>
      <View style={[styles.filmstripHost, { maxWidth: availW }]}>
        {overflows ? (
          <>
            <ScrollView
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filmstripScroll}
            >
              {tiles}
            </ScrollView>
            <LinearGradient
              pointerEvents="none"
              colors={fadeLeftColors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.filmstripFadeLeft}
            />
            <LinearGradient
              pointerEvents="none"
              colors={fadeRightColors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.filmstripFadeRight}
            />
          </>
        ) : (
          <View
            ref={stripRef}
            onLayout={measureStrip}
            style={styles.filmstripStatic}
            {...panResponder.panHandlers}
          >
            {tiles}
          </View>
        )}
      </View>

      <Text
        numberOfLines={1}
        style={[
          TYPE.micro,
          MONO_FONT,
          styles.filmstripCounter,
          { color: palette.subtle },
        ]}
      >
        {activeIndex + 1}/{media.length}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  fullImg: {
    width: '100%',
    height: '100%',
  },
  filmstripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  filmstripHost: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    height: ACTIVE_TILE_H + 4,
  },
  filmstripScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SLICE_GAP,
    paddingHorizontal: 18,
  },
  filmstripStatic: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SLICE_GAP,
    paddingHorizontal: 4,
  },
  filmstripFadeLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: 22,
  },
  filmstripFadeRight: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 22,
  },
  filmstripCounter: {
    fontWeight: '600',
    flexShrink: 0,
  },
  sliceTile: {
    width: SLICE_W,
    height: SLICE_H,
    borderRadius: 5,
    overflow: 'hidden',
    position: 'relative',
  },
  activeTileOuter: {
    marginHorizontal: ACTIVE_BREATH_MARGIN,
  },
  activeTile: {
    width: ACTIVE_TILE_W,
    height: ACTIVE_TILE_H,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbPlayOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
