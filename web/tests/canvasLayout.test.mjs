import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

import {
  CANVAS_ZOOM_MAX,
  CANVAS_ZOOM_MIN,
  clampZoom,
  clusterByColor,
  clusterByTag,
  computeFitViewport,
  computeInitialCanvasPositions,
  cullVisibleRects,
  getCardSize,
  getPostColorBucket,
  hexToHsl,
  rectsIntersect,
  screenToWorld,
} from '../src/lib/canvasLayout'
import {
  clearDesktopConnection,
  DESKTOP_CONNECTION_STORAGE_KEY,
  extractSupportedPostUrls,
  FOLDERS_COLLAPSED_STORAGE_KEY,
  getApiBaseUrl,
  getAuthHeaders,
  getSidebarShortcutLabel,
  isDesktopRuntime,
  KEPTRA_POST_DRAG_MIME,
  loadDesktopConnection,
  normalizeServerUrl,
  resolveMediaUrl,
  resolvePostMediaUrls,
  saveDesktopConnection,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
} from '../src/lib/runtime'

function makePost(id, overrides = {}) {
  return {
    id,
    url: `https://x.com/u/status/${id}`,
    status: 'ready',
    tags: [],
    media: [],
    ...overrides,
  }
}

describe('web/src/lib/canvasLayout', () => {
  it('converts hex to HSL and classifies posts into color buckets accurately', () => {
    const red = hexToHsl('#DC2626')
    assert.ok(red.s > 0.5)
    assert.ok(red.h < 20 || red.h > 340)

    const bluePost = makePost('b1', {
      media: [{ kind: 'image', url: '/m/b1.jpg', swatches: ['#2563EB'] }],
    })
    const redPost = makePost('r1', {
      media: [{ kind: 'image', url: '/m/r1.jpg', swatches: ['#DC2626'] }],
    })
    const darkPost = makePost('d1', {
      media: [{ kind: 'image', url: '/m/d1.jpg', swatches: ['#18181B'] }],
    })
    const emptyPost = makePost('e1')

    assert.equal(getPostColorBucket(bluePost).key, 'blue')
    assert.equal(getPostColorBucket(redPost).key, 'warm')
    assert.equal(getPostColorBucket(darkPost).key, 'dark')
    assert.equal(getPostColorBucket(emptyPost).key, 'other')
  })

  it('clusters posts by dominant color with non-overlapping card bounds', () => {
    const posts = [
      makePost('p1', { media: [{ kind: 'image', url: '/1.jpg', width: 400, height: 500, swatches: ['#EA580C'] }] }),
      makePost('p2', { media: [{ kind: 'image', url: '/2.jpg', width: 400, height: 400, swatches: ['#DC2626'] }] }),
      makePost('p3', { media: [{ kind: 'image', url: '/3.jpg', width: 500, height: 300, swatches: ['#2563EB'] }] }),
      makePost('p4', { media: [{ kind: 'image', url: '/4.jpg', width: 400, height: 600, swatches: ['#16A34A'] }] }),
    ]

    const { positions, groups } = clusterByColor(posts)
    assert.equal(Object.keys(positions).length, 4)
    assert.equal(groups.length, 3) // warm (2), green (1), blue (1)

    // Verify zero pairwise overlap
    const rects = posts.map((p) => ({
      id: p.id,
      ...positions[p.id],
      ...getCardSize(p),
    }))
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]
        const b = rects[j]
        const overlaps =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y
        assert.equal(overlaps, false, `Expected ${a.id} and ${b.id} not to overlap`)
      }
    }
  })

  it('clusters posts by primary tag with untagged placed last', () => {
    const posts = [
      makePost('t1', { tags: ['UI'] }),
      makePost('t2', { tags: ['UI'] }),
      makePost('t3', { tags: ['Type'] }),
      makePost('t4', { tags: [] }),
    ]

    const { positions, groups } = clusterByTag(posts)
    assert.equal(Object.keys(positions).length, 4)
    assert.deepEqual(
      groups.map((g) => g.key),
      ['UI', 'Type', '__untagged__'],
    )
    assert.equal(groups[0].count, 2)
    assert.equal(groups[2].count, 1)
  })

  it('overlays saved node coordinates without overwriting persisted positions', () => {
    const posts = [makePost('p1'), makePost('p2')]
    const saved = [
      { board_key: 'all', post_id: 'p1', x: 320, y: 180, z_index: 9, updated_at: '2026-01-01' },
    ]
    const { positions } = computeInitialCanvasPositions(posts, saved, 'color')
    assert.deepEqual(positions.p1, { x: 320, y: 180, z_index: 9 })
    assert.equal(typeof positions.p2.x, 'number')
    assert.equal(typeof positions.p2.y, 'number')
  })

  it('culls offscreen rectangles and handles zoom/screen-to-world math', () => {
    assert.equal(clampZoom(0.1), CANVAS_ZOOM_MIN)
    assert.equal(clampZoom(5), CANVAS_ZOOM_MAX)
    assert.equal(clampZoom(1.25), 1.25)

    const pt = screenToWorld(350, 250, { x: 100, y: 50 }, 1.25)
    assert.deepEqual(pt, { x: 200, y: 160 })

    const items = [
      { id: 'visible', x: 100, y: 100, width: 200, height: 200 },
      { id: 'margin', x: 1350, y: 100, width: 200, height: 200 },
      { id: 'far', x: 5000, y: 5000, width: 200, height: 200 },
    ]
    const visible = cullVisibleRects(
      items,
      { x: 0, y: 0, width: 1200, height: 800 },
      200,
    )
    assert.deepEqual(
      visible.map((v) => v.id),
      ['visible', 'margin'],
    )
  })

  it('sizes landscape/portrait cards organically, tests marquee intersection, and computes fit viewport', () => {
    const wide = getCardSize(makePost('w', { media: [{ kind: 'image', url: '/w.jpg', width: 1600, height: 900 }] }))
    const tall = getCardSize(makePost('t', { media: [{ kind: 'image', url: '/t.jpg', width: 800, height: 1200 }] }))
    assert.ok(wide.width > tall.width, `Expected landscape width (${wide.width}) > portrait width (${tall.width})`)
    assert.ok(tall.height > wide.height, `Expected portrait height (${tall.height}) > landscape height (${wide.height})`)

    assert.equal(
      rectsIntersect({ x: 0, y: 0, width: 100, height: 100 }, { x: 80, y: 80, width: 50, height: 50 }),
      true,
    )
    assert.equal(
      rectsIntersect({ x: 0, y: 0, width: 100, height: 100 }, { x: 120, y: 0, width: 50, height: 50 }),
      false,
    )

    const fit = computeFitViewport(
      [
        { x: 100, y: 100, width: 200, height: 200 },
        { x: 900, y: 600, width: 200, height: 200 },
      ],
      1200,
      760,
      60,
    )
    assert.ok(fit.zoom >= CANVAS_ZOOM_MIN && fit.zoom <= 1.1)
    assert.ok(Number.isFinite(fit.pan.x) && Number.isFinite(fit.pan.y))

    assert.deepEqual(computeFitViewport([], 1200, 760), { pan: { x: 0, y: 0 }, zoom: 1 })
  })
})

