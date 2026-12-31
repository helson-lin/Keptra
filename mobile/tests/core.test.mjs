import assert from 'node:assert/strict'
import { describe, it, afterEach } from 'node:test'

import {
  checkRouteOnResume,
  executeWithFailover,
  extractHostLabel,
  fetchJobs,
  fetchMediaSwatches,
  fetchPosts,
  fetchTags,
  getCachedRoute,
  getPostDownloadUrl,
  invalidateRouteCache,
  normalizeBaseUrl,
  reportMediaLoadError,
  resolveMediaUrl,
  resolveServerEndpoint,
  retryJob,
  rewritePostMediaUrls,
  submitDownload,
  subscribeRouteChange,
  testConnection,
  testDualConnection,
} from '../src/api'
import {
  extractTweetUrls,
  formatCompactDate,
  formatCount,
  formatDate,
  formatDuration,
  formatSize,
  getMetaParts,
  getSortOptions,
  humanizeError,
  isThreadsPost,
  isValidTweetUrl,
  isVideoMedia,
  isXhsPost,
  parseJobMeta,
  shortJobUrl,
  sortMedia,
  timeAgo,
} from '../src/format'
import { parsePairingPayload } from '../src/pairing'
import {
  clearPaletteCache,
  extractSwatches,
  normalizeSwatches,
  pickDefaultActiveSwatch,
  PRESET_COLORS,
} from '../src/paletteExtract'
import {
  buildShortcutApiEndpoint,
  buildShortcutCallbackUrl,
  findMatchingServer,
  isSafeShortcutCallbackUrl,
  parseShortcutIngestUrl,
  safeDecodeURIComponent,
} from '../src/shortcut'

const origFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = origFetch
  invalidateRouteCache()
})

