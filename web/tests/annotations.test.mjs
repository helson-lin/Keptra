import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

import {
  buildShareWithAiMarkdown,
  buildWavePath,
  clamp01,
  collectPostSwatches,
  formatAnnotationRegion,
  getAnnotationStrings,
  normalizeAnnotationCoords,
  normalizeDragShape,
} from '../src/lib/annotations'
import { annotationsApi } from '../src/lib/annotationsApi'

const origFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = origFetch
})

describe('web/src/lib/annotations — coordinates & shape normalization', () => {
  it('clamps normalized coordinates safely into [0, 1]', () => {
    assert.equal(clamp01(-0.5), 0)
    assert.equal(clamp01(0), 0)
    assert.equal(clamp01(0.42), 0.42)
    assert.equal(clamp01(1), 1)
    assert.equal(clamp01(1.75), 1)
    assert.equal(clamp01(Number.NaN), 0)
    assert.equal(clamp01(Number.POSITIVE_INFINITY), 0)
    assert.equal(clamp01(Number.NEGATIVE_INFINITY), 0)
  })

  it('normalizes pin, rect, and wave coordinates without exceeding [0, 1] bounds', () => {
    // Pin always zeroes w and h
    assert.deepEqual(
      normalizeAnnotationCoords('pin', { x: 1.4, y: -0.2, w: 0.5, h: 0.3 }),
      { x: 1, y: 0, w: 0, h: 0 },
    )

    // Rect normalizes reverse drags and clamps bounds
    const reversedRect = normalizeDragShape(
      'rect',
      { x: 0.7, y: 0.8 },
      { x: 0.2, y: 0.3 },
    )
    assert.deepEqual(reversedRect, { x: 0.2, y: 0.3, w: 0.5, h: 0.5 })
    assert.ok(reversedRect.x + reversedRect.w <= 1)
    assert.ok(reversedRect.y + reversedRect.h <= 1)

    const overflowRect = normalizeAnnotationCoords('rect', {
      x: 0.85,
      y: 0.9,
      w: 0.5,
      h: 0.4,
    })
    assert.ok(overflowRect.x >= 0 && overflowRect.x <= 1)
    assert.ok(overflowRect.y >= 0 && overflowRect.y <= 1)
    assert.ok(overflowRect.x + overflowRect.w <= 1)
    assert.ok(overflowRect.y + overflowRect.h <= 1)

    // Wave supports reverse right-to-left horizontal drag and snaps minor vertical jitter to h=0
    const horizontalWave = normalizeDragShape(
      'wave',
      { x: 0.78, y: 0.24 },
      { x: 0.22, y: 0.25 },
    )
    assert.equal(horizontalWave.x, 0.22)
    assert.equal(horizontalWave.w, 0.56)
    assert.equal(horizontalWave.h, 0)
    assert.ok(horizontalWave.x + horizontalWave.w <= 1)

    // Wave supports downward diagonal drag within [0, 1]
    const diagonalWave = normalizeDragShape(
      'wave',
      { x: 0.15, y: 0.2 },
      { x: 0.85, y: 0.45 },
    )
    assert.deepEqual(diagonalWave, { x: 0.15, y: 0.2, w: 0.7, h: 0.25 })
    assert.ok(diagonalWave.x + diagonalWave.w <= 1)
    assert.ok(diagonalWave.y + diagonalWave.h <= 1)
  })

  it('builds valid SVG wave paths and bilingual region labels', () => {
    const path = buildWavePath(20, 40, 220, 40)
    assert.ok(path.startsWith('M 20.0 40.0'))
    assert.ok(path.includes('Q '))

    const degPath = buildWavePath(10, 10, 10, 10)
    assert.equal(degPath, 'M 10.0 10.0')

    assert.equal(
      formatAnnotationRegion(
        { shape: 'rect', x: 0.2, y: 0.3, w: 0.4, h: 0.2, media_position: 0 },
        'en',
      ),
      'Image #1 · Rect (20%, 30% → 60%, 50%)',
    )
    assert.equal(
      formatAnnotationRegion(
        { shape: 'pin', x: 0.5, y: 0.75, w: 0, h: 0, media_position: 1 },
        'zh',
      ),
      '图 2 · 图钉 (50%, 75%)',
    )
    assert.equal(getAnnotationStrings('zh').shareWithAi, '发给我的 AI')
    assert.equal(getAnnotationStrings('en').shareWithAi, 'Share with your AI')
  })
})

