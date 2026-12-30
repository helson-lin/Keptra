import assert from 'node:assert/strict'
import { describe, it, afterEach } from 'node:test'

import {
  api,
  setUnauthorizedHandler,
  triggerDownload,
  triggerPublicDownload,
} from '../src/lib/api'
import { copyClipboardText } from '../src/lib/clipboard'
import {
  DEFAULT_SORT,
  formatCount,
  formatDate,
  formatDateTime,
  formatDuration,
  formatSize,
  formatSmartDate,
  getSortOptions,
  hexToRgba,
  humanizeError,
  isValidTweetUrl,
  isVideoMedia,
  shortJobUrl,
  tagInk,
  timeAgo,
} from '../src/lib/format'
import { formatTagName, getLocaleOption, tFor, translateJobStage } from '../src/lib/i18n'
import {
  clearRemoteSwatchCache,
  fetchMediaSwatchesQuiet,
  formatSwatchesAsCss,
  formatSwatchesAsSvg,
  formatSwatchesAsTailwind,
  getPresetColorLabel,
  normalizeHexColor,
  normalizeSwatches,
  pickDefaultActiveSwatch,
  PRESET_COLORS,
} from '../src/lib/palette'
import { publicApi } from '../src/lib/publicApi'
import { publicUrl } from '../src/lib/publicBase'
import { cn } from '../src/lib/utils'

const origFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = origFetch
  setUnauthorizedHandler(null)
})

describe('web/src/lib/format', () => {
  it('validates tweet URLs and shortens job links', () => {
    assert.equal(isValidTweetUrl('https://x.com/alice/status/123456789?s=20'), true)
    assert.equal(isValidTweetUrl('https://twitter.com/bob/statuses/987654'), true)
    assert.equal(isValidTweetUrl('https://www.threads.com/@natgeo/post/C8H5FiCtESk'), true)
    assert.equal(isValidTweetUrl('https://threads.net/@user.name/post/C8Kx_s-q-cd?xmt=1'), true)
    assert.equal(isValidTweetUrl('https://www.threads.com/t/C8H5FiCtESk'), true)
    assert.equal(isValidTweetUrl('https://www.threads.com/share/GurGhGZ33'), true)
    assert.equal(isValidTweetUrl('https://xhslink.com/o/97LvNxmEgAw'), true)
    assert.equal(isValidTweetUrl('https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=abc'), true)
    assert.equal(isValidTweetUrl('1234567890'), true)
    assert.equal(isValidTweetUrl(''), false)
    assert.equal(isValidTweetUrl('https://example.com/status/123'), false)

    assert.equal(shortJobUrl('https://x.com/alice/status/12345'), '@alice / status/12345')
    assert.equal(shortJobUrl('https://x.com/i/status/999'), 'x.com / status/999')
    assert.equal(shortJobUrl('https://www.threads.com/@natgeo/post/C8H5FiCtESk'), '@natgeo / post/C8H5FiCtESk')
    assert.equal(shortJobUrl('https://www.threads.net/t/C8H5FiCtESk'), 'threads.com / t/C8H5FiCtESk')
    assert.equal(shortJobUrl('https://www.threads.com/share/GurGhGZ33'), 'threads.com / share/GurGhGZ33')
    assert.equal(shortJobUrl('https://xhslink.com/o/97LvNxmEgAw'), 'xhslink.com / 97LvNxmEgAw')
    assert.equal(shortJobUrl('https://www.xiaohongshu.com/explore/6b138612000000000602463c'), 'xiaohongshu / 6b138612…')
    assert.equal(shortJobUrl('https://example.com/foo/'), 'example.com/foo')
    assert.equal(shortJobUrl('not a url'), 'not a url')
  })

  it('detects video media and formats sizes, counts, durations and colors', () => {
    assert.equal(isVideoMedia({ kind: 'video' }), true)
    assert.equal(isVideoMedia({ kind: 'gif', mime: 'video/mp4' }), true)
    assert.equal(isVideoMedia({ kind: 'gif', mime: 'image/gif' }), false)
    assert.equal(isVideoMedia({ kind: 'image' }), false)
    assert.equal(isVideoMedia(null), false)

    assert.equal(formatSize(0), '—')
    assert.equal(formatSize(512), '512 B')
    assert.equal(formatSize(2048), '2.0 KB')
    assert.equal(formatSize(150 * 1024 * 1024), '150 MB')

    assert.equal(formatCount(null), '0')
    assert.equal(formatCount(42), '42')
    assert.equal(formatCount(1500), '1.5K')
    assert.equal(formatCount(2_500_000), '2.5M')

    assert.equal(formatDuration(0), '')
    assert.equal(formatDuration(65), '1:05')
    assert.equal(formatDuration(3661), '1:01:01')

    assert.equal(hexToRgba('#ff0088', 0.5), 'rgba(255, 0, 136, 0.5)')
    assert.equal(hexToRgba('invalid', 0.2), 'rgba(148, 163, 184, 0.2)')
    assert.deepEqual(tagInk('#123456'), { '--tag-hue': '#123456' })
  })

  it('formats dates, relative time, sort options and humanized errors', () => {
    assert.equal(DEFAULT_SORT, 'added')
    assert.equal(getSortOptions('en').length, 5)
    assert.equal(getSortOptions('zh')[0].value, 'added')

    assert.equal(formatDate(''), '')
    assert.equal(formatDate('not-a-date'), 'not-a-date')
    assert.match(formatDate('2024-05-06T12:00:00Z'), /^\d{4}\/\d{2}\/\d{2}$/)
    assert.match(formatDateTime('2024-05-06T12:30:00Z'), /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)

    const thisYear = new Date().toISOString()
    assert.match(formatSmartDate(thisYear), /^\d{2}\/\d{2}$/)
    assert.match(formatSmartDate('2020-01-15T00:00:00Z'), /^2020\/\d{2}\/\d{2}$/)
    assert.equal(formatSmartDate('invalid'), '')

    assert.equal(timeAgo('', 'en'), '')
    assert.equal(timeAgo('bad', 'en'), '')
    assert.equal(timeAgo(new Date().toISOString(), 'en'), tFor('en', 'time.justNow'))
    assert.equal(
      timeAgo(new Date(Date.now() - 5 * 60_000).toISOString(), 'en'),
      tFor('en', 'time.minutesAgo', { n: 5 }),
    )
    assert.equal(
      timeAgo(new Date(Date.now() - 3 * 3600_000).toISOString(), 'en'),
      tFor('en', 'time.hoursAgo', { n: 3 }),
    )
    assert.equal(
      timeAgo(new Date(Date.now() - 4 * 86400_000).toISOString(), 'en'),
      tFor('en', 'time.daysAgo', { n: 4 }),
    )
    assert.match(timeAgo('2020-01-01T00:00:00Z', 'en'), /^2020\/\d{2}\/\d{2}$/)

    assert.equal(humanizeError('', 'en').summary, tFor('en', 'error.downloadFailed'))
    assert.equal(humanizeError('Unsupported URL: foo', 'en').summary, tFor('en', 'error.unsupportedUrl'))
    assert.equal(humanizeError('age-restricted content', 'en').summary, tFor('en', 'error.restricted'))
    assert.equal(humanizeError('SSL connection timed out', 'en').summary, tFor('en', 'error.networkTimeout'))
    assert.equal(humanizeError('404 post suspended', 'en').summary, tFor('en', 'error.deletedOrUnavailable'))
    const longMsg = 'x'.repeat(120)
    assert.equal(humanizeError(longMsg, 'en').summary.endsWith('…'), true)
  })
})

