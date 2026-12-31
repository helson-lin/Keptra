import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '@/lib/api'
import { DEFAULT_SORT } from '@/lib/format'
import { isDesktopRuntime } from '@/lib/runtime'
import type {
  Author,
  BoardViewMode,
  Filters,
  Job,
  Post,
  SortKey,
  Stats,
  Tag,
} from '@/lib/types'

const PAGE_SIZE = 60

function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(t)
  }, [value, delay])
  return debounced
}

const EMPTY_FILTERS: Filters = {
  tag: null,
  kind: null,
  q: '',
  author: null,
  platform: null,
  aspect: null,
  color: null,
  colorThreshold: null,
  deleted: 'exclude',
  since: null,
  sort: DEFAULT_SORT,
}

function extractThumbUrl(post: Post): string | null {
  if (post.poster_url) return post.poster_url
  const firstImg = (post.media ?? []).find(
    (m) => m.kind === 'image' || m.kind === 'gif',
  )
  return firstImg?.url ?? null
}

/**
 * Owns all board state: the filtered post list, facet counts, download jobs,
 * spatial view mode, trash counts, and server stats.
 */
export function useBoard() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [boardViewMode, setBoardViewMode] = useState<BoardViewMode>('grid')
  const [posts, setPosts] = useState<Post[]>([])
  const [total, setTotal] = useState(0)
  const [todayCount, setTodayCount] = useState(0)
  const [trashCount, setTrashCount] = useState(0)
  const [todayThumbs, setTodayThumbs] = useState<string[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [untagged, setUntagged] = useState(0)
  const [authors, setAuthors] = useState<Author[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [jobsLoading, setJobsLoading] = useState(false)
  const [loadedFilterKey, setLoadedFilterKey] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const offsetRef = useRef(0)
  const postsLengthRef = useRef(0)
  const busyMoreRef = useRef(false)
  const prevSortRef = useRef<SortKey>(DEFAULT_SORT)

  const debouncedQ = useDebounced(filters.q, 300)
  const activeFilters = useMemo<Filters>(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ],
  )
  const filterKey = JSON.stringify(activeFilters)
  const loading = loadedFilterKey !== filterKey

  const loadPosts = useCallback(
    async (preserveLoaded = false) => {
      try {
        const limit = preserveLoaded
          ? Math.min(300, Math.max(PAGE_SIZE, postsLengthRef.current))
          : PAGE_SIZE
        const page = await api.listPosts(activeFilters, limit, 0)
        setPosts(page.items)
        setTotal(page.total)
        postsLengthRef.current = page.items.length
        offsetRef.current = page.items.length
        setHasMore(page.items.length < page.total)
        setError(null)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setLoadedFilterKey(filterKey)
      }
    },
    [activeFilters, filterKey],
  )

  const loadMore = useCallback(async () => {
    if (busyMoreRef.current || loading || !hasMore) return
    busyMoreRef.current = true
    setLoadingMore(true)
    try {
      const page = await api.listPosts(activeFilters, PAGE_SIZE, offsetRef.current)
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        const next = [...prev, ...page.items.filter((p) => !seen.has(p.id))]
        postsLengthRef.current = next.length
        return next
      })
      offsetRef.current += page.items.length
      setTotal(page.total)
      setHasMore(offsetRef.current < page.total)
    } catch {
      /* ignore transient load-more failures */
    } finally {
      setLoadingMore(false)
      busyMoreRef.current = false
    }
  }, [activeFilters, loading, hasMore])

  const loadFacets = useCallback(async () => {
    const [t, a, s, todayRes, trashRes] = await Promise.allSettled([
      api.tags(),
      api.authors(),
      api.stats(),
      api.listPosts({ ...EMPTY_FILTERS, since: 'today', sort: 'added' }, 6, 0),
      api.listPosts({ ...EMPTY_FILTERS, deleted: 'only', sort: 'added' }, 1, 0),
    ])
    if (t.status === 'fulfilled') {
      setTags(t.value.items)
      setUntagged(t.value.untagged ?? 0)
    }
    if (a.status === 'fulfilled') setAuthors(a.value.items)
    if (s.status === 'fulfilled') setStats(s.value)
    if (todayRes.status === 'fulfilled') {
      setTodayCount(todayRes.value.total)
      const thumbs = todayRes.value.items
        .map(extractThumbUrl)
        .filter((u): u is string => Boolean(u))
        .slice(0, 3)
      setTodayThumbs(thumbs)
    }
    if (trashRes.status === 'fulfilled') {
      setTrashCount(trashRes.value.total)
    }
  }, [])

  // Derive topbar thumbnail stack: prefer today's media, fall back to active board media.
  const recentThumbs = useMemo(() => {
    if (todayThumbs.length > 0) return todayThumbs
    if (filters.deleted === 'only') return []
    return posts
      .map(extractThumbUrl)
      .filter((u): u is string => Boolean(u))
      .slice(0, 3)
  }, [todayThumbs, filters.deleted, posts])

  const loadJobs = useCallback(async () => {
    setJobsLoading(true)
    try {
      const r = await api.listJobs(40)
      setJobs(r.items)
    } catch {
      /* job panel is best-effort */
    } finally {
      setJobsLoading(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    await Promise.all([loadPosts(true), loadFacets(), loadJobs()])
  }, [loadPosts, loadFacets, loadJobs])

  // Post list follows the active filters.
  useEffect(() => {
    offsetRef.current = 0
    postsLengthRef.current = 0
    void loadPosts(false)
  }, [loadPosts])

  // Facets and jobs stay synced via SSE (/api/events), with automatic polling fallback.
  const pending = stats?.pending_jobs ?? 0
  const busy = pending > 0 || jobs.some((j) => j.status === 'queued' || j.status === 'running')
  const lastBusy = useRef(false)
  const [sseConnected, setSseConnected] = useState(false)
  const loadPostsRef = useRef(loadPosts)
  const loadFacetsRef = useRef(loadFacets)
  const loadJobsRef = useRef(loadJobs)

  useEffect(() => {
    loadPostsRef.current = loadPosts
    loadFacetsRef.current = loadFacets
    loadJobsRef.current = loadJobs
  }, [loadPosts, loadFacets, loadJobs])

  useEffect(() => {
    let alive = true
    void Promise.allSettled([
      api.tags(),
      api.authors(),
      api.stats(),
      api.listJobs(40),
      api.listPosts({ ...EMPTY_FILTERS, since: 'today', sort: 'added' }, 6, 0),
      api.listPosts({ ...EMPTY_FILTERS, deleted: 'only', sort: 'added' }, 1, 0),
    ]).then(([tRes, aRes, sRes, jRes, todayRes, trashRes]) => {
      if (!alive) return
      if (tRes.status === 'fulfilled') {
        setTags(tRes.value.items)
        setUntagged(tRes.value.untagged ?? 0)
      }
      if (aRes.status === 'fulfilled') setAuthors(aRes.value.items)
      if (sRes.status === 'fulfilled') setStats(sRes.value)
      if (jRes.status === 'fulfilled') setJobs(jRes.value.items)
      if (todayRes.status === 'fulfilled') {
        setTodayCount(todayRes.value.total)
        const thumbs = todayRes.value.items
          .map(extractThumbUrl)
          .filter((u): u is string => Boolean(u))
          .slice(0, 3)
        setTodayThumbs(thumbs)
      }
      if (trashRes.status === 'fulfilled') {
        setTrashCount(trashRes.value.total)
      }
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (typeof EventSource === 'undefined' || isDesktopRuntime()) return
    let postTimer: number | null = null
    let facetTimer: number | null = null

    const schedulePostsRefresh = () => {
      if (postTimer !== null) window.clearTimeout(postTimer)
      postTimer = window.setTimeout(() => {
        postTimer = null
        void loadPostsRef.current(true)
        void loadFacetsRef.current()
      }, 250)
    }

    const scheduleFacetsRefresh = () => {
      if (facetTimer !== null) window.clearTimeout(facetTimer)
      facetTimer = window.setTimeout(() => {
        facetTimer = null
        void loadFacetsRef.current()
      }, 250)
    }

    const es = new EventSource('/api/events')
    es.addEventListener('connected', () => setSseConnected(true))
    es.onopen = () => setSseConnected(true)
    es.onerror = () => setSseConnected(false)

    es.addEventListener('job', (ev) => {
      try {
        const patch = JSON.parse((ev as MessageEvent).data) as Partial<Job> & { id?: string }
        if (!patch?.id) return
        let matched = false
        setJobs((prev) => {
          const idx = prev.findIndex((j) => j.id === patch.id)
          if (idx >= 0) {
            matched = true
            const next = [...prev]
            next[idx] = { ...next[idx], ...patch }
            return next
          }
          if (patch.url) {
            matched = true
            const created: Job = {
              id: patch.id!,
              url: patch.url,
              post_id: patch.post_id ?? null,
              status: (patch.status as Job['status']) ?? 'queued',
              stage: patch.stage ?? null,
              progress: patch.progress ?? 0,
              message: patch.message ?? null,
              error: patch.error ?? null,
              created_at: patch.created_at ?? new Date().toISOString(),
              started_at: patch.started_at ?? null,
              finished_at: patch.finished_at ?? null,
            }
            return [created, ...prev].slice(0, 40)
          }
          return prev
        })
        if (!matched) void loadJobsRef.current()
        if (patch.status === 'done' || patch.status === 'failed') {
          scheduleFacetsRefresh()
        }
      } catch {
        /* ignore malformed SSE frames */
      }
    })

    es.addEventListener('post', () => {
      schedulePostsRefresh()
    })

    es.addEventListener('tags', () => {
      scheduleFacetsRefresh()
    })

    return () => {
      if (postTimer !== null) window.clearTimeout(postTimer)
      if (facetTimer !== null) window.clearTimeout(facetTimer)
      es.close()
      setSseConnected(false)
    }
  }, [])

  useEffect(() => {
    const period = sseConnected ? 60000 : busy ? 4000 : 20000
    const tick = () => {
      if (document.hidden) return
      void loadJobs()
      void loadFacets()
    }
    const id = window.setInterval(tick, period)
    const onVisibility = () => {
      if (!document.hidden) {
        void loadJobs()
        void loadFacets()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [busy, sseConnected, loadJobs, loadFacets])

  // The moment the last job drains, do one full refresh so finished posts show.
  useEffect(() => {
    if (lastBusy.current && !busy) void refresh()
    lastBusy.current = busy
  }, [busy, refresh])

  const patchFilters = useCallback((patch: Partial<Filters>) => {
    setFilters((prev) => ({ ...prev, ...patch }))
  }, [])

  const setColorFilter = useCallback(
    (hex: string, threshold: number | null = null) => {
      setFilters((prev) => {
        if (!prev.color && prev.sort !== 'color') {
          prevSortRef.current = prev.sort
        }
        return {
          ...prev,
          color: hex,
          colorThreshold: threshold,
          sort: 'color',
        }
      })
    },
    [],
  )

  const clearColorFilter = useCallback(() => {
    setFilters((prev) => ({
      ...prev,
      color: null,
      colorThreshold: null,
      sort: prev.sort === 'color' ? prevSortRef.current : prev.sort,
    }))
  }, [])

  const toggleTag = useCallback((name: string) => {
    setFilters((prev) => ({
      ...prev,
      deleted: 'exclude',
      since: null,
      tag: prev.tag === name ? null : name,
    }))
  }, [])

  const setSort = useCallback((sort: SortKey) => {
    if (sort !== 'color') {
      prevSortRef.current = sort
    }
    setFilters((prev) => ({ ...prev, sort }))
  }, [])

  const resetFilters = useCallback(() => {
    setFilters((prev) => ({
      ...EMPTY_FILTERS,
      deleted: prev.deleted === 'only' ? 'only' : 'exclude',
      sort: prevSortRef.current === 'color' ? DEFAULT_SORT : prevSortRef.current,
    }))
  }, [])

  const addPosts = useCallback(
    async (urls: string[], autoTag?: boolean) => {
      const r = await api.download(urls, autoTag)
      await Promise.all([loadJobs(), loadFacets()])
      return r
    },
    [loadJobs, loadFacets],
  )

  const removePost = useCallback(
    async (id: string, options?: { permanent?: boolean }) => {
      const permanent = Boolean(options?.permanent)
      await api.deletePost(id, { permanent, deleteFiles: true })
      setPosts((prev) => {
        const next = prev.filter((p) => p.id !== id)
        postsLengthRef.current = next.length
        return next
      })
      setTotal((prev) => Math.max(0, prev - 1))
      await Promise.all([loadFacets(), loadJobs()])
    },
    [loadFacets, loadJobs],
  )

  const restorePost = useCallback(
    async (id: string) => {
      const restored = await api.restorePost(id)
      setPosts((prev) => {
        if (filters.deleted === 'only') {
          const next = prev.filter((p) => p.id !== id)
          postsLengthRef.current = next.length
          return next
        }
        return prev
      })
      if (filters.deleted === 'only') {
        setTotal((prev) => Math.max(0, prev - 1))
      }
      await loadFacets()
      return restored
    },
    [filters.deleted, loadFacets],
  )

  const emptyTrash = useCallback(async () => {
    const res = await api.emptyTrash()
    if (filters.deleted === 'only') {
      setPosts([])
      postsLengthRef.current = 0
      offsetRef.current = 0
      setTotal(0)
      setHasMore(false)
    }
    setTrashCount(0)
    await loadFacets()
    return res
  }, [filters.deleted, loadFacets])

  const updatePost = useCallback(
    async (id: string, patch: { note?: string; tags?: string[] }) => {
      const updated = await api.updatePost(id, patch)
      setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, ...updated } : p)))
      if (patch.tags) await loadFacets()
      return updated
    },
    [loadFacets],
  )

  const retagPost = useCallback(
    async (id: string) => {
      const r = await api.retagPost(id)
      setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, tags: r.tags } : p)))
      await loadFacets()
      return r.tags
    },
    [loadFacets],
  )

  const retagAll = useCallback(async () => {
    const r = await api.retagAll()
    await Promise.all([loadPosts(true), loadFacets()])
    return r
  }, [loadPosts, loadFacets])

  const retryJob = useCallback(
    async (id: string) => {
      await api.retryJob(id)
      await loadJobs()
    },
    [loadJobs],
  )

  const tagCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const t of tags) m[t.name] = t.count
    return m
  }, [tags])

  const tagColorMap = useMemo(() => {
    const m = new Map<string, string | undefined>()
    for (const t of tags) m.set(t.name, t.color ?? undefined)
    return m
  }, [tags])

  const tagColor = useCallback(
    (name: string) => tagColorMap.get(name),
    [tagColorMap],
  )

  return {
    filters,
    activeFilters,
    boardViewMode,
    setBoardViewMode,
    posts,
    total,
    todayCount,
    trashCount,
    recentThumbs,
    tags,
    untagged,
    tagCounts,
    tagColor,
    authors,
    stats,
    jobs,
    jobsLoading,
    loading,
    loadingMore,
    hasMore,
    error,
    busy,
    pending,
    patchFilters,
    setColorFilter,
    clearColorFilter,
    toggleTag,
    setSort,
    resetFilters,
    refresh,
    loadMore,
    loadJobs,
    addPosts,
    removePost,
    restorePost,
    emptyTrash,
    updatePost,
    retagPost,
    retagAll,
    retryJob,
  }
}

export type Board = ReturnType<typeof useBoard>
