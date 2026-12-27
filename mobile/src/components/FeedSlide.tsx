import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  FlatList,
  type GestureResponderEvent,
  LayoutAnimation,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import { MOTION, RADIUS, SPACE, TYPE } from '../design/tokens';
import { isVideoMedia, sortMedia } from '../format';
import { useI18n } from '../i18n';
import type { Palette } from '../theme';
import type { MediaItem, Post, Tag } from '../types';
import { FeedSlideFooter } from './feed/FeedSlideFooter';
import { ACTIVE_TILE_H, FilmstripScrubber } from './feed/FilmstripScrubber';
import { getDisplayRatio, TightImageFrame } from './feed/TightImageFrame';
import { FeedVideoPlayer } from './FeedVideoPlayer';
import { IconButton, prefetchImages } from './ui';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export const FeedSlide = memo(function FeedSlide({
  post,
  slideIndex,
  syncedMediaIndex,
  scrollY,
  width,
  height,
  bottomInset = 0,
  palette,
  isActive,
  isNearby = true,
  focusMode = false,
  muted,
  onToggleMuted,
  onMediaIndexChange,
  onFocusModeChange,
  onOpenLightbox,
  onOpenDetail,
  onFilterAuthor,
  onSaveCurrent,
}: {
  post: Post;
  slideIndex: number;
  syncedMediaIndex?: number;
  scrollY: Animated.Value;
  width: number;
  height: number;
  bottomInset?: number;
  palette: Palette;
  isActive: boolean;
  isNearby?: boolean;
  focusMode?: boolean;
  muted: boolean;
  onToggleMuted: () => void;
  tags: Tag[];
  onMediaIndexChange: (postId: string, idx: number) => void;
  onFocusModeChange: (active: boolean) => void;
  onOpenLightbox: (post: Post, mediaIndex: number) => void;
  onOpenDetail: (post: Post, mediaIndex: number) => void;
  onFilterAuthor: (handle: string) => void;
  onFilterTag: (tag: string) => void;
  onSaveCurrent: (post: Post, media: MediaItem | null) => void;
  onCopyLink: (post: Post) => void;
}) {
  const { t } = useI18n();
  const [mediaIndex, setMediaIndex] = useState(0);
  const [fallbackRatio, setFallbackRatio] = useState(1);
  const [stageSize, setStageSize] = useState({
    width,
    height: Math.max(300, height - bottomInset - 72),
  });
  const carouselRef = useRef<FlatList<MediaItem>>(null);
  const longPressedRef = useRef(false);

  const focusAnim = useRef(new Animated.Value(0)).current;
  const ambientAnim = useRef(new Animated.Value(isActive ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(focusAnim, {
      toValue: focusMode ? 1 : 0,
      ...MOTION.spring.tab,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [focusAnim, focusMode]);

  useEffect(() => {
    Animated.timing(ambientAnim, {
      toValue: isActive ? 1 : 0,
      duration: MOTION.duration.slow,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [ambientAnim, isActive]);

  const media = useMemo(() => sortMedia(post), [post]);
  const safeIdx = media.length ? Math.min(mediaIndex, media.length - 1) : 0;
  const currentMedia = media.length ? media[safeIdx] : null;
  const handle = post.author_handle?.replace(/^@/, '') || null;
  const displayName =
    post.author_name || (handle ? `@${handle}` : t('common.unknownAuthor'));
  const cleanCaption = useMemo(
    () => (post.text ?? '').replace(/\s+/g, ' ').trim(),
    [post.text],
  );

  const scrollCarouselTo = useCallback(
    (targetIdx: number, animated: boolean) => {
      const offset = targetIdx * width;
      const run = () => {
        try {
          carouselRef.current?.scrollToOffset({ offset, animated });
        } catch {
          /* ignore */
        }
      };
      run();
      if (!animated) {
        requestAnimationFrame(() => {
          requestAnimationFrame(run);
        });
      }
    },
    [width],
  );

  useEffect(() => {
    if (
      typeof syncedMediaIndex === 'number' &&
      syncedMediaIndex >= 0 &&
      syncedMediaIndex < media.length &&
      syncedMediaIndex !== mediaIndex
    ) {
      setMediaIndex(syncedMediaIndex);
      scrollCarouselTo(syncedMediaIndex, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedMediaIndex, media.length, scrollCarouselTo]);

  useEffect(() => {
    if (isActive && media.length > 1 && safeIdx > 0) {
      scrollCarouselTo(safeIdx, false);
    }
  }, [isActive, media.length, safeIdx, scrollCarouselTo]);

  useEffect(() => {
    if (!isActive || media.length <= 1) return;
    const upcoming: (string | null | undefined)[] = [];
    for (const offset of [1, 2, -1]) {
      const target = media[safeIdx + offset];
      if (target && !isVideoMedia(target)) {
        upcoming.push(target.url);
      }
    }
    prefetchImages(upcoming);
  }, [isActive, media, safeIdx]);

  const ambientUri = useMemo(() => {
    if (!currentMedia) return null;
    return isVideoMedia(currentMedia) ? post.poster_url : currentMedia.url;
  }, [currentMedia, post.poster_url]);

  const safeH = Math.max(1, height);
  const inputRange = [
    (slideIndex - 1) * safeH,
    slideIndex * safeH,
    (slideIndex + 1) * safeH,
  ];
  const depthScale = scrollY.interpolate({
    inputRange,
    outputRange: [0.94, 1, 0.94],
    extrapolate: 'clamp',
  });
  const depthOpacity = scrollY.interpolate({
    inputRange,
    outputRange: [0.5, 1, 0.5],
    extrapolate: 'clamp',
  });

  const focusStageScale = focusAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.045],
  });
  const chromeOpacity = focusAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const chromeShiftY = focusAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 10],
  });

  const onStageLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (w > 0 && h > 0) {
      setStageSize((prev) =>
        Math.abs(prev.width - w) < 1 && Math.abs(prev.height - h) < 1
          ? prev
          : { width: w, height: h },
      );
    }
  };

  const handleCarouselMomentumEnd = (
    e: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    const x = e.nativeEvent.contentOffset.x;
    if (width <= 0) return;
    const next = Math.max(0, Math.min(media.length - 1, Math.round(x / width)));
    if (next !== mediaIndex) {
      if (Platform.OS !== 'web') {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      }
      setMediaIndex(next);
      onMediaIndexChange(post.id, next);
    }
  };

  const jumpToFrame = useCallback(
    (idx: number, animated = true) => {
      if (Platform.OS !== 'web') {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      }
      setMediaIndex(idx);
      onMediaIndexChange(post.id, idx);
      carouselRef.current?.scrollToOffset({ offset: idx * width, animated });
    },
    [onMediaIndexChange, post.id, width],
  );

  const handleImageLongPress = useCallback(() => {
    longPressedRef.current = true;
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft).catch(() => {});
    }
    onFocusModeChange(true);
  }, [onFocusModeChange]);

  const handleImagePressOut = useCallback(() => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      onFocusModeChange(false);
    }
  }, [onFocusModeChange]);

  const handleImageTap = useCallback(
    (idx: number) => {
      if (longPressedRef.current) return;
      onOpenLightbox(post, idx);
    },
    [onOpenLightbox, post],
  );

  // Pinch on the feed image: open the lightbox (which supports pinch-zoom),
  // even if a long-press focus mode was just triggered.
  const pinchOpenedAtRef = useRef(0);
  const handleImagePinch = useCallback(
    (idx: number) => {
      const now = Date.now();
      if (now - pinchOpenedAtRef.current < 600) return;
      pinchOpenedAtRef.current = now;
      if (longPressedRef.current) {
        longPressedRef.current = false;
        onFocusModeChange(false);
      }
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync().catch(() => {});
      }
      onOpenLightbox(post, idx);
    },
    [onFocusModeChange, onOpenLightbox, post],
  );

  const railMaxW = Math.max(120, width - 32);
  const usableStageH = Math.max(200, stageSize.height - SPACE.sm);
  const maxCarouselH = Math.max(
    160,
    media.length > 1 ? usableStageH - 58 : usableStageH,
  );

  const boundCarouselH = useMemo(() => {
    if (media.length <= 1) return maxCarouselH;
    let maxH = 0;
    for (const item of media) {
      const r = getDisplayRatio(item, fallbackRatio);
      const frameW = Math.min(railMaxW, maxCarouselH * r);
      const frameH = Math.round(frameW / r) + 4;
      if (frameH > maxH) maxH = frameH;
    }
    return Math.min(maxCarouselH, Math.max(180, maxH));
  }, [media, fallbackRatio, railMaxW, maxCarouselH]);

  const isWideOrSquare =
    media.length === 1 && getDisplayRatio(media[0], fallbackRatio) >= 0.85;

  // Two fingers anywhere on the media stage = pinch intent → open the zoomable
  // lightbox. Captured before the feed / carousel scrollers and the image Pressable.
  const pinchIdx = media.length > 1 ? safeIdx : 0;
  const pinchTarget = media[pinchIdx];
  const canPinchOpen = Boolean(pinchTarget && !isVideoMedia(pinchTarget));
  const isPinchTouch = useCallback(
    (e: GestureResponderEvent) =>
      canPinchOpen && (e.nativeEvent.touches?.length ?? 0) >= 2,
    [canPinchOpen],
  );

  return (
    <View style={[styles.slide, { width, height, backgroundColor: palette.bg }]}>
      <Animated.View
        style={[
          styles.stage,
          isWideOrSquare && styles.stageOpticalLift,
          {
            opacity: depthOpacity,
            transform: [{ scale: Animated.multiply(depthScale, focusStageScale) }],
          },
        ]}
        onLayout={onStageLayout}
        onStartShouldSetResponderCapture={isPinchTouch}
        onMoveShouldSetResponderCapture={isPinchTouch}
        onResponderGrant={() => handleImagePinch(pinchIdx)}
        onResponderTerminationRequest={() => false}
      >
        {palette.isDark && ambientUri && isNearby ? (
          <View pointerEvents="none" style={styles.ambientWrap}>
            <Animated.View
              style={[
                styles.ambientImgLayer,
                {
                  opacity: ambientAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 0.2],
                  }),
                },
              ]}
            >
              <Image
                source={{ uri: ambientUri }}
                contentFit="cover"
                blurRadius={72}
                style={styles.ambientImg}
              />
            </Animated.View>
            <LinearGradient
              colors={[
                '#101010',
                'rgba(16, 16, 16, 0)',
                'rgba(16, 16, 16, 0)',
                '#101010',
              ]}
              locations={[0, 0.26, 0.74, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.ambientVignette}
            />
          </View>
        ) : null}

        {media.length > 1 ? (
          <View style={styles.multiGroup}>
            <FlatList
              ref={carouselRef}
              data={media}
              horizontal
              pagingEnabled
              directionalLockEnabled
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(m, idx) => String(m.id ?? `${m.url}-${idx}`)}
              onMomentumScrollEnd={handleCarouselMomentumEnd}
              style={{
                width,
                height: boundCarouselH,
                flexGrow: 0,
                flexShrink: 0,
              }}
              contentContainerStyle={styles.carouselContent}
              getItemLayout={(_, idx) => ({
                length: width,
                offset: width * idx,
                index: idx,
              })}
              renderItem={({ item, index: j }) => (
                <View style={[styles.frameCell, { width, height: boundCarouselH }]}>
                  {isVideoMedia(item) ? (
                    <FeedVideoPlayer
                      item={item}
                      posterUrl={post.poster_url}
                      palette={palette}
                      isActive={isActive && j === safeIdx}
                      shouldMountPlayer={isNearby && Math.abs(j - safeIdx) <= 1}
                      muted={muted}
                      onToggleMuted={onToggleMuted}
                      stageWidth={width}
                      stageHeight={boundCarouselH}
                    />
                  ) : (
                    <TightImageFrame
                      item={item}
                      maxWidth={railMaxW}
                      maxHeight={boundCarouselH - 4}
                      palette={palette}
                      onPress={() => handleImageTap(safeIdx)}
                      onLongPress={handleImageLongPress}
                      onPressOut={handleImagePressOut}
                      onRatioResolved={j === 0 ? setFallbackRatio : undefined}
                    />
                  )}
                </View>
              )}
            />

            <Animated.View
              pointerEvents={focusMode ? 'none' : 'auto'}
              style={[
                styles.filmstripDock,
                {
                  opacity: chromeOpacity,
                  transform: [{ translateY: chromeShiftY }],
                },
              ]}
            >
              <FilmstripScrubber
                media={media}
                posterUrl={post.poster_url}
                activeIndex={safeIdx}
                palette={palette}
                maxWidth={width}
                onSelect={jumpToFrame}
              />
            </Animated.View>
          </View>
        ) : media.length === 1 ? (
          <View style={[styles.singleWrap, { width, height: usableStageH }]}>
            {isVideoMedia(media[0]) ? (
              <FeedVideoPlayer
                item={media[0]}
                posterUrl={post.poster_url}
                palette={palette}
                isActive={isActive}
                shouldMountPlayer={isNearby}
                muted={muted}
                onToggleMuted={onToggleMuted}
                stageWidth={stageSize.width}
                stageHeight={usableStageH}
              />
            ) : (
              <TightImageFrame
                item={media[0]}
                maxWidth={railMaxW}
                maxHeight={usableStageH - 8}
                palette={palette}
                onPress={() => handleImageTap(0)}
                onLongPress={handleImageLongPress}
                onPressOut={handleImagePressOut}
                onRatioResolved={setFallbackRatio}
              />
            )}
          </View>
        ) : (
          <ScrollView
            nestedScrollEnabled
            contentContainerStyle={styles.textOnlyScroll}
          >
            <View
              style={[
                styles.textOnlyCard,
                {
                  backgroundColor: palette.groupSurface,
                  borderColor: palette.dividerSubtle,
                },
              ]}
            >
              <View style={styles.textOnlyTop}>
                <Text
                  style={[
                    TYPE.callout,
                    styles.textOnlyAuthor,
                    { color: palette.muted },
                  ]}
                >
                  {displayName}
                </Text>
                <IconButton
                  icon="more"
                  variant="surface"
                  palette={palette}
                  size={34}
                  iconSize={16}
                  accessibilityLabel={t('slide.viewDetailsA11y')}
                  onPress={() => onOpenDetail(post, 0)}
                />
              </View>
              <Text style={[TYPE.body, styles.textOnlyBody, { color: palette.text }]}>
                {post.text || t('common.textOnlyPlaceholder')}
              </Text>
            </View>
          </ScrollView>
        )}
      </Animated.View>

      {media.length > 0 ? (
        <FeedSlideFooter
          post={post}
          handle={handle}
          displayName={displayName}
          cleanCaption={cleanCaption}
          currentMedia={currentMedia}
          safeIdx={safeIdx}
          bottomInset={bottomInset}
          palette={palette}
          focusMode={focusMode}
          chromeOpacity={chromeOpacity}
          chromeShiftY={chromeShiftY}
          onFilterAuthor={onFilterAuthor}
          onSaveCurrent={onSaveCurrent}
          onOpenDetail={onOpenDetail}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  slide: {
    flexDirection: 'column',
    overflow: 'hidden',
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: SPACE.xs,
    position: 'relative',
  },
  stageOpticalLift: {
    paddingBottom: 22,
  },
  multiGroup: {
    width: '100%',
    flexGrow: 0,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  carouselContent: {
    alignItems: 'center',
  },
  ambientWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  ambientImgLayer: {
    width: '100%',
    height: '100%',
  },
  ambientImg: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.18 }],
  },
  ambientVignette: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  frameCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  singleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  filmstripDock: {
    height: ACTIVE_TILE_H + 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textOnlyScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: SPACE.lg,
  },
  textOnlyCard: {
    borderRadius: RADIUS.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACE.xxl,
    gap: SPACE.md,
  },
  textOnlyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  textOnlyAuthor: {
    fontWeight: '600',
  },
  textOnlyBody: {
    lineHeight: 26,
  },
});