describe('web/src/lib/annotations — Share with your AI Markdown builder', () => {
  it('formats full post metadata, VLM caption, overall note, ordered spatial annotations, and deduplicated swatches', () => {
    const post = {
      id: 'p_101',
      url: 'https://x.com/ui_craft/status/101',
      author_name: 'UI Craft',
      author_handle: 'ui_craft',
      text: 'Subtle dual-layer bar chart with neon lime active pill.',
      created_at: '2026-12-30T10:00:00Z',
      visual_caption: 'Dark mobile nutrition tracker dashboard with high-contrast lime accents.',
      note: 'Overall visual rhythm is super restrained.',
      status: 'ready',
      tags: ['Design', 'UI'],
      media: [
        {
          id: 1,
          kind: 'image',
          url: '/media/p_101/0.jpg',
          position: 0,
          swatches: ['#77b82a', '#a3e635', '#121411'],
        },
        {
          id: 2,
          kind: 'image',
          url: '/media/p_101/1.jpg',
          position: 1,
          swatches: ['#A3E635', '#f4f4f5'],
        },
      ],
    }

    const annotations = [
      {
        id: 'ann_2',
        post_id: 'p_101',
        media_position: 1,
        shape: 'pin',
        x: 0.31,
        y: 0.72,
        w: 0,
        h: 0,
        text: 'High-contrast lime active pill locks visual focus',
        created_at: '2026-12-30T10:05:00Z',
      },
      {
        id: 'ann_1',
        post_id: 'p_101',
        media_position: 0,
        shape: 'rect',
        x: 0.2,
        y: 0.3,
        w: 0.4,
        h: 0.2,
        text: 'Dual-dimension bar chart',
        created_at: '2026-12-30T10:02:00Z',
      },
    ]

    assert.deepEqual(collectPostSwatches(post), [
      '#77B82A',
      '#A3E635',
      '#121411',
      '#F4F4F5',
    ])

    const mdEn = buildShareWithAiMarkdown({ post, annotations, locale: 'en' })
    assert.ok(mdEn.includes('# Keptra Visual Reference'))
    assert.ok(mdEn.includes('UI Craft (@ui_craft)'))
    assert.ok(mdEn.includes('https://x.com/ui_craft/status/101'))
    assert.ok(mdEn.includes('## Original Post'))
    assert.ok(mdEn.includes('Subtle dual-layer bar chart'))
    assert.ok(mdEn.includes('## AI Visual Summary'))
    assert.ok(mdEn.includes('Dark mobile nutrition tracker dashboard'))
    assert.ok(mdEn.includes('## Overall Note'))
    assert.ok(mdEn.includes('Overall visual rhythm is super restrained.'))
    assert.ok(mdEn.includes('## Spatial Annotations'))
    // Image #1 annotation must appear before Image #2 annotation
    const idx1 = mdEn.indexOf('1. **[Image #1 · Rect (20%, 30% → 60%, 50%)]** Dual-dimension bar chart')
    const idx2 = mdEn.indexOf('2. **[Image #2 · Pin (31%, 72%)]** High-contrast lime active pill locks visual focus')
    assert.ok(idx1 > 0 && idx2 > idx1)
    assert.ok(mdEn.includes('## Color Palette (HEX)'))
    assert.ok(mdEn.includes('`#77B82A` · `#A3E635` · `#121411` · `#F4F4F5`'))

    const mdZh = buildShareWithAiMarkdown({
      post,
      annotations,
      locale: 'zh',
      noteOverride: '克制的高对比视觉参考',
    })
    assert.ok(mdZh.includes('# Keptra 视觉参考上下文'))
    assert.ok(mdZh.includes('## 为什么收藏这条'))
    assert.ok(mdZh.includes('克制的高对比视觉参考'))
    assert.ok(mdZh.includes('图 1 · 框选 (20%, 30% → 60%, 50%)'))
    assert.ok(mdZh.includes('## 主色板 (HEX)'))
  })

  it('omits empty optional sections for minimal posts', () => {
    const minimal = {
      id: 'p_min',
      url: 'https://x.com/a/status/1',
      status: 'ready',
      tags: [],
      media: [],
    }
    const md = buildShareWithAiMarkdown({ post: minimal, annotations: [], locale: 'en' })
    assert.ok(md.includes('https://x.com/a/status/1'))
    assert.equal(md.includes('## Original Post'), false)
    assert.equal(md.includes('## AI Visual Summary'), false)
    assert.equal(md.includes('## Overall Note'), false)
    assert.equal(md.includes('## Spatial Annotations'), false)
    assert.equal(md.includes('## Color Palette (HEX)'), false)
  })
})

describe('web/src/lib/annotationsApi — CRUD client', () => {
  it('calls GET/POST/PATCH/DELETE endpoints with clamped payloads and parses backend error details', async () => {
    const calls = []
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url: u, method, body, credentials: init?.credentials })

      if (method === 'GET' && u.endsWith('/api/posts/p1/annotations')) {
        return new Response(
          JSON.stringify({
            annotations: [
              { id: 'a1', post_id: 'p1', media_position: 0, shape: 'pin', x: 0.5, y: 0.5, w: 0, h: 0, text: 'hi' },
            ],
          }),
          { status: 200 },
        )
      }
      if (method === 'POST' && u.endsWith('/api/posts/p1/annotations')) {
        return new Response(
          JSON.stringify({ id: 'a2', post_id: 'p1', ...body }),
          { status: 201 },
        )
      }
      if (method === 'PATCH' && u.endsWith('/api/posts/p1/annotations/a2')) {
        return new Response(
          JSON.stringify({ id: 'a2', post_id: 'p1', media_position: 0, shape: 'rect', x: 0.2, y: 0.3, w: 0.4, h: 0.2, text: body.text }),
          { status: 200 },
        )
      }
      if (method === 'DELETE' && u.endsWith('/api/posts/p1/annotations/a2')) {
        return new Response(JSON.stringify({ deleted: true, id: 'a2' }), { status: 200 })
      }
      return new Response(JSON.stringify({ detail: '标注不存在' }), { status: 404 })
    }

    const list = await annotationsApi.list('p1')
    assert.equal(list.length, 1)
    assert.equal(calls[0].credentials, 'same-origin')

    const created = await annotationsApi.create('p1', {
      media_position: 0,
      shape: 'rect',
      x: 0.9,
      y: 0.9,
      w: 0.5,
      h: 0.5,
      text: 'Corner highlight',
    })
    assert.equal(created.id, 'a2')
    assert.ok(calls[1].body.x + calls[1].body.w <= 1)
    assert.ok(calls[1].body.y + calls[1].body.h <= 1)

    const updated = await annotationsApi.update('p1', 'a2', { text: 'Updated text' })
    assert.equal(updated.text, 'Updated text')

    const deleted = await annotationsApi.remove('p1', 'a2')
    assert.deepEqual(deleted, { deleted: true, id: 'a2' })

    await assert.rejects(() => annotationsApi.remove('p1', 'missing'), /标注不存在/)
  })
})
