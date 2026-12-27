if (typeof importScripts === 'function') {
  importScripts('i18n.js')
}

const i18n = globalThis.XBoardI18n
const CONTEXT_MENU_ID = 'xboard-save'
const STATUS_URL = /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i
const THREADS_USER_URL =
  /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)/i
const THREADS_SHORT_URL =
  /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/(t|share)\/([A-Za-z0-9_-]+)/i
const XHS_NOTE_URL =
  /^https?:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/([0-9a-f]{24})(?:[/?#].*)?$/i
const XHS_SHORT_URL =
  /^https?:\/\/(?:www\.)?xhslink\.com\/((?:[A-Za-z0-9]+\/)?([A-Za-z0-9_-]+))/i
const SUBMIT_TIMEOUT_MS = 12000

function parseSupportedPostUrl(rawUrl) {
  const url = String(rawUrl || '')
  const xMatch = url.match(STATUS_URL)
  if (xMatch) {
    return {
      statusId: xMatch[2],
      canonicalUrl: `https://x.com/${xMatch[1]}/status/${xMatch[2]}`,
    }
  }
  const thUser = url.match(THREADS_USER_URL)
  if (thUser) {
    return {
      statusId: `threads_${thUser[2]}`,
      canonicalUrl: `https://www.threads.com/@${thUser[1]}/post/${thUser[2]}`,
    }
  }
  const thShort = url.match(THREADS_SHORT_URL)
  if (thShort) {
    const kind = thShort[1].toLowerCase()
    return {
      statusId: kind === 'share' ? `threads_share_${thShort[2]}` : `threads_${thShort[2]}`,
      canonicalUrl: `https://www.threads.com/${kind}/${thShort[2]}`,
    }
  }
  const xhsNote = url.match(XHS_NOTE_URL)
  if (xhsNote) {
    return {
      statusId: `xhs_${xhsNote[1].toLowerCase()}`,
      canonicalUrl: url.replace(/^http:\/\//i, 'https://'),
    }
  }
  const xhsShort = url.match(XHS_SHORT_URL)
  if (xhsShort) {
    return {
      statusId: `xhs_share_${xhsShort[2]}`,
      canonicalUrl: `https://xhslink.com/${xhsShort[1]}`,
    }
  }
  return null
}

let badgeTimer = null

function normalizeServer(value) {
  return String(value || '').trim().replace(/\/+$/, '')
}

function createLocalizedError(key, locale, params, errorCode = 'error') {
  const error = new Error(i18n.t(key, locale, params))
  error.i18nKey = key
  error.i18nParams = params || null
  error.errorCode = errorCode
  return error
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function submitUrls(urls) {
  const [locale, config] = await Promise.all([
    i18n.getLocale(),
    chrome.storage.sync.get(['serverUrl', 'apiToken']),
  ])
  const server = normalizeServer(config.serverUrl)
  const token = String(config.apiToken || '').trim()
  if (!server || !token) {
    throw createLocalizedError('background.notConfigured', locale, null, 'unconfigured')
  }

  let response
  try {
    response = await fetchWithTimeout(
      `${server}/api/download`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ urls }),
      },
      SUBMIT_TIMEOUT_MS
    )
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw createLocalizedError('content.timeout', locale, null, 'timeout')
    }
    throw createLocalizedError('content.unreachable', locale, null, 'network')
  }

  if (response.status === 401) {
    throw createLocalizedError('content.invalidToken', locale, null, 'unauthorized')
  }

  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (body.detail) {
      const err = new Error(body.detail)
      err.errorCode = 'server'
      throw err
    }
    throw createLocalizedError(
      'background.submitFailedWithStatus',
      locale,
      { status: response.status },
      'server'
    )
  }
  return { result: body, serverUrl: server }
}

async function setBadge(text, color, clearAfterMs = 0) {
  clearTimeout(badgeTimer)
  try {
    if (typeof chrome.action.setBadgeTextColor === 'function') {
      await chrome.action.setBadgeTextColor({ color: '#FFFFFF' })
    }
    await chrome.action.setBadgeBackgroundColor({ color })
    await chrome.action.setBadgeText({ text })
  } catch {
    // ignore
  }
  if (clearAfterMs > 0) {
    badgeTimer = setTimeout(() => {
      chrome.action.setBadgeText({ text: '' }).catch(() => {})
    }, clearAfterMs)
  }
}