describe('web/src/lib/runtime (desktop bridge)', () => {
  const origWin = globalThis.window

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', { value: origWin, configurable: true })
  })

  it('normalizes URLs, stays no-op in browser, and rewrites API/media URLs in desktop mode', () => {
    assert.equal(normalizeServerUrl(' https://keptra.example.com/// '), 'https://keptra.example.com')
    assert.equal(normalizeServerUrl('ftp://bad.host'), '')
    assert.equal(normalizeServerUrl('not a url'), '')

    // Default (Node/browser without desktop flag)
    assert.equal(isDesktopRuntime(), false)
    assert.equal(getApiBaseUrl(), '')
    assert.deepEqual(getAuthHeaders(), {})
    assert.equal(resolveMediaUrl('/media/1/a.jpg'), '/media/1/a.jpg')

    // Simulated Tauri / ?desktop=1 environment
    const store = new Map()
    Object.defineProperty(globalThis, 'window', {
      value: {
        __TAURI_INTERNALS__: {},
        location: { search: '' },
        localStorage: {
          getItem: (k) => store.get(k) ?? null,
          setItem: (k, v) => store.set(k, v),
          removeItem: (k) => store.delete(k),
        },
      },
      configurable: true,
    })

    assert.equal(isDesktopRuntime(), true)
    assert.equal(loadDesktopConnection(), null)

    saveDesktopConnection({
      serverUrl: 'https://nas.example.com:8765/',
      apiToken: 'xb_secret_token',
    })
    assert.ok(store.has(DESKTOP_CONNECTION_STORAGE_KEY))
    assert.equal(getApiBaseUrl(), 'https://nas.example.com:8765')
    assert.deepEqual(getAuthHeaders(), { Authorization: 'Bearer xb_secret_token' })
    assert.equal(
      resolveMediaUrl('/media/1/a.jpg'),
      'https://nas.example.com:8765/media/1/a.jpg',
    )
    assert.equal(
      resolveMediaUrl('https://cdn.r2.dev/1/a.jpg'),
      'https://cdn.r2.dev/1/a.jpg',
    )

    const resolved = resolvePostMediaUrls(
      makePost('p1', {
        poster_url: '/media/p1/poster.jpg',
        media: [{ kind: 'image', url: '/media/p1/0.jpg' }],
      }),
    )
    assert.equal(resolved.poster_url, 'https://nas.example.com:8765/media/p1/poster.jpg')
    assert.equal(resolved.media[0].url, 'https://nas.example.com:8765/media/p1/0.jpg')

    clearDesktopConnection()
    assert.equal(loadDesktopConnection(), null)

    assert.equal(SIDEBAR_COLLAPSED_STORAGE_KEY, 'keptra.sidebar.collapsed')
    assert.equal(FOLDERS_COLLAPSED_STORAGE_KEY, 'keptra.sidebar.foldersCollapsed')
    assert.equal(KEPTRA_POST_DRAG_MIME, 'application/x-keptra-post-id')
    assert.deepEqual(
      extractSupportedPostUrls(
        'Check https://x.com/alice/status/1234567890, and https://www.threads.net/@bob/post/abc123. Ignore https://example.com/foo',
      ),
      ['https://x.com/alice/status/1234567890', 'https://www.threads.net/@bob/post/abc123'],
    )
    assert.deepEqual(extractSupportedPostUrls('https://example.com/only'), [])
    assert.ok(
      getSidebarShortcutLabel() === 'Ctrl+\\' ||
        getSidebarShortcutLabel() === '⌘\\',
    )
  })
})
