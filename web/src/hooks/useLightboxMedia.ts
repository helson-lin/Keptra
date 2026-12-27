import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { TouchEvent, WheelEvent } from 'react'

import type { ImageZoomHandle } from '@/components/board/ZoomableImage'
import { isVideoMedia } from '@/lib/format'
import type { MediaItem, Post } from '@/lib/types'
import { useScrollLock } from '@/lib/useScrollLock'

export function sortPostMedia(post: Post): MediaItem[] {
  return post.media?.length
    ? [...post.media].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : [...(post.videos ?? []), ...(post.images ?? [])]
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined') return () => undefined
      const mq = window.matchMedia(query)
      mq.addEventListener('change', onStoreChange)
      return () => mq.removeEventListener('change', onStoreChange)
    },
    [query],
  )
  const getSnapshot = useCallback(
    () => (typeof window !== 'undefined' ? window.matchMedia(query).matches : false),
    [query],
  )
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}

export function useLightboxMedia({
  post,
  open,
  onPrev,
  onNext,
  onEscape,
  onToggleDetail,
  keyboardDisabled = false,
}: {
  post: Post | null
  open: boolean
  onPrev: () => void
  onNext: () => void
  onEscape: () => void
  onToggleDetail?: () => void
  keyboardDisabled?: boolean
}) {
  const postId = post?.id ?? null
  const [mediaSelection, setMediaSelection] = useState<{ postId: string | null; index: number }>({
    postId: null,
    index: 0,
  })
  const [zoomState, setZoomState] = useState<{ key: string; scale: number }>({
    key: '',
    scale: 1,
  })
  const zoomRef = useRef<ImageZoomHandle>(null)
  const touchRef = useRef<{ x: number; y: number; onMedia: boolean } | null>(null)
  const lastWheelNav = useRef(0)

  const media = useMemo(() => (post ? sortPostMedia(post) : []), [post])
  const mediaIndex =
    mediaSelection.postId === postId
      ? Math.min(mediaSelection.index, Math.max(0, media.length - 1))
      : 0

  const setMediaIndex = useCallback(
    (next: number | ((current: number) => number)) => {
      setMediaSelection((prev) => {
        const current = prev.postId === postId ? prev.index : 0
        const resolved = typeof next === 'function' ? next(current) : next
        return { postId, index: resolved }
      })
    },
    [postId],
  )

  const currentMedia = media.length ? media[mediaIndex] : null
  const currentIsImage = Boolean(currentMedia && !isVideoMedia(currentMedia))
  const zoomKey = `${postId ?? ''}:${mediaIndex}`
  const zoomScale = zoomState.key === zoomKey ? zoomState.scale : 1

  const setZoomScale = useCallback(
    (scale: number) => {
      setZoomState({ key: zoomKey, scale })
    },
    [zoomKey],
  )

  useScrollLock(open)

  useEffect(() => {
    if (!open || keyboardDisabled) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const editing = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"]'),
      )
      if (e.key === 'Escape') {
        if (editing && target) {
          target.blur()
          return
        }
        onEscape()
        return
      }
      if (editing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft') onPrev()
      else if (e.key === 'ArrowRight') onNext()
      else if (e.key === '[' && media.length > 1) {
        setMediaIndex((i) => (i - 1 + media.length) % media.length)
      } else if (e.key === ']' && media.length > 1) {
        setMediaIndex((i) => (i + 1) % media.length)
      } else if (e.key >= '1' && e.key <= '9' && media.length > 1) {
        const idx = Number(e.key) - 1
        if (idx < media.length) setMediaIndex(idx)
      } else if (onToggleDetail && e.key.toLowerCase() === 'i') {
        onToggleDetail()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, keyboardDisabled, onPrev, onNext, onEscape, onToggleDetail, media.length, setMediaIndex])

  const handleTouchStart = useCallback((e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0]
    if (!touch) return
    const el = e.target as HTMLElement | null
    touchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      onMedia: Boolean(el?.closest('video, [data-zoomable-image]')),
    }
  }, [])

  const handleTouchEnd = useCallback(
    (e: TouchEvent<HTMLDivElement>) => {
      const start = touchRef.current
      touchRef.current = null
      if (!start || start.onMedia) return
      const touch = e.changedTouches[0]
      if (!touch) return
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.25) return
      if (dx > 0) onPrev()
      else onNext()
    },
    [onPrev, onNext],
  )

  const handleWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || Math.abs(e.deltaX) < 40) return
      const now = Date.now()
      if (now - lastWheelNav.current < 400) return
      lastWheelNav.current = now
      if (e.deltaX > 0) onNext()
      else onPrev()
    },
    [onPrev, onNext],
  )

  return {
    media,
    mediaIndex,
    setMediaIndex,
    currentMedia,
    currentIsImage,
    zoomRef,
    zoomScale,
    setZoomScale,
    handleTouchStart,
    handleTouchEnd,
    handleWheel,
  }
}