describe('mobile/src/format', () => {
  it('extracts and deduplicates tweet URLs from mixed share text and raw IDs', () => {
    const raw = `
      Check this out: https://fxtwitter.com/alice/status/123456789012?s=20
      and web link https://x.com/i/web/status/444555666777
      and duplicate https://x.com/alice/status/123456789012
      plus https://vxtwitter.com/bob/statuses/987654321098
      and Threads https://www.threads.net/@natgeo/post/C8H5FiCtESk?xmt=1
      duplicate Threads https://threads.com/@natgeo/post/C8H5FiCtESk
      short Threads https://www.threads.com/t/DhE9iJPDHcR
      share Threads https://www.threads.com/share/GurGhGZ33
      小红书文案 http://xhslink.com/o/97LvNxmEgAw，复制本条信息
      xhs full (https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=abc)
      111222333444555
    `
    assert.deepEqual(extractTweetUrls(raw), [
      'https://x.com/alice/status/123456789012',
      'https://x.com/i/status/444555666777',
      'https://x.com/bob/status/987654321098',
      'https://www.threads.com/@natgeo/post/C8H5FiCtESk',
      'https://www.threads.com/t/DhE9iJPDHcR',
      'https://www.threads.com/share/GurGhGZ33',
      'https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=abc',
      'https://xhslink.com/o/97LvNxmEgAw',
      'https://x.com/i/status/111222333444555',
    ])
    assert.deepEqual(extractTweetUrls('   '), [])
    assert.equal(isValidTweetUrl('https://fixupx.com/u/status/1234567890'), true)
    assert.equal(isValidTweetUrl('https://x.com/i/web/status/444555666777'), true)
    assert.equal(isValidTweetUrl('https://www.threads.com/@user.name/post/C8H5FiCtESk'), true)
    assert.equal(isValidTweetUrl('https://threads.net/t/C8H5FiCtESk'), true)
    assert.equal(isValidTweetUrl('https://www.threads.com/share/GurGhGZ33'), true)
    assert.equal(isValidTweetUrl('https://xhslink.com/o/97LvNxmEgAw'), true)
    assert.equal(isValidTweetUrl('https://www.xiaohongshu.com/explore/6b138612000000000602463c'), true)
    assert.equal(isValidTweetUrl('123456789012'), true)
    assert.equal(isValidTweetUrl(''), false)
    assert.equal(isValidTweetUrl('not-a-link'), false)
    assert.equal(getSortOptions('en').length, 5)
  })

  it('sorts media, parses job metadata, formats values and humanizes errors', () => {
    const post = {
      id: '1',
      url: 'https://x.com/alice/status/12345678',
      status: 'ready',
      tags: [],
      width: 1920,
      height: 1080,
      total_size: 2048,
      duration: 15,
      created_at: '2025-02-03T00:00:00Z',
      media: [
        { kind: 'image', url: 'b.jpg', position: 2 },
        { kind: 'image', url: 'a.jpg', position: 0 },
      ],
    }
    assert.deepEqual(
      sortMedia(post).map((m) => m.url),
      ['a.jpg', 'b.jpg'],
    )
    assert.equal(isThreadsPost({ id: 'threads_C8H5FiCtESk' }), true)
    assert.equal(isThreadsPost({ source: 'threads' }), true)
    assert.equal(isThreadsPost({ url: 'https://www.threads.com/@natgeo/post/C8H5FiCtESk' }), true)
    assert.equal(isThreadsPost({ id: '123456', url: 'https://x.com/u/status/123456' }), false)
    assert.equal(isThreadsPost(null), false)
    assert.equal(isXhsPost({ id: 'xhs_6b138612000000000602463c' }), true)
    assert.equal(isXhsPost({ source: 'xiaohongshu' }), true)
    assert.equal(isXhsPost({ url: 'https://xhslink.com/o/97LvNxmEgAw' }), true)
    assert.equal(isXhsPost({ id: '123456', url: 'https://x.com/u/status/123456' }), false)

    assert.equal(isVideoMedia({ kind: 'video' }), true)
    assert.equal(isVideoMedia({ kind: 'gif', mime: 'video/mp4' }), true)
    assert.equal(isVideoMedia({ kind: 'image' }), false)
    assert.equal(isVideoMedia(null), false)

    const meta = parseJobMeta('https://x.com/alice/status/1234567890', 'en')
    assert.equal(meta.author, '@alice')
    assert.equal(meta.shortId, '#567890')
    assert.equal(parseJobMeta('https://x.com/i/status/1234', 'en').author, null)
    assert.equal(parseJobMeta('https://example.com/a/b', 'en').fallback, 'example.com/a/b')
    assert.equal(parseJobMeta('not-url', 'en').fallback, 'not-url')
    const thMeta = parseJobMeta('https://www.threads.com/@natgeo/post/C8H5FiCtESk', 'en')
    assert.equal(thMeta.author, '@natgeo')
    assert.equal(thMeta.shortId, '#iCtESk')
    assert.equal(shortJobUrl('https://x.com/alice/status/123'), '@alice / status/123')
    assert.equal(shortJobUrl('https://x.com/i/status/123'), 'x.com / status/123')
    assert.equal(shortJobUrl('https://www.threads.net/@natgeo/post/C8H5FiCtESk'), '@natgeo / post/C8H5FiCtESk')
    assert.equal(shortJobUrl('https://www.threads.com/t/C8H5FiCtESk'), 'threads.com / t/C8H5FiCtESk')
    assert.equal(shortJobUrl('https://www.threads.com/share/GurGhGZ33'), 'threads.com / share/GurGhGZ33')
    assert.equal(shortJobUrl('https://xhslink.com/o/97LvNxmEgAw'), 'xhslink.com / 97LvNxmEgAw')
    assert.equal(parseJobMeta('https://xhslink.com/o/97LvNxmEgAw', 'en').shortId, '#xmEgAw')
    assert.equal(shortJobUrl('not-url'), 'not-url')

    assert.equal(formatSize(0), '')
    assert.equal(formatSize(512), '512 B')
    assert.equal(formatSize(1024), '1.0 KB')
    assert.equal(formatCount(null), '0')
    assert.equal(formatCount(12_000), '12.0K')
    assert.equal(formatCount(3_000_000), '3.0M')
    assert.equal(formatDuration(0), '')
    assert.equal(formatDuration(125), '2:05')
    assert.equal(formatDuration(3665), '1:01:05')
    assert.match(formatDate('2025-02-03T00:00:00Z'), /^2025\/\d{2}\/\d{2}$/)
    assert.equal(formatDate('invalid'), 'invalid')
    assert.match(formatCompactDate(new Date().toISOString()), /^\d{2}\/\d{2}$/)
    assert.match(formatCompactDate('2020-02-03T00:00:00Z'), /^2020\/\d{2}\/\d{2}$/)

    assert.equal(timeAgo('', 'en'), '')
    assert.equal(timeAgo('bad', 'en'), '')
    assert.ok(timeAgo(new Date().toISOString(), 'en').length > 0)
    assert.ok(timeAgo(new Date(Date.now() - 3 * 60_000).toISOString(), 'en').includes('3'))
    assert.ok(timeAgo(new Date(Date.now() - 2 * 3600_000).toISOString(), 'en').includes('2'))
    assert.ok(timeAgo(new Date(Date.now() - 5 * 86400_000).toISOString(), 'en').includes('5'))
    assert.match(timeAgo('2020-01-01T00:00:00Z', 'en'), /^2020\//)

    assert.ok(humanizeError('', 'en').length > 0)
    assert.ok(humanizeError('Unsupported URL', 'en').length > 0)
    assert.ok(humanizeError('age-restricted tweet', 'en').length > 0)
    assert.ok(humanizeError('timeout occurred', 'en').length > 0)
    assert.ok(humanizeError('404 deleted', 'en').length > 0)
    assert.equal(humanizeError('a'.repeat(100), 'en').endsWith('…'), true)

    assert.ok(getMetaParts(post, post.media, post.media[0], 'en').length >= 2)
    assert.ok(
      getMetaParts({ ...post, width: null, height: null, media_kind: 'video' }, [], null, 'en').length >= 1,
    )
  })
})

describe('mobile/src/pairing', () => {
  it('parses keptra:// and JSON pairing payloads', () => {
    const uri =
      'keptra://connect?name=NAS&url=http%3A%2F%2F192.168.1.10%3A8765&remote=https%3A%2F%2Fxb.example.com&token=xb_abc'
    const p1 = parsePairingPayload(`Scan result: ${uri}`)
    assert.deepEqual(p1, {
      name: 'NAS',
      baseUrl: 'http://192.168.1.10:8765',
      remoteUrl: 'https://xb.example.com',
      apiToken: 'xb_abc',
    })

    const p2 = parsePairingPayload('keptra://connect?url=192.168.1.20:8765&remote=http://192.168.1.20:8765')
    assert.equal(p2?.baseUrl, 'http://192.168.1.20:8765')
    assert.equal(p2?.remoteUrl, undefined)

    const p2Upper = parsePairingPayload('KEPTRA://connect?url=192.168.1.21:8765')
    assert.equal(p2Upper?.baseUrl, 'http://192.168.1.21:8765')

    const p3 = parsePairingPayload(
      JSON.stringify({ url: 'https://my.nas.dev/', remote: 'https://alt.nas.dev', token: 'xb_json' }),
    )
    assert.equal(p3?.baseUrl, 'https://my.nas.dev')
    assert.equal(p3?.remoteUrl, 'https://alt.nas.dev')
    assert.equal(p3?.apiToken, 'xb_json')

    assert.equal(parsePairingPayload(''), null)
    assert.equal(parsePairingPayload('not valid'), null)
    assert.equal(parsePairingPayload('{bad json}'), null)
    assert.equal(parsePairingPayload('{}'), null)
  })
})

describe('mobile/src/api', () => {
  it('normalizes URLs, resolves endpoints, tests connections and calls REST endpoints', async () => {
    assert.equal(normalizeBaseUrl('192.168.1.2:8765/'), 'http://192.168.1.2:8765')
    assert.equal(normalizeBaseUrl('https://demo.dev///'), 'https://demo.dev')
    assert.equal(normalizeBaseUrl(''), '')
    assert.equal(extractHostLabel('https://demo.dev:8443/app'), 'demo.dev:8443')
    assert.equal(
      getPostDownloadUrl('http://nas:8765', '99', 'xb_tok'),
      'http://nas:8765/public/posts/99/download?token=xb_tok',
    )
    assert.equal(
      getPostDownloadUrl('http://nas:8765', '99'),
      'http://nas:8765/public/posts/99/download',
    )

    assert.equal(
      resolveMediaUrl('http://nas:8765', '/media/1/a.jpg', 'xb_tok'),
      'http://nas:8765/media/1/a.jpg?token=xb_tok',
    )
    assert.equal(
      resolveMediaUrl('http://nas:8765', 'https://r2.example/a.jpg', 'xb_tok'),
      'https://r2.example/a.jpg',
    )
    assert.equal(resolveMediaUrl('http://nas:8765', null), null)

    let probeCalls = 0
    let lastPostsUrl = ''
    globalThis.fetch = async (url, init) => {
      probeCalls += 1
      const s = String(url)
      if (s.startsWith('http://lan:8765/healthz')) {
        throw new Error('LAN unreachable')
      }
      if (s.startsWith('https://remote.dev/healthz') || s.startsWith('http://ok.lan/healthz')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      if (s.includes('/api/auth/me')) {
        const auth = init?.headers?.Authorization || ''
        if (auth === 'Bearer xb_secret') {
          return new Response(JSON.stringify({ authenticated: true }), { status: 200 })
        }
        return new Response(JSON.stringify({ authenticated: false }), { status: 401 })
      }
      if (s.includes('/public/posts')) {
        lastPostsUrl = s
        return new Response(
          JSON.stringify({
            items: [
              {
                id: '1',
                url: 'https://x.com/u/status/1',
                status: 'ready',
                tags: [],
                poster_url: '/media/1/poster.jpg',
                media: [{ kind: 'image', url: '/media/1/a.jpg' }],
              },
            ],
            total: 1,
            limit: 24,
            offset: 0,
          }),
          { status: 200 },
        )
      }
      if (s.includes('/public/tags')) {
        return new Response(JSON.stringify({ items: [{ id: 1, name: 'AI', count: 1 }] }), { status: 200 })
      }
      if (s.includes('/api/download')) {
        return new Response(JSON.stringify({ queued: 1, job_ids: ['j1'], rejected: [] }), { status: 200 })
      }
      if (s.includes('/api/jobs?')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'j1', url: 'https://x.com/u/status/1', status: 'done' }] }),
          { status: 200 },
        )
      }
      if (s.includes('/api/jobs/j1/retry')) {
        return new Response(JSON.stringify({ job_id: 'j2' }), { status: 200 })
      }
      return new Response(JSON.stringify({ detail: 'bad' }), { status: 500 })
    }

    const server = {
      id: 'srv1',
      name: 'Home',
      baseUrl: 'http://lan:8765',
      remoteUrl: 'https://remote.dev',
      apiToken: 'xb_secret',
    }
    const ep1 = await resolveServerEndpoint(server)
    assert.deepEqual(ep1, { url: 'https://remote.dev', route: 'remote' })
    const callsAfterFirst = probeCalls
    const ep2 = await resolveServerEndpoint(server)
    assert.deepEqual(ep2, ep1)
    assert.equal(probeCalls, callsAfterFirst)

    // testConnection & testDualConnection branches
    assert.equal((await testConnection('')).ok, false)
    assert.equal((await testConnection('https://remote.dev')).tokenStatus, 'none')
    assert.equal((await testConnection('https://remote.dev', 'xb_secret')).tokenStatus, 'valid')
    assert.equal((await testConnection('https://remote.dev', 'xb_wrong')).tokenStatus, 'invalid')
    assert.equal((await testConnection('http://lan:8765')).ok, false)

    const dualRemoteOnly = await testDualConnection('http://lan:8765', 'https://remote.dev', 'xb_secret')
    assert.equal(dualRemoteOnly.ok, true)
    assert.equal(dualRemoteOnly.tokenStatus, 'valid')

    const dualBoth = await testDualConnection('http://ok.lan', 'https://remote.dev', 'xb_secret')
    assert.equal(dualBoth.ok, true)

    const page = await fetchPosts(
      ep1.url,
      {
        tag: 'AI',
        kind: null,
        q: '',
        author: null,
        platform: 'threads',
        aspect: 'tall',
        sort: 'new',
      },
      24,
      0,
      'xb_secret',
    )
    assert.equal(page.items[0].media[0].url, 'https://remote.dev/media/1/a.jpg?token=xb_secret')
    assert.ok(lastPostsUrl.includes('platform=threads'))
    assert.ok(lastPostsUrl.includes('aspect=tall'))

    const tags = await fetchTags(ep1.url, 'xb_secret')
    assert.equal(tags[0].name, 'AI')

    const dl = await submitDownload(ep1.url, 'xb_secret', ['https://x.com/u/status/1'], true)
    assert.equal(dl.queued, 1)

    const jobsList = await fetchJobs(ep1.url, 'xb_secret', 10)
    assert.equal(jobsList[0].id, 'j1')

    const retried = await retryJob(ep1.url, 'xb_secret', 'j1')
    assert.equal(retried.job_id, 'j2')
  })

  it('auto-fails over LAN -> tunnel, avoids duplicate POST on live slow LAN, recovers LAN, and rewrites media URLs', async () => {
    const server = {
      id: 'srv_failover',
      name: 'Home',
      baseUrl: 'http://lan:8765',
      remoteUrl: 'https://remote.dev',
      apiToken: 'xb_tok',
    }

    let lanOnline = true
    let remoteOnline = true
    const events = []
    const unsub = subscribeRouteChange(server.id, (ev) => events.push(ev))

    globalThis.fetch = async (url) => {
      const s = String(url)
      if (s.startsWith('http://lan:8765/healthz')) {
        if (!lanOnline) throw new TypeError('Network request failed')
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      if (s.startsWith('https://remote.dev/healthz')) {
        if (!remoteOnline) throw new TypeError('Network request failed')
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      if (s.includes('/public/tags')) {
        if (s.startsWith('http://lan:8765') && !lanOnline) {
          throw new TypeError('Network request failed')
        }
        return new Response(JSON.stringify({ items: [{ id: 1, name: 'OK', count: 1 }] }), { status: 200 })
      }
      if (s.includes('/api/auth/me')) {
        return new Response(JSON.stringify({ authenticated: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ detail: 'unauthorized' }), { status: 401 })
    }

    // 1. Start on LAN
    assert.deepEqual(await resolveServerEndpoint(server), {
      url: 'http://lan:8765',
      route: 'lan',
    })

    // 2. WiFi drops: executeWithFailover switches directly to remote & notifies listener
    lanOnline = false
    const switched = await executeWithFailover(server, (url, timeoutMs) =>
      fetchTags(url, server.apiToken, timeoutMs),
    )
    assert.equal(switched.route, 'remote')
    assert.equal(switched.url, 'https://remote.dev')
    assert.equal(switched.result[0].name, 'OK')
    assert.equal(events.at(-1)?.route, 'remote')

    // 3. Rewrite existing post media URLs from LAN to tunnel, leaving external URLs intact
    const samplePost = {
      id: 'p1',
      url: 'https://x.com/u/status/1',
      status: 'ready',
      tags: [],
      author_avatar: 'http://lan:8765/media/1/avatar.jpg?token=xb_tok',
      poster_url: 'https://cdn.r2.dev/poster.jpg',
      media: [
        { kind: 'image', url: 'http://lan:8765/media/1/a.jpg?token=xb_tok' },
        { kind: 'image', url: 'https://cdn.r2.dev/b.jpg' },
      ],
    }
    const rewritten = rewritePostMediaUrls(samplePost, server, 'https://remote.dev')
    assert.equal(rewritten.author_avatar, 'https://remote.dev/media/1/avatar.jpg?token=xb_tok')
    assert.equal(rewritten.poster_url, 'https://cdn.r2.dev/poster.jpg')
    assert.equal(rewritten.media[0].url, 'https://remote.dev/media/1/a.jpg?token=xb_tok')
    assert.equal(rewritten.media[1].url, 'https://cdn.r2.dev/b.jpg')

    // 4. Back on WiFi: checkRouteOnResume switches back to LAN
    lanOnline = true
    await checkRouteOnResume(server)
    assert.deepEqual(getCachedRoute(server), { url: 'http://lan:8765', route: 'lan' })
    assert.equal(events.at(-1)?.route, 'lan')

    // 5. Non-switchable HTTP 401 does NOT trigger failover
    lanOnline = true
    await assert.rejects(() =>
      executeWithFailover(server, (url, timeoutMs) =>
        fetchJobs(url, 'bad', 10, timeoutMs),
      ),
    )
    assert.deepEqual(getCachedRoute(server), { url: 'http://lan:8765', route: 'lan' })

    // 6. Media error on LAN triggers failover ONLY when LAN /healthz fails
    assert.equal(
      await reportMediaLoadError(server, 'http://lan:8765/media/1/missing.jpg'),
      false,
    )
    invalidateRouteCache(server.id)
    await resolveServerEndpoint(server)
    lanOnline = false
    assert.equal(
      await reportMediaLoadError(server, 'http://lan:8765/media/1/a.jpg'),
      true,
    )
    assert.deepEqual(getCachedRoute(server), { url: 'https://remote.dev', route: 'remote' })

    // 7. Non-idempotent POST timeout does NOT retry on remote if LAN is still alive
    lanOnline = true
    invalidateRouteCache(server.id)
    await resolveServerEndpoint(server)
    let postAttempts = 0
    await assert.rejects(() =>
      executeWithFailover(
        server,
        async () => {
          postAttempts += 1
          const err = new Error('Timed out')
          err.name = 'AbortError'
          throw err
        },
        { idempotent: false },
      ),
    )
    assert.equal(postAttempts, 1)

    // 8. testDualConnection updates cached route when serverId is passed
    lanOnline = false
    remoteOnline = true
    const dual = await testDualConnection(
      server.baseUrl,
      server.remoteUrl,
      server.apiToken,
      server.id,
    )
    assert.equal(dual.ok, true)
    assert.deepEqual(getCachedRoute(server), { url: 'https://remote.dev', route: 'remote' })

    unsub()
  })
})

describe('mobile/src/paletteExtract', () => {
  it('prefers backend swatches per media item, fetches on demand, caches, and avoids fake hashes', async () => {
    clearPaletteCache()
    assert.deepEqual(normalizeSwatches(['#aa1122', '#AA1122', 'invalid', '#00ff00']), [
      '#AA1122',
      '#00FF00',
    ])

    // 1. Inline backend swatches returned immediately without calling remote
    let remoteCalls = 0
    const inline = await extractSwatches('https://cdn.example/img1.jpg', {
      mediaId: 101,
      serverSwatches: ['#102030', '#aabbcc'],
      fetchRemote: async () => {
        remoteCalls += 1
        return ['#FFFFFF']
      },
    })
    assert.deepEqual(inline, ['#102030', '#AABBCC'])
    assert.equal(remoteCalls, 0)

    // 2. Subsequent call for same mediaId hits cache even without serverSwatches
    const cached = await extractSwatches('https://cdn.example/img1.jpg', {
      mediaId: 101,
      fetchRemote: async () => {
        remoteCalls += 1
        return ['#FFFFFF']
      },
    })
    assert.deepEqual(cached, ['#102030', '#AABBCC'])
    assert.equal(remoteCalls, 0)

    // 3. Different image in same post (mediaId: 102) fetches on-demand via backend API
    globalThis.fetch = async (url) => {
      assert.ok(String(url).includes('/public/media/102/swatches'))
      return new Response(
        JSON.stringify({ id: 102, swatches: ['#223344', '#ddeeff'] }),
        { status: 200 },
      )
    }
    const fetched = await extractSwatches('https://cdn.example/img2.jpg', {
      mediaId: 102,
      fetchRemote: () => fetchMediaSwatches('http://nas:8765', 102, 'xb_tok'),
    })
    assert.deepEqual(fetched, ['#223344', '#DDEEFF'])
    assert.notDeepEqual(fetched, inline)

    // 4. When remote fails on native (no DOM), returns [] instead of fake URL-hash colors
    const failed = await extractSwatches('https://cdn.example/img3.jpg', {
      mediaId: 103,
      fetchRemote: async () => {
        throw new Error('404')
      },
    })
    assert.deepEqual(failed, [])

    // 5. Default active swatch picks highest saturation (avoids shadow black), middle for grayscale
    assert.equal(pickDefaultActiveSwatch(['#181C24', '#4A6178', '#E6EDF2']), '#4A6178')
    assert.equal(pickDefaultActiveSwatch(['#111111', '#666666', '#EEEEEE']), '#666666')
    assert.equal(pickDefaultActiveSwatch([]), null)
    assert.equal(PRESET_COLORS.length, 12)

    // 6. Sort options include Closest Color when color filter is active
    const withColorSort = getSortOptions('en', { includeColor: true })
    assert.equal(withColorSort[0].value, 'color')

    // 7. fetchPosts forwards color & color_threshold query params
    let seenUrl = ''
    globalThis.fetch = async (url) => {
      seenUrl = String(url)
      return new Response(
        JSON.stringify({ items: [], total: 0, limit: 24, offset: 0, color_applied: '#2563EB' }),
        { status: 200 },
      )
    }
    const colorPage = await fetchPosts(
      'http://nas:8765',
      {
        tag: null,
        kind: null,
        q: '',
        author: null,
        color: '#2563EB',
        colorThreshold: 125,
        sort: 'color',
      },
      24,
      0,
      'xb_tok',
    )
    assert.ok(seenUrl.includes('color=%232563EB'))
    assert.ok(seenUrl.includes('color_threshold=125'))
    assert.ok(seenUrl.includes('sort=color'))
    assert.equal(colorPage.color_applied, '#2563EB')
  })
})

describe('mobile/src/shortcut', () => {
  it('parses clipboard triggers, aliases, encoded/unencoded payloads and flags', () => {
    // Clipboard triggers & empty text fallback
    assert.deepEqual(parseShortcutIngestUrl('keptra://ingest'), {
      source: 'clipboard',
      urls: [],
      rawText: '',
      autoTag: true,
      autoSubmit: true,
      tab: 'ingest',
    })
    assert.equal(parseShortcutIngestUrl('keptra://clipboard')?.source, 'clipboard')
    assert.equal(parseShortcutIngestUrl('keptra://ingest?source=clipboard')?.source, 'clipboard')
    assert.equal(parseShortcutIngestUrl('keptra://ingest?text=')?.source, 'clipboard')

    // Action aliases
    for (const alias of ['import', 'add', 'save', 'download', 'shortcut', 'share']) {
      const parsed = parseShortcutIngestUrl(
        `keptra://${alias}?url=${encodeURIComponent('https://x.com/alice/status/123456789012')}`,
      )
      assert.deepEqual(parsed?.urls, ['https://x.com/alice/status/123456789012'])
    }

    // Multiple url= params, bare query, path payload
    const multi = parseShortcutIngestUrl(
      'keptra://ingest?url=https://x.com/a/status/111222333444&url=https://www.threads.com/@natgeo/post/C8H5FiCtESk',
    )
    assert.deepEqual(multi?.urls, [
      'https://x.com/a/status/111222333444',
      'https://www.threads.com/@natgeo/post/C8H5FiCtESk',
    ])
    assert.deepEqual(
      parseShortcutIngestUrl('keptra://ingest?https://x.com/a/status/111222333444')?.urls,
      ['https://x.com/a/status/111222333444'],
    )
    assert.deepEqual(
      parseShortcutIngestUrl('keptra://ingest/https://x.com/a/status/111222333444')?.urls,
      ['https://x.com/a/status/111222333444'],
    )

    // Unencoded Xiaohongshu URL with foreign & parameters, literal 50%, and #hashtag
    const xhsRaw =
      'keptra://ingest?text=50%折扣 #设计灵感 https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=ab+cd&source=webshare&xsec_source=pc_feed&autoTag=0&autoSubmit=0&tab=feed&server=Home'
    const xhsParsed = parseShortcutIngestUrl(xhsRaw)
    assert.ok(xhsParsed)
    assert.equal(xhsParsed.source, 'url')
    assert.equal(xhsParsed.autoTag, false)
    assert.equal(xhsParsed.autoSubmit, false)
    assert.equal(xhsParsed.tab, 'feed')
    assert.equal(xhsParsed.serverHint, 'Home')
    assert.deepEqual(xhsParsed.urls, [
      'https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=ab+cd&source=webshare&xsec_source=pc_feed',
    ])

    // Unencoded caption with #hashtag before link
    const hashtagBefore = parseShortcutIngestUrl(
      'keptra://ingest?text=超好看 #UI设计 http://xhslink.com/o/97LvNxmEgAw&auto_tag=false&auto=false&open=stay',
    )
    assert.ok(hashtagBefore)
    assert.deepEqual(hashtagBefore.urls, ['https://xhslink.com/o/97LvNxmEgAw'])
    assert.equal(hashtagBefore.autoTag, false)
    assert.equal(hashtagBefore.autoSubmit, false)
    assert.equal(hashtagBefore.tab, 'stay')

    // safeDecodeURIComponent leaves invalid % and + intact
    assert.equal(safeDecodeURIComponent('50%折扣+ab%20cd'), '50%折扣+ab cd')
    assert.equal(safeDecodeURIComponent('%E0%A4%A'), '%E0%A4%A')

    // x-callback-url & callback URL safety
    const cb = parseShortcutIngestUrl(
      `keptra://x-callback-url/ingest?text=${encodeURIComponent('https://x.com/i/web/status/444555666777')}&x-success=${encodeURIComponent('shortcuts://x-callback-url/run-shortcut?name=Done')}&x-error=${encodeURIComponent('https://evil.example/steal')}`,
    )
    assert.ok(cb)
    assert.deepEqual(cb.urls, ['https://x.com/i/status/444555666777'])
    assert.equal(cb.xSuccess, 'shortcuts://x-callback-url/run-shortcut?name=Done')
    assert.equal(cb.xError, undefined)

    assert.equal(isSafeShortcutCallbackUrl('shortcuts-production://open'), 'shortcuts-production://open')
    assert.equal(isSafeShortcutCallbackUrl('tel:12345'), undefined)
    assert.equal(isSafeShortcutCallbackUrl('javascript:alert(1)'), undefined)

    assert.equal(
      buildShortcutCallbackUrl('shortcuts://done', { queued: 2, skipped: undefined }),
      'shortcuts://done?queued=2',
    )
    assert.equal(
      buildShortcutCallbackUrl('shortcuts://done?name=A', { queued: 1 }),
      'shortcuts://done?name=A&queued=1',
    )
    assert.equal(buildShortcutCallbackUrl('shortcuts://done', {}), 'shortcuts://done')

    // Non-ingest URLs rejected
    assert.equal(parseShortcutIngestUrl('keptra://connect?url=http://nas:8765'), null)
    assert.equal(parseShortcutIngestUrl('https://example.com/ingest'), null)
    assert.equal(parseShortcutIngestUrl(''), null)
    assert.equal(parseShortcutIngestUrl(null), null)
  })

  it('matches servers by hint and builds preferred shortcut API endpoint', () => {
    const servers = [
      {
        id: 'srv_1',
        name: 'Home NAS',
        baseUrl: 'http://192.168.1.10:8765',
        remoteUrl: 'https://keptra.example.com',
        apiToken: 'kt_1',
      },
      {
        id: 'srv_2',
        name: 'Office',
        baseUrl: 'http://10.0.0.5:8765',
      },
    ]

    assert.equal(findMatchingServer(servers, 'srv_2')?.id, 'srv_2')
    assert.equal(findMatchingServer(servers, 'home nas')?.id, 'srv_1')
    assert.equal(findMatchingServer(servers, '192.168.1.10:8765')?.id, 'srv_1')
    assert.equal(findMatchingServer(servers, 'keptra.example.com')?.id, 'srv_1')
    assert.equal(findMatchingServer(servers, 'missing'), null)
    assert.equal(findMatchingServer(servers, ''), null)

    assert.equal(
      buildShortcutApiEndpoint(servers[0], 'http://192.168.1.10:8765'),
      'https://keptra.example.com/api/download',
    )
    assert.equal(
      buildShortcutApiEndpoint(servers[1]),
      'http://10.0.0.5:8765/api/download',
    )
  })
})