describe('web/src/lib/i18n, utils & clipboard', () => {
  it('translates locales, tags and job stages accurately', () => {
    assert.equal(getLocaleOption('zh').value, 'zh')
    assert.equal(getLocaleOption('en').shortLabel, 'EN')
    assert.equal(formatTagName('视频', 'zh'), '视频')
    assert.equal(formatTagName('视频', 'en'), 'Video')
    assert.equal(formatTagName('CustomTag', 'en'), 'CustomTag')
    assert.equal(translateJobStage('排队中', 'en'), 'Queued')
    assert.equal(translateJobStage('3 个媒体文件', 'en'), '3 media files')
    assert.equal(translateJobStage('1 个媒体文件', 'en'), '1 media file')
    assert.equal(translateJobStage('排队中', 'zh'), '排队中')
    const hidden = Boolean(0)
    assert.equal(cn('px-2', hidden && 'hidden', 'px-4'), 'px-4')
    assert.equal(publicUrl('/public/posts'), '/public/posts')
  })

  it('copies text via Clipboard API and falls back to execCommand when unavailable', async () => {
    let written = ''
    const origNav = globalThis.navigator
    const origWin = globalThis.window
    const origDoc = globalThis.document
    Object.defineProperty(globalThis, 'window', {
      value: { isSecureContext: true },
      configurable: true,
    })
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        clipboard: {
          writeText: async (text) => {
            written = text
          },
        },
      },
      configurable: true,
    })
    try {
      assert.equal(await copyClipboardText('https://x.com/u/status/1'), true)
      assert.equal(written, 'https://x.com/u/status/1')

      // Fallback when navigator.clipboard fails
      Object.defineProperty(globalThis, 'window', {
        value: { isSecureContext: false },
        configurable: true,
      })
      let selected = false
      let removed = false
      Object.defineProperty(globalThis, 'document', {
        value: {
          createElement: () => ({
            value: '',
            style: {},
            setAttribute() {},
            select() {
              selected = true
            },
            remove() {
              removed = true
            },
          }),
          body: { appendChild() {} },
          execCommand: () => true,
        },
        configurable: true,
      })
      assert.equal(await copyClipboardText('fallback-text'), true)
      assert.equal(selected, true)
      assert.equal(removed, true)
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true })
      Object.defineProperty(globalThis, 'window', { value: origWin, configurable: true })
      Object.defineProperty(globalThis, 'document', { value: origDoc, configurable: true })
    }
  })
})

