import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';

import { reportMediaLoadError, resolveServerEndpoint } from '../api';
import { BottomTabBar, getBottomBarHeight } from '../components/BottomTabBar';
import { DetailModal } from '../components/DetailModal';
import { DiscoverTab } from '../components/DiscoverTab';
import { FeedHeader } from '../components/feed/FeedHeader';
import { FeedSlide } from '../components/FeedSlide';
import { FilterSheet } from '../components/FilterSheet';
import { ImageLightbox } from '../components/ImageLightbox';
import { IngestTab } from '../components/IngestTab';
import { ProfileTab } from '../components/ProfileTab';
import { ShortcutGuideSheet } from '../components/ShortcutGuideSheet';
import {
  EmptyState,
  FeedStageSkeleton,
  FloatingLoadingPill,
  ToastBanner,
  TopProgressBar,
} from '../components/ui';
import { CONTROL_HEIGHT, MOTION, RADIUS, SPACE, TYPE } from '../design/tokens';
import { DEFAULT_SORT, sortMedia } from '../format';
import { useClipboardAndJobs } from '../hooks/useClipboardAndJobs';
import { useFeedPosts } from '../hooks/useFeedPosts';
import { type TranslationKey, useI18n } from '../i18n';
import { downloadPostBundle, saveMediaItem } from '../saveMedia';
import {
  SHORTCUT_CLIPBOARD_URL,
  type ShortcutIngestRequest,
} from '../shortcut';
import type { Palette } from '../theme';
import type {
  AppConfig,
  MediaItem,
  Post,
  ServerProfile,
  TabKey,
  ThemeMode,
} from '../types';

