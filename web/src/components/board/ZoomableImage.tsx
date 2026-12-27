import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'

export interface ImageZoomHandle {
  zoomIn: () => void
  zoomOut: () => void
  reset: () => void
}

type View = { scale: number; x: number; y: number }
const INITIAL: View = { scale: 1, x: 0, y: 0 }

/** Zoom around the cursor, with bounded panning and non-passive wheel handling. */
export function ZoomableImage({ src, ref, onScaleChange }: {
  src: string
  ref?: Ref<ImageZoomHandle>
  onScaleChange: (scale: number) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const viewRef = useRef<View>(INITIAL)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  // Touch gestures (pinch + double-tap) are handled with native listeners so
  // they can be non-passive and call preventDefault.
  const pinch = useRef<{ dist: number; qx: number; qy: number; scale: number } | null>(null)
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null)
  const tapStart = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const lastTouchToggle = useRef(0)
  const [view, setView] = useState<View>(INITIAL)
  const [dragging, setDragging] = useState(false)

  function update(next: View) {
    const box = container.current
    const image = img.current
    if (!box || !image) return
    const limitX = Math.max(0, (image.offsetWidth * next.scale - box.clientWidth) / 2)
    const limitY = Math.max(0, (image.offsetHeight * next.scale - box.clientHeight) / 2)
    next = { ...next, x: Math.max(-limitX, Math.min(limitX, next.x)),
      y: Math.max(-limitY, Math.min(limitY, next.y)) }
    viewRef.current = next
    setView(next)
    onScaleChange(next.scale)
  }

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoom(1.25),
    zoomOut: () => zoom(1 / 1.25),
    reset: () => update(INITIAL),
  }))

  function toggleAt(clientX: number, clientY: number) {
    if (viewRef.current.scale <= 1.05) zoom(2.25, clientX, clientY)
    else update(INITIAL)
  }

  function zoom(factor: number, clientX?: number, clientY?: number) {
    const box = container.current
    if (!box) return
    const current = viewRef.current
    const scale = Math.max(1, Math.min(8, current.scale * factor))
    const rect = box.getBoundingClientRect()
    const x = clientX === undefined ? 0 : clientX - rect.left - rect.width / 2
    const y = clientY === undefined ? 0 : clientY - rect.top - rect.height / 2
    const ratio = scale / current.scale
    update({ scale, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio })
  }

  useEffect(() => {
    const box = container.current
    if (!box) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.clientHeight : 1)
      zoom(Math.exp(-Math.max(-100, Math.min(100, delta)) * 0.002), event.clientX, event.clientY)
    }
    const center = (a: Touch, b: Touch) => {
      const rect = box.getBoundingClientRect()
      return {
        x: (a.clientX + b.clientX) / 2 - rect.left - rect.width / 2,
        y: (a.clientY + b.clientY) / 2 - rect.top - rect.height / 2,
      }
    }
    const distance = (a: Touch, b: Touch) =>
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1

    const touchStart = (event: TouchEvent) => {
      if (event.touches.length >= 2) {
        event.preventDefault()
        const [a, b] = [event.touches[0], event.touches[1]]
        const m = center(a, b)
        const v = viewRef.current
        // Image-local point under the fingers' midpoint.
        pinch.current = { dist: distance(a, b), qx: (m.x - v.x) / v.scale,
          qy: (m.y - v.y) / v.scale, scale: v.scale }
        tapStart.current = null
        lastTap.current = null
        return
      }
      const t = event.touches[0]
      tapStart.current = t ? { x: t.clientX, y: t.clientY, moved: false } : null
    }
    const touchMove = (event: TouchEvent) => {
      const start = pinch.current
      if (start && event.touches.length >= 2) {
        if (event.cancelable) event.preventDefault()
        const [a, b] = [event.touches[0], event.touches[1]]
        const m = center(a, b)
        const scale = Math.max(1, Math.min(8, start.scale * distance(a, b) / start.dist))
        update({ scale, x: m.x - start.qx * scale, y: m.y - start.qy * scale })
        return
      }
      const tap = tapStart.current
      const t = event.touches[0]
      if (tap && t && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10) tap.moved = true
    }
    const touchEnd = (event: TouchEvent) => {
      if (pinch.current) {
        if (event.touches.length < 2) {
          pinch.current = null
          if (viewRef.current.scale < 1.02) update(INITIAL)
        }
        return
      }
      const tap = tapStart.current
      tapStart.current = null
      const t = event.changedTouches[0]
      if (!tap || tap.moved || !t || event.touches.length) return
      const now = Date.now()
      const prev = lastTap.current
      if (prev && now - prev.t < 320 && Math.hypot(t.clientX - prev.x, t.clientY - prev.y) < 40) {
        if (event.cancelable) event.preventDefault()
        lastTap.current = null
        lastTouchToggle.current = now
        toggleAt(t.clientX, t.clientY)
      } else {
        lastTap.current = { t: now, x: t.clientX, y: t.clientY }
      }
    }
    // iOS Safari: stop the page itself from pinch-zooming over the image.
    const gesture = (event: Event) => event.preventDefault()

    const resize = new ResizeObserver(() => update(viewRef.current))
    resize.observe(box)
    box.addEventListener('wheel', wheel, { passive: false })
    box.addEventListener('touchstart', touchStart, { passive: false })
    box.addEventListener('touchmove', touchMove, { passive: false })
    box.addEventListener('touchend', touchEnd, { passive: false })
    box.addEventListener('touchcancel', touchEnd)
    box.addEventListener('gesturestart', gesture)
    return () => {
      resize.disconnect()
      box.removeEventListener('wheel', wheel)
      box.removeEventListener('touchstart', touchStart)
      box.removeEventListener('touchmove', touchMove)
      box.removeEventListener('touchend', touchEnd)
      box.removeEventListener('touchcancel', touchEnd)
      box.removeEventListener('gesturestart', gesture)
    }
    // The listener reads current transform and DOM geometry through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={container} data-zoomable-image
      className="relative flex size-full min-h-0 items-center justify-center overflow-hidden"
      // At 1x keep native scrolling (feeds / carousels) but disable browser
      // pinch and double-tap zoom so our own gestures receive the touches.
      style={{ touchAction: view.scale > 1 ? 'none' : 'pan-x pan-y', cursor: view.scale > 1 ? dragging ? 'grabbing' : 'grab' : 'zoom-in' }}
      onDoubleClick={(event) => {
        // Touch double-tap is already handled in touchend.
        if (Date.now() - lastTouchToggle.current < 600) return
        toggleAt(event.clientX, event.clientY)
      }}
      onPointerDown={(event) => {
        if (viewRef.current.scale <= 1 || event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        setDragging(true)
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start || start.id !== event.pointerId) return
        if (pinch.current) {
          drag.current = { id: start.id, x: event.clientX, y: event.clientY }
          return
        }
        update({ ...viewRef.current, x: viewRef.current.x + event.clientX - start.x,
          y: viewRef.current.y + event.clientY - start.y })
        drag.current = { id: start.id, x: event.clientX, y: event.clientY }
      }}
      onLostPointerCapture={() => { drag.current = null; setDragging(false) }}
    >
      <img ref={img} src={src} alt="" draggable={false}
        className="block max-h-full max-w-full select-none rounded-lg object-contain ring-1 ring-black/[0.08] shadow-[0_12px_36px_-16px_rgba(0,0,0,0.14)] dark:ring-white/[0.12] dark:shadow-[0_16px_44px_-12px_rgba(0,0,0,0.6)]"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
    </div>
  )
}