describe('web/src/lib/api & publicApi', () => {
  it('covers all REST wrapper endpoints, 401 handler, error parsing and downloads', async () => {
    const calls = []
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      calls.push({ url: u, method: init?.method ?? 'GET', body: init?.body })
      if (u.includes('/api/stats')) {
        return new Response(JSON.stringify({ detail: 'expired' }), { status: 401 })
      }
      if (u.includes('/public/posts/bad')) {
        return new Response('err', { status: 500 })
      }
      if (u.includes('/public/posts/1')) {
        return new Response(
          JSON.stringify({
            id: '1',
            url: 'https://x.com/u/status/1',
            status: 'ready',
            tags: [],
            media: [{ kind: 'image', url: '/media/1/a.jpg' }],
          }),
          { status: 200 },
        )
      }
      if (u.includes('/public/posts')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: '1',
                url: 'https://x.com/u/status/1',
                status: 'ready',
                tags: [],
                media: [{ kind: 'image', url: '/media/1/a.jpg' }],
                videos: [],
                images: [{ kind: 'image', url: '/media/1/a.jpg' }],
              },
            ],
            total: 1,
            limit: 60,
            offset: 0,
          }),
          { status: 200 },
        )
      }
      if (u.includes('/api/posts?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 60, offset: 0 }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, items: [], token: 'xb_1', tags: [] }), { status: 200 })
    }

    await api.login('admin', 'pw')
    await api.logout()
    await api.me()
    await api.apiToken()
    await api.rotateApiToken()
    await api.mcpToken()
    await api.rotateMcpToken()
    assert.equal(api.pluginDownloadUrl(), '/api/plugin/download')
    assert.equal(api.downloadPostUrl('1'), '/api/posts/1/download')

    const page = await api.listPosts(
      {
        tag: 'AI',
        kind: 'image',
        q: 'hello',
        author: 'alice',
        platform: 'xiaohongshu',
        aspect: 'portrait',
        sort: 'new',
      },
      60,
      0,
    )
    assert.equal(page.total, 0)
    assert.ok(
      calls.some(
        (c) =>
          c.url.includes('/api/posts?') &&
          c.url.includes('platform=xiaohongshu') &&
          c.url.includes('aspect=portrait'),
      ),
    )
    await api.getPost('1')
    await api.updatePost('1', { note: 'hi', tags: ['AI'] })
    await api.retagPost('1')
    await api.analyzeVisualPost('1')
    await api.analyzeVisualBatch({ limit: 10 })
    await api.analyzeVisualBatchStatus()
    await api.analyzeVisualBatchStop()
    await api.testLlm({ llm_base_url: 'http://127.0.0.1:11434', llm_model: 'qwen2.5vl' })
    await api.retagAll()
    await api.paletteStats()
    await api.recomputePalettes(false, true)
    await api.recomputePalettes(true, true)
    assert.ok(calls.some((c) => c.url.endsWith('/api/posts/palette-stats')))
    assert.ok(
      calls.some(
        (c) =>
          c.url.includes('/api/posts/recompute-palettes?') &&
          c.url.includes('force=true') &&
          c.url.includes('background=true'),
      ),
    )
    await api.deletePost('1', true)
    await api.bulk(['1'], 'add_tags', ['AI'])
    await api.download(['https://x.com/u/status/1'], false)
    await api.listJobs(30)
    await api.retryJob('j1')
    await api.tags()
    await api.createTag('AI', '#fff')
    await api.renameTag('AI', 'ML', '#000')
    await api.deleteTag(1)
    await api.authors()
    await api.settings()
    await api.saveSettings({ auto_tag: true })
    await api.rules()
    await api.saveRules({ categories: {} })
    await api.tunnelStatus()
    await api.saveTunnelConfig({ auto_start: true })
    await api.startTunnel({ cf_mode: 'quick' })
    await api.stopTunnel()
    await api.installTunnelBinary('cloudflared')

    let unauthTriggered = false
    setUnauthorizedHandler(() => {
      unauthTriggered = true
    })
    await assert.rejects(() => api.stats(), /expired/)
    assert.equal(unauthTriggered, true)

    const pub = await publicApi.listPosts(
      {
        tag: 'AI',
        kind: null,
        q: '',
        platform: 'x',
        aspect: 'landscape',
        color: '#2563EB',
        colorThreshold: 125,
        sort: 'color',
      },
      20,
      0,
    )
    assert.equal(pub.items.length, 1)
    assert.ok(
      calls.some(
        (c) =>
          c.url.includes('/public/posts?') &&
          c.url.includes('platform=x') &&
          c.url.includes('aspect=landscape') &&
          c.url.includes('color=%232563EB') &&
          c.url.includes('color_threshold=125'),
      ),
    )
    const single = await publicApi.getPost('1')
    assert.equal(single.id, '1')
    await publicApi.tags()
    await assert.rejects(() => publicApi.getPost('bad'))

    // Anchor download helpers
    const clicked = []
    const origDoc = globalThis.document
    Object.defineProperty(globalThis, 'document', {
      value: {
        createElement: () => ({
          href: '',
          click() {
            clicked.push(this.href)
          },
          remove() {},
        }),
        body: { appendChild() {} },
      },
      configurable: true,
    })
    try {
      triggerDownload('42')
      triggerPublicDownload('42')
      assert.deepEqual(clicked, ['/api/posts/42/download', '/public/posts/42/download'])
    } finally {
      Object.defineProperty(globalThis, 'document', { value: origDoc, configurable: true })
    }
  })
})

