import { useCallback, useEffect, useRef, useState } from 'react';

import {
  fetchPosts,
  fetchTags,
  invalidateRouteCache,
  resolveServerEndpoint,
} from '../api';
import { prefetchImages } from '../components/ui';
import { DEFAULT_SORT, sortMedia } from '../format';
import { useI18n } from '../i18n';
import type {
  ActiveRouteKind,
  Filters,
  Post,
  ServerProfile,
  Tag,
} from '../types';

const PAGE_SIZE = 24;

export function useFeedPosts({
  server,
  activeIndex,
  onResetPosition,
  showToast,
}: {
  server: ServerProfile;
  activeIndex: number;
  onResetPosition: () => void;
  showToast: (message: string, colorDot?: string | null) => void;
}) {
  const { t } = useI18n();
  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<Tag[]>([]);
  const [filters, setFilters] = useState<Filters>({
    tag: null,
    kind: null,
    q: '',
    author: null,
    sort: DEFAULT_SORT,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeBaseUrl, setActiveBaseUrl] = useState(server.baseUrl);
  const [activeRoute, setActiveRoute] = useState<ActiveRouteKind>('lan');

  const activeBaseUrlRef = useRef(server.baseUrl);
  activeBaseUrlRef.current = activeBaseUrl;
  const offsetRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const lastSyncAtRef = useRef(0);

  useEffect(() => {
    invalidateRouteCache(server.id);
    setActiveBaseUrl(server.baseUrl);
    setActiveRoute('lan');
  }, [server.id, server.baseUrl, server.remoteUrl]);

  const resolveActiveUrl = useCallback(
    async (forceReprobe = false): Promise<string> => {
      const { url, route } = await resolveServerEndpoint(server, forceReprobe);
      activeBaseUrlRef.current = url;
      setActiveBaseUrl(url);
      setActiveRoute(route);
      return url;
    },
    [server],
  );

  const silentSyncLatest = useCallback(
    async (notifyNew = false) => {
      try {
        const baseUrl = await resolveActiveUrl(false);
        const [page, tagItems] = await Promise.all([
          fetchPosts(baseUrl, filters, PAGE_SIZE, 0, server.apiToken),
          fetchTags(baseUrl, server.apiToken).catch(() => []),
        ]);
        lastSyncAtRef.current = Date.now();
        setPosts((prev) => {
          const prevHead = prev[0]?.id;
          const nextHead = page.items[0]?.id;
          if (notifyNew && (nextHead !== prevHead || page.total !== total)) {
            showToast(t('feed.syncedNew'));
          }
          if (prev.length > PAGE_SIZE) {
            const freshIds = new Set(page.items.map((p) => p.id));
            const merged = [
              ...page.items,
              ...prev.filter((p) => !freshIds.has(p.id)),
            ];
            offsetRef.current = merged.length;
            return merged;
          }
          offsetRef.current = page.items.length;
          return page.items;
        });
        setTotal(page.total);
        if (tagItems.length > 0) setTags(tagItems);
      } catch {
        /* silent background sync failure is non-fatal */
      }
    },
    [resolveActiveUrl, server.apiToken, filters, total, showToast, t],
  );

  const loadFirstPage = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const baseUrl = await resolveActiveUrl(isRefresh);
        const [page, tagItems] = await Promise.all([
          fetchPosts(baseUrl, filters, PAGE_SIZE, 0, server.apiToken),
          fetchTags(baseUrl, server.apiToken).catch(() => []),
        ]);
        lastSyncAtRef.current = Date.now();
        setPosts(page.items);
        setTotal(page.total);
        setTags(tagItems);
        offsetRef.current = page.items.length;
        onResetPosition();
      } catch (err) {
        setError(err instanceof Error ? err.message : t('feed.connectError'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [resolveActiveUrl, server.apiToken, filters, onResetPosition, t],
  );

  useEffect(() => {
    void loadFirstPage(false);
  }, [loadFirstPage]);

  // Prefetch next 2 slides + previous 1 slide artworks & avatars so swiping is instant
  useEffect(() => {
    if (posts.length === 0) return;
    const urls: (string | null | undefined)[] = [];
    for (const delta of [1, 2, -1]) {
      const p = posts[activeIndex + delta];
      if (!p) continue;
      const sorted = sortMedia(p);
      const first = sorted[0];
      if (first) {
        urls.push(first.kind === 'video' ? p.poster_url : first.url);
      } else if (p.poster_url) {
        urls.push(p.poster_url);
      }
      if (p.author_avatar) urls.push(p.author_avatar);
    }
    prefetchImages(urls);
  }, [posts, activeIndex]);

  const loadMore = useCallback(async () => {
    if (
      loadingMoreRef.current ||
      loading ||
      refreshing ||
      offsetRef.current >= total
    ) {
      return;
    }
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchPosts(
        activeBaseUrlRef.current,
        filters,
        PAGE_SIZE,
        offsetRef.current,
        server.apiToken,
      );
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const next = [...prev, ...page.items.filter((p) => !seen.has(p.id))];
        offsetRef.current = next.length;
        return next;
      });
      setTotal(page.total);
    } catch {
      /* retry on next scroll */
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [server.apiToken, filters, loading, refreshing, total]);

  const clearFilters = useCallback(() => {
    setFilters({
      tag: null,
      kind: null,
      q: '',
      author: null,
      sort: DEFAULT_SORT,
    });
  }, []);

  return {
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
  };
}