function sendTabToast(tabId, payload) {
  if (typeof tabId !== 'number') return
  chrome.tabs.sendMessage(tabId, { type: 'keptra-toast', ...payload }).catch(() => {})
}

async function openExtensionSettings() {
  if (typeof chrome.action.openPopup === 'function') {
    try {
      await chrome.action.openPopup()
      return
    } catch {
      // Fallback to options_ui below when openPopup is unavailable without direct toolbar gesture.
    }
  }
  if (typeof chrome.runtime.openOptionsPage === 'function') {
    await chrome.runtime.openOptionsPage()
  }
}

async function openDashboardTab(explicitUrl) {
  let target = normalizeServer(explicitUrl)
  if (!target) {
    const config = await chrome.storage.sync.get(['serverUrl'])
    target = normalizeServer(config.serverUrl)
  }
  if (!target || !/^https?:\/\//i.test(target)) return
  await chrome.tabs.create({ url: target })
}

function createContextMenu(locale) {
  const title = i18n.t('background.contextMenuTitle', locale)
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: CONTEXT_MENU_ID,
        title,
        contexts: ['page', 'link'],
        documentUrlPatterns: [
          'https://x.com/*',
          'https://twitter.com/*',
          'https://www.threads.net/*',
          'https://threads.net/*',
          'https://www.threads.com/*',
          'https://threads.com/*',
          'https://www.xiaohongshu.com/*',
          'https://xiaohongshu.com/*',
        ],
      },
      () => {
        void chrome.runtime.lastError
      }
    )
  })
}

function syncUiLocale(locale) {
  const title = i18n.t('background.contextMenuTitle', locale)
  const actionTitle = i18n.t('background.actionTitle', locale)
  chrome.action.setTitle({ title: actionTitle }).catch(() => {})
  chrome.contextMenus.update(CONTEXT_MENU_ID, { title }, () => {
    if (chrome.runtime.lastError) {
      createContextMenu(locale)
    }
  })
}

chrome.runtime.onInstalled.addListener(async () => {
  const locale = await i18n.getLocale()
  createContextMenu(locale)
  chrome.action
    .setTitle({ title: i18n.t('background.actionTitle', locale) })
    .catch(() => {})
})

chrome.runtime.onStartup.addListener(async () => {
  const locale = await i18n.getLocale()
  syncUiLocale(locale)
})

i18n.onLocaleChange((locale) => {
  syncUiLocale(locale)
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return
  const rawUrl = info.linkUrl || tab?.url || ''
  const parsed = parseSupportedPostUrl(rawUrl)
  if (!parsed) {
    await setBadge('!', '#D70015', 3000)
    sendTabToast(tab?.id, {
      kind: 'error',
      key: 'background.invalidContextLink',
    })
    return
  }

  const { statusId, canonicalUrl } = parsed
  await setBadge('…', '#111113', 0)

  try {
    const { result } = await submitUrls([canonicalUrl])
    const queued = (result && result.queued) || 0
    if (!queued) {
      const rejected = (result && result.rejected) || []
      const key = rejected.length ? 'content.unparseableUrl' : 'content.notQueued'
      await setBadge('!', '#D70015', 3000)
      sendTabToast(tab?.id, { kind: 'error', key })
      return
    }
    await setBadge('✓', '#16A34A', 2000)
    sendTabToast(tab?.id, {
      kind: 'ok',
      key: 'content.saved',
      action: 'open-dashboard',
      statusId,
    })
  } catch (error) {
    await setBadge('!', '#D70015', 3000)
    const action =
      error && error.errorCode === 'unconfigured'
        ? 'configure'
        : error && error.errorCode === 'unauthorized'
          ? 'update'
          : null
    sendTabToast(tab?.id, {
      kind: 'error',
      key: (error && error.i18nKey) || null,
      params: (error && error.i18nParams) || null,
      raw: error && !error.i18nKey ? error.message : null,
      action,
    })
  }
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false

  if (message.type === 'submit-urls') {
    submitUrls(message.urls)
      .then(({ result, serverUrl }) => sendResponse({ ok: true, result, serverUrl }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error.message,
          errorKey: error.i18nKey || null,
          errorParams: error.i18nParams || null,
          errorCode: error.errorCode || 'error',
        })
      )
    return true
  }

  if (message.type === 'open-settings') {
    openExtensionSettings()
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }

  if (message.type === 'open-dashboard') {
    openDashboardTab(message.url)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }

  return false
})