export function FeedScreen({
  server,
  config,
  palette,
  pendingShortcut = null,
  onConsumeShortcut,
  onSelectServer,
  onAddServer,
  onUpdateServer,
  onDeleteServer,
  onChangeTheme,
  onChangeVideoMutedDefault,
}: {
  server: ServerProfile;
  config: AppConfig;
  palette: Palette;
  pendingShortcut?: ShortcutIngestRequest | null;
  onConsumeShortcut?: (id: number) => void;
  onSelectServer: (id: string) => void;
  onAddServer: (data: {
    name: string;
    baseUrl: string;
    remoteUrl?: string;
    apiToken?: string;
  }) => void;
  onUpdateServer: (
    id: string,
    data: {
      name: string;
      baseUrl: string;
      remoteUrl?: string;
      apiToken?: string;
    },
  ) => void;
  onDeleteServer: (id: string) => void;
  onChangeTheme: (mode: ThemeMode) => void;
  onChangeVideoMutedDefault: (muted: boolean) => void;
}) {
  const { t, formatTagName } = useI18n();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<TabKey>('feed');
  const [visitedTabs, setVisitedTabs] = useState<Record<TabKey, boolean>>({
    feed: true,
    discover: false,
    ingest: false,
    profile: false,
  });

  const [activeIndex, setActiveIndex] = useState(0);
  const bottomBarSpace = getBottomBarHeight(insets.bottom);
  const [feedHeight, setFeedHeight] = useState(
    Math.max(400, windowHeight - insets.top - CONTROL_HEIGHT.header),
  );
  const [videoMuted, setVideoMuted] = useState(config.videoMutedDefault);

  const [focusMode, setFocusMode] = useState(false);
  const [barRecessed, setBarRecessed] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [editServerId, setEditServerId] = useState<string | null>(null);
  const [shortcutGuideOpen, setShortcutGuideOpen] = useState(false);
  const [ingestPrefill, setIngestPrefill] = useState<{
    id: number;
    text: string;
    autoTag?: boolean;
  } | null>(null);
  const [ingestRefreshNonce, setIngestRefreshNonce] = useState(0);
  const [detailTarget, setDetailTarget] = useState<{
    post: Post;
    mediaIndex: number;
  } | null>(null);
  const [lightboxTarget, setLightboxTarget] = useState<{
    post: Post;
    mediaIndex: number;
  } | null>(null);
  const [syncedMediaMap, setSyncedMediaMap] = useState<Record<string, number>>(
    {},
  );
  const [toast, setToast] = useState<{
    message: string;
    colorDot?: string | null;
  } | null>(null);

  const feedRef = useRef<FlatList<Post>>(null);
  const discoverScrollRef = useRef<ScrollViewInstance>(null);
  const mediaIndexMap = useRef<Record<string, number>>({});
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selfCopiedAtRef = useRef(0);
  const activeIndexRef = useRef(0);
  const lastOffsetYRef = useRef(0);
  const processedShortcutIdRef = useRef<number | null>(null);
  const prefillSeqRef = useRef(0);

  const scrollY = useRef(new Animated.Value(0)).current;
  const focusAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(focusAnim, {
      toValue: focusMode ? 1 : 0,
      ...MOTION.spring.tab,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [focusAnim, focusMode]);

  const showToast = useCallback((message: string, colorDot?: string | null) => {
    setToast({ message, colorDot });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setVideoMuted(config.videoMutedDefault);
  }, [config.videoMutedDefault]);

  const handleResetPosition = useCallback(() => {
    setActiveIndex(0);
    activeIndexRef.current = 0;
    lastOffsetYRef.current = 0;
    scrollY.setValue(0);
    feedRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [scrollY]);

  const {
    posts,
    total,
    tags,
    filters,
    setFilters,
    clearFilters,
    loading,
    refreshing,
    loadingMore,
    error,
    activeBaseUrl,
    activeBaseUrlRef,
    activeRoute,
    lastSyncAtRef,
    loadFirstPage,
    loadMore,
    silentSyncLatest,
  } = useFeedPosts({
    server,
    activeIndex,
    onResetPosition: handleResetPosition,
    showToast,
  });

  const handleFeedLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 100 && Math.abs(h - feedHeight) >= 1) {
      setFeedHeight(h);
    }
  };

  const syncIndex = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, posts.length - 1), next));
      if (clamped !== activeIndexRef.current) {
        activeIndexRef.current = clamped;
        setActiveIndex(clamped);
      }
    },
    [posts.length],
  );

  const handleFeedSettle = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (feedHeight <= 0 || posts.length === 0) return;
      const offsetY = e.nativeEvent.contentOffset.y;
      lastOffsetYRef.current = offsetY;
      syncIndex(Math.round(offsetY / feedHeight));
    },
    [feedHeight, posts.length, syncIndex],
  );

  const handleFeedScroll = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        {
          useNativeDriver: MOTION.nativeDriver,
          listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            lastOffsetYRef.current = e.nativeEvent.contentOffset.y;
          },
        },
      ),
    [scrollY],
  );

  const jumpFeedTo = useCallback(
    (idx: number, animated = false) => {
      const clamped = Math.max(0, Math.min(Math.max(0, posts.length - 1), idx));
      syncIndex(clamped);
      const targetOffset = clamped * feedHeight;
      lastOffsetYRef.current = targetOffset;
      if (!animated) {
        scrollY.setValue(targetOffset);
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          feedRef.current?.scrollToOffset({ offset: targetOffset, animated });
        });
      });
    },
    [posts.length, feedHeight, syncIndex, scrollY],
  );

  const activeTabRef = useRef<TabKey>('feed');
  activeTabRef.current = activeTab;

  const switchTab = useCallback((tab: TabKey) => {
    setFocusMode(false);
    setBarRecessed(false);
    setActiveTab(tab);
    startTransition(() => {
      setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    });
  }, []);

  const handlePrefillIngest = useCallback(
    (prefill: { text: string; autoTag?: boolean }) => {
      prefillSeqRef.current += 1;
      setIngestPrefill({ id: prefillSeqRef.current, ...prefill });
    },
    [],
  );

  const handleClearPrefill = useCallback((id: number) => {
    setIngestPrefill((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const handleJobsRefreshNeeded = useCallback(() => {
    setIngestRefreshNonce((n) => n + 1);
  }, []);

  const handleOpenShortcutGuide = useCallback(() => {
    setShortcutGuideOpen(true);
  }, []);

  const handleMarkSelfCopied = useCallback(() => {
    selfCopiedAtRef.current = Date.now();
  }, []);

  const { trackIngestJobs, clipboardPrompt, runShortcutIngest } =
    useClipboardAndJobs({
      server,
      servers: config.servers,
      activeBaseUrlRef,
      lastSyncAtRef,
      selfCopiedAtRef,
      silentSyncLatest,
      showToast,
      onSelectServer,
      onSwitchTab: switchTab,
      onPrefillIngest: handlePrefillIngest,
      onJobsRefreshNeeded: handleJobsRefreshNeeded,
    });

  useEffect(() => {
    if (!pendingShortcut) return;
    if (processedShortcutIdRef.current === pendingShortcut.id) return;
    processedShortcutIdRef.current = pendingShortcut.id;
    onConsumeShortcut?.(pendingShortcut.id);
    void runShortcutIngest(pendingShortcut);
  }, [pendingShortcut, onConsumeShortcut, runShortcutIngest]);

  const handleTestClipboardShortcut = useCallback(() => {
    setShortcutGuideOpen(false);
    const req: ShortcutIngestRequest = {
      id: -Date.now(),
      rawDeepLink: SHORTCUT_CLIPBOARD_URL,
      source: 'clipboard',
      urls: [],
      rawText: '',
      autoTag: true,
      autoSubmit: true,
      tab: 'ingest',
    };
    void runShortcutIngest(req);
  }, [runShortcutIngest]);

  const handleSelectTab = useCallback(
    (tab: TabKey) => {
      if (tab === activeTabRef.current) {
        if (tab === 'feed' && activeIndexRef.current > 0) {
          jumpFeedTo(0, true);
        } else if (tab === 'discover') {
          discoverScrollRef.current?.scrollTo({ y: 0, animated: true });
        }
        return;
      }
      switchTab(tab);
    },
    [jumpFeedTo, switchTab],
  );

  const handleSelectDiscoverPost = useCallback(
    (idx: number) => {
      switchTab('feed');
      jumpFeedTo(idx, false);
    },
    [jumpFeedTo, switchTab],
  );

  const handleOpenIngestPost = useCallback(
    (postId: string | null, url: string) => {
      const idx = posts.findIndex(
        (p) => (postId && p.id === postId) || (url && p.url === url),
      );
      if (idx >= 0) {
        switchTab('feed');
        jumpFeedTo(idx, false);
        return;
      }
      void loadFirstPage(true);
      switchTab('feed');
    },
    [jumpFeedTo, loadFirstPage, posts, switchTab],
  );

  const handleMediaIndexChange = useCallback((postId: string, idx: number) => {
    mediaIndexMap.current[postId] = idx;
  }, []);

  const handleLightboxSyncMedia = useCallback(
    (postId: string, fullMediaIndex: number) => {
      mediaIndexMap.current[postId] = fullMediaIndex;
      setSyncedMediaMap((prev) =>
        prev[postId] === fullMediaIndex
          ? prev
          : { ...prev, [postId]: fullMediaIndex },
      );
    },
    [],
  );

  const handleToggleMuted = useCallback(() => {
    setVideoMuted((v) => !v);
  }, []);

  const handleSaveCurrent = useCallback(
    async (
      post: Post,
      mediaItem?: MediaItem | null,
      silent = false,
    ): Promise<boolean> => {
      const media = sortMedia(post);
      const target =
        mediaItem ??
        (media.length
          ? media[Math.min(mediaIndexMap.current[post.id] ?? 0, media.length - 1)]
          : null);
      if (!target) {
        if (!silent) showToast(t('feed.noMediaToSave'));
        return false;
      }
      if (!silent) showToast(t('feed.saving'));
      const res = await saveMediaItem(target, post.id);
      if (!res.ok) {
        void reportMediaLoadError(server, target.url);
      }
      if (!silent) showToast(res.message);
      return res.ok;
    },
    [server, showToast, t],
  );

  const handleCopyLink = useCallback(
    async (post: Post) => {
      selfCopiedAtRef.current = Date.now();
      await Clipboard.setStringAsync(post.url);
      showToast(t('feed.copiedPostLink'));
    },
    [showToast, t],
  );

  const handleSaveAll = useCallback(
    async (post: Post) => {
      let baseUrl = activeBaseUrlRef.current;
      try {
        const ep = await resolveServerEndpoint(server, false);
        baseUrl = ep.url;
      } catch {
        /* fall back to last known active URL */
      }
      const res = await downloadPostBundle(baseUrl, post, server.apiToken);
      showToast(res.message);
    },
    [activeBaseUrlRef, server, showToast],
  );

  const handleRandom = useCallback(() => {
    if (posts.length <= 1) return;
    const idx = Math.floor(Math.random() * posts.length);
    switchTab('feed');
    jumpFeedTo(idx, false);
  }, [posts.length, jumpFeedTo, switchTab]);

  const handleFilterAuthor = useCallback(
    (handle: string) => {
      setFilters((f) => ({ ...f, author: handle }));
    },
    [setFilters],
  );

  const handleFilterTag = useCallback(
    (tag: string) => {
      setFilters((f) => ({ ...f, tag: f.tag === tag ? null : tag }));
    },
    [setFilters],
  );

  const handleFilterColor = useCallback(
    (hex: string) => {
      setFilters((f) => ({
        ...f,
        color: hex,
        colorThreshold: null,
        sort: 'color',
      }));
      switchTab('discover');
    },
    [setFilters, switchTab],
  );

  const handleSelectKind = useCallback(
    (kind: string | null) => {
      setFilters((f) => ({ ...f, kind }));
    },
    [setFilters],
  );

  const handleScrollTop = useCallback(() => {
    jumpFeedTo(0, true);
  }, [jumpFeedTo]);

  const handleOpenTokenSettings = useCallback(() => {
    setEditServerId(server.id);
    switchTab('profile');
  }, [server.id, switchTab]);

  const handleClearInitialEdit = useCallback(() => {
    setEditServerId(null);
  }, []);

  const handleOpenLightbox = useCallback((post: Post, idx: number) => {
    setLightboxTarget({ post, mediaIndex: idx });
  }, []);

  const handleOpenDetail = useCallback((post: Post, idx: number) => {
    setDetailTarget({ post, mediaIndex: idx });
  }, []);

  const handleSaveCurrentVoid = useCallback(
    (post: Post, media?: MediaItem | null) => {
      void handleSaveCurrent(post, media);
    },
    [handleSaveCurrent],
  );

  const handleCopyLinkVoid = useCallback(
    (post: Post) => {
      void handleCopyLink(post);
    },
    [handleCopyLink],
  );

  const handleRefreshTrue = useCallback(() => {
    void loadFirstPage(true);
  }, [loadFirstPage]);

  const handleLoadMoreVoid = useCallback(() => {
    void loadMore();
  }, [loadMore]);

  const handleOpenFilterSheet = useCallback(() => {
    setFilterOpen(true);
  }, []);

  const handleDiscoverScrollDir = useCallback((down: boolean) => {
    setBarRecessed(activeTabRef.current === 'discover' && down);
  }, []);

  const handleOpenProfile = useCallback(() => {
    switchTab('profile');
  }, [switchTab]);

  const handleJobsCompleted = useCallback(() => {
    void silentSyncLatest(false);
  }, [silentSyncLatest]);

  const isFeedFocused = activeTab === 'feed';
  const feedKeyExtractor = useCallback((item: Post) => item.id, []);

  const getFeedItemLayout = useCallback(
    (_: ArrayLike<Post> | null | undefined, index: number) => ({
      length: feedHeight,
      offset: feedHeight * index,
      index,
    }),
    [feedHeight],
  );

  const feedRefreshControl = useMemo(
    () => (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={handleRefreshTrue}
        tintColor={palette.muted}
      />
    ),
    [refreshing, handleRefreshTrue, palette.muted],
  );

  const feedListFooter = useMemo(
    () =>
      loadingMore ? (
        <View style={styles.footerLoader}>
          <ActivityIndicator size="small" color={palette.muted} />
        </View>
      ) : undefined,
    [loadingMore, palette.muted],
  );

  const renderFeedItem = useCallback(
    ({ item, index }: { item: Post; index: number }) => (
      <FeedSlide
        post={item}
        slideIndex={index}
        syncedMediaIndex={syncedMediaMap[item.id]}
        scrollY={scrollY}
        width={windowWidth}
        height={feedHeight}
        bottomInset={bottomBarSpace}
        palette={palette}
        isActive={isFeedFocused && index === activeIndex}
        isNearby={Math.abs(index - activeIndex) <= 1}
        focusMode={focusMode && index === activeIndex}
        muted={videoMuted}
        onToggleMuted={handleToggleMuted}
        tags={tags}
        onMediaIndexChange={handleMediaIndexChange}
        onFocusModeChange={setFocusMode}
        onOpenLightbox={handleOpenLightbox}
        onOpenDetail={handleOpenDetail}
        onFilterAuthor={handleFilterAuthor}
        onFilterTag={handleFilterTag}
        onSaveCurrent={handleSaveCurrentVoid}
        onCopyLink={handleCopyLinkVoid}
      />
    ),
    [
      syncedMediaMap,
      scrollY,
      windowWidth,
      feedHeight,
      bottomBarSpace,
      palette,
      isFeedFocused,
      activeIndex,
      focusMode,
      videoMuted,
      handleToggleMuted,
      tags,
      handleMediaIndexChange,
      handleOpenLightbox,
      handleOpenDetail,
      handleFilterAuthor,
      handleFilterTag,
      handleSaveCurrentVoid,
      handleCopyLinkVoid,
    ],
  );

  const activeFilterCount =
    (filters.tag ? 1 : 0) +
    (filters.kind ? 1 : 0) +
    (filters.author ? 1 : 0) +
    (filters.platform ? 1 : 0) +
    (filters.aspect ? 1 : 0) +
    (filters.color ? 1 : 0) +
    (filters.q.trim() ? 1 : 0);

  const hasSecondaryFilters = Boolean(
    filters.tag ||
      filters.author ||
      filters.platform ||
      filters.aspect ||
      filters.color ||
      filters.q.trim() ||
      filters.sort !== DEFAULT_SORT,
  );
  const hasDiscoverFilters = Boolean(
    filters.tag ||
      filters.author ||
      filters.platform ||
      filters.aspect ||
      filters.color ||
      filters.q.trim(),
  );

  const secondaryActiveItems: { label: string; colorDot?: string }[] = [];
  if (filters.color) {
    secondaryActiveItems.push({ label: filters.color, colorDot: filters.color });
  }
  if (filters.platform) {
    secondaryActiveItems.push({
      label: t(`platform.${filters.platform}` as TranslationKey),
    });
  }
  if (filters.aspect) {
    secondaryActiveItems.push({
      label: t(`aspect.${filters.aspect}` as TranslationKey),
    });
  }
  if (filters.tag) {
    secondaryActiveItems.push({ label: formatTagName(filters.tag) });
  }
  if (filters.author) {
    secondaryActiveItems.push({
      label: `@${filters.author.replace(/^@/, '')}`,
    });
  }
  if (filters.q.trim()) {
    secondaryActiveItems.push({ label: filters.q.trim() });
  }

  const secondaryFilterChip =
    secondaryActiveItems.length >= 2
      ? t('feed.activeFiltersCount', { count: secondaryActiveItems.length })
      : (secondaryActiveItems[0]?.label ?? null);
  const secondaryFilterColor =
    secondaryActiveItems.length === 1
      ? (secondaryActiveItems[0]?.colorDot ?? null)
      : null;

  const headerOpacity = focusAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const headerShiftY = focusAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -10],
  });

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <View style={styles.content}>
        <View
          pointerEvents={activeTab === 'feed' ? 'auto' : 'none'}
          accessibilityElementsHidden={activeTab !== 'feed'}
          importantForAccessibility={
            activeTab === 'feed' ? 'yes' : 'no-hide-descendants'
          }
          style={[
            styles.tabPane,
            activeTab === 'feed' ? styles.activePane : styles.inactivePane,
          ]}
        >
          <FeedHeader
            topInset={insets.top}
            palette={palette}
            focusMode={focusMode}
            headerOpacity={headerOpacity}
            headerShiftY={headerShiftY}
            selectedKind={filters.kind}
            secondaryFilterChip={secondaryFilterChip}
            secondaryFilterColor={secondaryFilterColor}
            hasSecondaryFilters={hasSecondaryFilters}
            onSelectKind={handleSelectKind}
            onScrollTop={handleScrollTop}
            onClearFilters={clearFilters}
            onOpenFilterSheet={handleOpenFilterSheet}
          />

          <View style={styles.feedArea} onLayout={handleFeedLayout}>
            {loading ? (
              <FeedStageSkeleton
                palette={palette}
                bottomInset={bottomBarSpace}
              />
            ) : error ? (
              <EmptyState
                palette={palette}
                icon="wifi-off"
                title={t('common.loadFailed')}
                subtitle={error}
                primaryAction={{
                  label: t('common.retry'),
                  onPress: () => void loadFirstPage(true),
                }}
                secondaryAction={{
                  label: t('feed.switchServer'),
                  onPress: () => switchTab('profile'),
                }}
              />
            ) : posts.length === 0 ? (
              <EmptyState
                palette={palette}
                icon="gallery"
                title={t('feed.emptyTitle')}
                subtitle={
                  activeFilterCount > 0
                    ? t('feed.emptyFilteredSubtitle')
                    : t('feed.emptyDefaultSubtitle')
                }
                primaryAction={
                  activeFilterCount > 0
                    ? { label: t('common.resetFilters'), onPress: clearFilters }
                    : undefined
                }
              />
            ) : (
              <Animated.FlatList
                ref={feedRef}
                data={posts}
                keyExtractor={feedKeyExtractor}
                pagingEnabled
                disableIntervalMomentum
                directionalLockEnabled
                decelerationRate="fast"
                showsVerticalScrollIndicator={false}
                getItemLayout={getFeedItemLayout}
                windowSize={3}
                maxToRenderPerBatch={2}
                initialNumToRender={2}
                onScroll={handleFeedScroll}
                onMomentumScrollEnd={handleFeedSettle}
                onScrollEndDrag={handleFeedSettle}
                scrollEventThrottle={16}
                onEndReached={handleLoadMoreVoid}
                onEndReachedThreshold={0.6}
                refreshControl={feedRefreshControl}
                ListFooterComponent={feedListFooter}
                renderItem={renderFeedItem}
              />
            )}

            {focusMode ? (
              <View
                pointerEvents="none"
                style={[
                  styles.focusHint,
                  {
                    bottom: Math.max(SPACE.xl, insets.bottom + SPACE.sm),
                    backgroundColor: palette.glassBg,
                    borderColor: palette.hairline,
                  },
                ]}
              >
                <Text style={[TYPE.micro, { color: palette.muted }]}>
                  {t('feed.focusHint')}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {visitedTabs.discover ? (
          <View
            pointerEvents={activeTab === 'discover' ? 'auto' : 'none'}
            accessibilityElementsHidden={activeTab !== 'discover'}
            importantForAccessibility={
              activeTab === 'discover' ? 'yes' : 'no-hide-descendants'
            }
            style={[
              styles.tabPane,
              activeTab === 'discover'
                ? styles.activePane
                : styles.inactivePane,
            ]}
          >
            <DiscoverTab
              posts={posts}
              total={total}
              tags={tags}
              filters={filters}
              loading={loading}
              refreshing={refreshing}
              loadingMore={loadingMore}
              error={error}
              palette={palette}
              topInset={insets.top}
              onChangeFilters={setFilters}
              onRefresh={handleRefreshTrue}
              onLoadMore={handleLoadMoreVoid}
              onSelectPost={handleSelectDiscoverPost}
              onSavePost={handleSaveCurrentVoid}
              onRandom={handleRandom}
              onOpenFilterSheet={handleOpenFilterSheet}
              onScrollDirectionChange={handleDiscoverScrollDir}
              scrollRef={discoverScrollRef}
              bottomClearance={bottomBarSpace}
            />
          </View>
        ) : null}

        {visitedTabs.ingest ? (
          <View
            pointerEvents={activeTab === 'ingest' ? 'auto' : 'none'}
            accessibilityElementsHidden={activeTab !== 'ingest'}
            importantForAccessibility={
              activeTab === 'ingest' ? 'yes' : 'no-hide-descendants'
            }
            style={[
              styles.tabPane,
              activeTab === 'ingest' ? styles.activePane : styles.inactivePane,
            ]}
          >
            <IngestTab
              palette={palette}
              topInset={insets.top}
              server={server}
              activeBaseUrl={activeBaseUrl}
              activeRoute={activeRoute}
              isFocused={activeTab === 'ingest'}
              prefillRequest={ingestPrefill}
              onClearPrefill={handleClearPrefill}
              refreshNonce={ingestRefreshNonce}
              onOpenShortcutGuide={handleOpenShortcutGuide}
              onOpenTokenSettings={handleOpenTokenSettings}
              onOpenProfile={handleOpenProfile}
              onOpenPost={handleOpenIngestPost}
              onJobsQueued={trackIngestJobs}
              onJobsCompleted={handleJobsCompleted}
              onToast={showToast}
              bottomClearance={bottomBarSpace}
            />
          </View>
        ) : null}

        {visitedTabs.profile ? (
          <View
            pointerEvents={activeTab === 'profile' ? 'auto' : 'none'}
            accessibilityElementsHidden={activeTab !== 'profile'}
            importantForAccessibility={
              activeTab === 'profile' ? 'yes' : 'no-hide-descendants'
            }
            style={[
              styles.tabPane,
              activeTab === 'profile' ? styles.activePane : styles.inactivePane,
            ]}
          >
            <ProfileTab
              palette={palette}
              topInset={insets.top}
              config={config}
              activeServer={server}
              activeRoute={activeRoute}
              initialEditServerId={editServerId}
              onClearInitialEdit={handleClearInitialEdit}
              onSelectServer={onSelectServer}
              onAddServer={onAddServer}
              onUpdateServer={onUpdateServer}
              onDeleteServer={onDeleteServer}
              onChangeTheme={onChangeTheme}
              onChangeVideoMutedDefault={onChangeVideoMutedDefault}
              onOpenShortcutGuide={handleOpenShortcutGuide}
              bottomClearance={bottomBarSpace}
            />
          </View>
        ) : null}
      </View>

      <TopProgressBar
        visible={
          (loading || refreshing) &&
          (activeTab === 'feed' || activeTab === 'discover')
        }
        palette={palette}
        top={insets.top}
      />

      <FloatingLoadingPill
        visible={
          loading && (activeTab === 'feed' || activeTab === 'discover')
        }
        label={server.remoteUrl ? t('feed.probingRoute') : t('common.loading')}
        palette={palette}
        bottom={bottomBarSpace + 6}
      />

      <BottomTabBar
        activeTab={activeTab}
        palette={palette}
        bottomInset={insets.bottom}
        hasActiveFilters={hasDiscoverFilters}
        hidden={focusMode}
        recessed={barRecessed}
        clipboardPrompt={clipboardPrompt}
        onSelect={handleSelectTab}
      />

      <ToastBanner
        message={toast?.message ?? null}
        colorDot={toast?.colorDot}
        palette={palette}
        top={insets.top + CONTROL_HEIGHT.header + SPACE.md}
      />

      <ImageLightbox
        visible={lightboxTarget !== null}
        post={
          lightboxTarget
            ? (posts.find((p) => p.id === lightboxTarget.post.id) ??
              lightboxTarget.post)
            : null
        }
        initialMediaIndex={lightboxTarget?.mediaIndex ?? 0}
        palette={palette}
        onClose={() => setLightboxTarget(null)}
        onSyncMediaIndex={handleLightboxSyncMedia}
        onSaveCurrent={(post, media) => handleSaveCurrent(post, media, true)}
      />

      <DetailModal
        visible={detailTarget !== null}
        palette={palette}
        server={server}
        post={
          detailTarget
            ? (posts.find((p) => p.id === detailTarget.post.id) ??
              detailTarget.post)
            : null
        }
        mediaIndex={detailTarget?.mediaIndex ?? 0}
        tags={tags}
        onClose={() => setDetailTarget(null)}
        onFilterAuthor={handleFilterAuthor}
        onFilterTag={handleFilterTag}
        onFilterColor={handleFilterColor}
        onSaveCurrent={(post, media) => void handleSaveCurrent(post, media)}
        onSaveAll={(post) => void handleSaveAll(post)}
        onToast={showToast}
      />

      <FilterSheet
        visible={filterOpen}
        palette={palette}
        filters={filters}
        tags={tags}
        onClose={() => setFilterOpen(false)}
        onApply={setFilters}
        onRandom={handleRandom}
      />

      <ShortcutGuideSheet
        visible={shortcutGuideOpen}
        palette={palette}
        server={server}
        activeBaseUrl={activeBaseUrl}
        onClose={() => setShortcutGuideOpen(false)}
        onOpenTokenSettings={() => {
          setShortcutGuideOpen(false);
          handleOpenTokenSettings();
        }}
        onMarkSelfCopied={handleMarkSelfCopied}
        onTestClipboardShortcut={handleTestClipboardShortcut}
        onToast={showToast}
      />
    </View>
  );
}

export type _ScrollViewRef = ScrollView;

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
    position: 'relative',
  },
  tabPane: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  activePane: {
    opacity: 1,
    zIndex: 1,
  },
  inactivePane: {
    opacity: 0,
    zIndex: 0,
  },
  feedArea: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  focusHint: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: SPACE.md,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footerLoader: {
    paddingVertical: SPACE.lg,
    alignItems: 'center',
  },
});