describe('web/src/lib/palette', () => {
  it('picks high-saturation default swatch, formats CSS/Tailwind/SVG exports, and degrades quietly on fetch error', async () => {
    assert.equal(normalizeHexColor('136cc5'), '#136CC5')
    assert.equal(normalizeHexColor('  #aabbcc '), '#AABBCC')
    assert.equal(normalizeHexColor('nope'), null)
    assert.deepEqual(normalizeSwatches(['#181c24', '#181C24', 'bad', '#4a6178']), [
      '#181C24',
      '#4A6178',
    ])

    // BDD Scenario 6: high-saturation default swatch & grayscale fallback
    assert.equal(pickDefaultActiveSwatch(['#181C24', '#4A6178', '#E6EDF2']), '#4A6178')
    assert.equal(pickDefaultActiveSwatch(['#111111', '#666666', '#EEEEEE']), '#666666')
    assert.equal(pickDefaultActiveSwatch([]), null)

    const swatches = ['#181C24', '#4A6178', '#E6EDF2']
    assert.equal(
      formatSwatchesAsCss(swatches),
      ':root {\n  --palette-1: #181C24;\n  --palette-2: #4A6178;\n  --palette-3: #E6EDF2;\n}',
    )
    assert.equal(
      formatSwatchesAsTailwind(swatches),
      '@theme {\n  --color-palette-1: #181C24;\n  --color-palette-2: #4A6178;\n  --color-palette-3: #E6EDF2;\n}',
    )
    const svg = formatSwatchesAsSvg(swatches)
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 120"'))
    assert.ok(svg.includes('fill="#181C24"'))
    assert.ok(svg.includes('fill="#4A6178"'))
    assert.ok(svg.includes('fill="#E6EDF2"'))
    assert.equal(formatSwatchesAsCss([]), '')
    assert.equal(formatSwatchesAsTailwind([]), '')
    assert.equal(formatSwatchesAsSvg([]), '')

    assert.equal(PRESET_COLORS.length, 12)
    assert.equal(getPresetColorLabel(PRESET_COLORS[0], 'zh'), '绯红')
    assert.equal(getPresetColorLabel(PRESET_COLORS[0], 'en'), 'Red')
    assert.equal(getSortOptions('en', { includeColor: true })[0].value, 'color')

    // On-demand remote fetch caches hits and silently degrades on 401/network failure
    clearRemoteSwatchCache()
    let calls = 0
    globalThis.fetch = async (url) => {
      calls += 1
      if (String(url).includes('/999/')) {
        return new Response('unauthorized', { status: 401 })
      }
      return new Response(JSON.stringify({ id: 42, swatches: ['#112233', '#ddeeff'] }), {
        status: 200,
      })
    }
    assert.deepEqual(await fetchMediaSwatchesQuiet(42), ['#112233', '#DDEEFF'])
    assert.deepEqual(await fetchMediaSwatchesQuiet(42), ['#112233', '#DDEEFF'])
    assert.equal(calls, 1)
    assert.deepEqual(await fetchMediaSwatchesQuiet(999), [])
    globalThis.fetch = async () => {
      throw new Error('offline')
    }
    assert.deepEqual(await fetchMediaSwatchesQuiet(1000), [])
  })
})
