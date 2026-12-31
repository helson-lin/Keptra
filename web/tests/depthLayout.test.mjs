import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  clampDepthOffset,
  computeCardPosition,
  computeDepthVisuals,
  computeVisibleDepthCards,
  DEPTH_FOCAL_Z,
  DEPTH_MAX_BLUR,
  DEPTH_STEP,
  DEPTH_WINDOW_RADIUS,
  formatDepthMeters,
  getDepthBounds,
  getDepthStrings,
  prefersReducedMotion,
} from '../src/lib/depthLayout'

function makePosts(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `post_${i + 1}`,
    url: `https://x.com/user/status/${i + 1}`,
    author_handle: `designer_${i + 1}`,
    status: 'ready',
    tags: ['UI'],
    media: [
      {
        id: i + 1,
        kind: 'image',
        url: `/media/post_${i + 1}/0.jpg`,
        width: i % 3 === 0 ? 1200 : 800,
        height: i % 3 === 0 ? 900 : 1000,
      },
    ],
  }))
}

describe('web/src/lib/depthLayout — deterministic layout & windowing', () => {
  it('produces deterministic non-overlapping positions across adjacent Z layers', () => {
    const posts = makePosts(12)
    const firstRun = posts.map((p, idx) => computeCardPosition(p, idx, 1200, 720))
    const secondRun = posts.map((p, idx) => computeCardPosition(p, idx, 1200, 720))
    assert.deepEqual(firstRun, secondRun)

    // Adjacent spiral cards should not land on top of each other
    for (let i = 1; i < firstRun.length; i++) {
      const prev = firstRun[i - 1]
      const cur = firstRun[i]
      const dist2d = Math.hypot(cur.x - prev.x, cur.y - prev.y)
      assert.ok(dist2d > 80, `Expected adjacent cards ${i - 1} and ${i} to separate, got ${dist2d}`)
      assert.equal(prev.baseZ - cur.baseZ, DEPTH_STEP)
    }
  })

  it('caps DOM window to ±24 cards (max 49) regardless of total post count', () => {
    const posts = makePosts(120)

    const atStart = computeVisibleDepthCards(posts, 0)
    assert.equal(atStart.focusIndex, 0)
    assert.equal(atStart.cards.length, DEPTH_WINDOW_RADIUS + 1) // indices 0..24 = 25 cards

    const atMidOffset = 60 * DEPTH_STEP
    const atMid = computeVisibleDepthCards(posts, atMidOffset)
    assert.equal(atMid.focusIndex, 60)
    assert.equal(atMid.cards.length, DEPTH_WINDOW_RADIUS * 2 + 1) // 49 cards
    assert.equal(atMid.cards[0].index, 60 - DEPTH_WINDOW_RADIUS)
    assert.equal(atMid.cards[atMid.cards.length - 1].index, 60 + DEPTH_WINDOW_RADIUS)
    assert.ok(atMid.cards.some((c) => c.index === 60 && c.visual.isFocal))

    const { maxOffset } = getDepthBounds(posts.length)
    const atEnd = computeVisibleDepthCards(posts, maxOffset)
    assert.equal(atEnd.focusIndex, 119)
    assert.ok(atEnd.cards.length <= DEPTH_WINDOW_RADIUS * 2 + 1)
    assert.equal(atEnd.cards[atEnd.cards.length - 1].index, 119)
  })

  it('enforces blur (0..6px), opacity (0..1), camera fade, and reduced-motion degradation', () => {
    const focal = computeDepthVisuals(DEPTH_FOCAL_Z, false)
    assert.equal(focal.blur, 0)
    assert.equal(focal.opacity, 1)
    assert.equal(focal.interactive, true)
    assert.equal(focal.isFocal, true)

    const mid = computeDepthVisuals(DEPTH_FOCAL_Z - 300, false)
    assert.ok(mid.blur > 0 && mid.blur <= DEPTH_MAX_BLUR)
    assert.ok(mid.opacity > 0 && mid.opacity < 1)

    const far = computeDepthVisuals(DEPTH_FOCAL_Z - 4000, false)
    assert.equal(far.blur, DEPTH_MAX_BLUR)
    assert.ok(far.opacity >= 0 && far.opacity <= 1)

    const pastCamera = computeDepthVisuals(400, false)
    assert.equal(pastCamera.opacity, 0)
    assert.equal(pastCamera.interactive, false)

    // Reduced motion disables blur completely and provides smooth flat scale
    const reducedFar = computeDepthVisuals(DEPTH_FOCAL_Z - 800, true)
    assert.equal(reducedFar.blur, 0)
    assert.ok(reducedFar.scale >= 0.5 && reducedFar.scale <= 1.2)
    assert.ok(reducedFar.opacity > 0 && reducedFar.opacity <= 1)
  })

  it('handles empty and small post lists cleanly', () => {
    const empty = computeVisibleDepthCards([], 120)
    assert.deepEqual(empty.cards, [])
    assert.equal(empty.totalCount, 0)
    assert.equal(empty.focusIndex, 0)
    assert.equal(clampDepthOffset(500, 0), 0)

    const single = computeVisibleDepthCards(makePosts(1), 0)
    assert.equal(single.cards.length, 1)
    assert.equal(single.cards[0].visual.blur, 0)

    const small = computeVisibleDepthCards(makePosts(3), 120)
    assert.equal(small.cards.length, 3)
    assert.equal(small.focusIndex, 1)
    assert.equal(formatDepthMeters(120), '+120m')
    assert.equal(formatDepthMeters(0), '0m')
    assert.equal(formatDepthMeters(-40), '-40m')
    assert.equal(prefersReducedMotion(), false)
    assert.equal(getDepthStrings('zh').hudLabel, 'Z 轴穿梭')
    assert.equal(getDepthStrings('en').hudLabel, 'Depth')
  })
})
