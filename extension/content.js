/* Inject a Liquid K "Save to Keptra" button into each X/Twitter post's action bar. */
(() => {
  'use strict'

  const i18n = globalThis.XBoardI18n
  let currentLocale = i18n ? i18n.DEFAULT_LOCALE : 'en'

  // Optically cropped Liquid K emblem (viewBox="10 8 82 84") sized to match X's 16px action icons.
  const ICON_LIQUID_K =
    '<svg class="xb-ico-k" viewBox="10 8 82 84" fill="currentColor" aria-hidden="true">' +
    '<path d="M28 15A11 11 0 0 1 39 26C39 35.5 34.2 41.5 34.2 50C34.2 58.5 39 64.5 39 74A11 11 0 1 1 17 74C17 64.5 21.8 58.5 21.8 50C21.8 41.5 17 35.5 17 26A11 11 0 0 1 28 15Z"/>' +
    '<circle cx="74" cy="26" r="11"/>' +
    '<circle cx="52" cy="50" r="10.5"/>' +
    '<circle cx="74" cy="74" r="11"/>' +
    '<path d="M52.82 39.53Q60.05 35.3 63.15 27.82L73.14 36.97Q65.95 40.7 62.35 48.27Z"/>' +
    '<path d="M52.82 60.47Q60.05 64.7 63.15 72.18L73.14 63.03Q65.95 59.3 62.35 51.73Z"/>' +
    '</svg>'

  const ICON_SPINNER =
    '<svg class="xb-ico-spin" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<circle cx="10" cy="10" r="7.25" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.9"/>' +
    '<path class="xb-spin-arc" d="M10 2.75a7.25 7.25 0 0 1 7.25 7.25" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' +
    '</svg>'

  const ICON_SAVED =
    '<svg class="xb-ico-saved" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<circle cx="10" cy="10" r="8" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M6.2 10.3l2.5 2.5 5.3-5.6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>'

  const ICON_ERROR =
    '<svg class="xb-ico-error" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.75"/>' +
    '<path d="M10 6.5v4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '<circle cx="10" cy="13.6" r="1" fill="currentColor"/>' +
    '</svg>'

  const ICON_ARROW_UP_RIGHT =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4.5 11.5 11.5 4.5"/><path d="M5.5 4.5h6v6"/>' +
    '</svg>'

  const ERROR_RESET_MS = 6000
  const TOAST_OK_MS = 2800
  const TOAST_ERR_MS = 5500
  const TOAST_RESUME_MS = 1200

  // Session-persistent set of tweet IDs already queued so virtual-list recycling preserves saved state.
  const savedTweetIds = new Set()

  let toastEl = null
  let toastHideTimer = null
  let toastPaused = false
  let toastActionHandler = null
  let toastState = null // { detail, kind, actionType, actionLabelKey }

  function t(key, params) {
    return i18n ? i18n.t(key, currentLocale, params) : key
  }

  function parseJson(raw) {
    if (!raw) return null
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  /** Detect X's active theme (Default light / Dim blue-gray / Lights Out black). */
  function syncHostTheme() {
    if (!document.body || !document.documentElement) return
    const bg = getComputedStyle(document.body).backgroundColor || ''
    const match = bg.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i)
    let theme = 'light'
    if (match) {
      const r = Number(match[1]) / 255
      const g = Number(match[2]) / 255
      const b = Number(match[3]) / 255
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      if (lum <= 0.03) theme = 'dark'
      else if (lum <= 0.7) theme = 'dim'
      else theme = 'light'
    }
    if (document.documentElement.dataset.keptraTheme !== theme) {
      document.documentElement.dataset.keptraTheme = theme
    }
  }

  const IS_THREADS = /(?:^|\.)threads\.(?:net|com)$/i.test(location.hostname)

  /** Extract canonical X or Threads post info from a post container element. */
  function extractTweetInfo(article) {
    if (IS_THREADS) {
      const anchors = article.querySelectorAll('a[href*="/post/"]')
      let fallback = null
      for (const anchor of anchors) {
        if (anchor.closest('[data-pressable-container="true"]') !== article) continue
        const href = anchor.getAttribute('href') || ''
        const match = href.match(/^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)/)
        if (!match) continue
        const info = {
          url: `https://www.threads.com/@${match[1]}/post/${match[2]}`,
          id: `threads_${match[2]}`,
        }
        if (anchor.querySelector('time')) return info
        if (!fallback) fallback = info
      }
      return fallback
    }

    const anchors = article.querySelectorAll('a[href*="/status/"]')
    let fallback = null
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') || ''
      const match = href.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)/)
      if (!match) continue
      const info = {
        url: `https://x.com/${match[1]}/status/${match[2]}`,
        id: match[2],
      }
      if (anchor.querySelector('time')) return info
      if (!fallback) fallback = info
    }
    return fallback
  }

  /** Locate the post action bar for X or Threads. */
  function actionBar(article) {
    if (IS_THREADS) {
      // Threads renders like/reply/repost/share as sibling button wrappers containing SVGs.
      const candidates = Array.from(article.querySelectorAll('div'))
      for (let i = candidates.length - 1; i >= 0; i--) {
        const el = candidates[i]
        if (el.closest('[data-pressable-container="true"]') !== article) continue
        const directButtons = Array.from(el.children).filter(
          (child) =>
            !child.classList.contains('xb-save') &&
            (child.getAttribute('role') === 'button' || child.querySelector('[role="button"]')) &&
            child.querySelector('svg')
        )
        if (directButtons.length >= 3 && directButtons.length <= 6) {
          return el
        }
      }
      return null
    }
    const groups = article.querySelectorAll('div[role="group"]')
    return groups.length ? groups[groups.length - 1] : null
  }

  function ensureToast() {
    if (toastEl && toastEl.isConnected) return toastEl
    toastEl = document.createElement('div')
    toastEl.className = 'xb-toast'
    toastEl.setAttribute('role', 'status')
    toastEl.setAttribute('aria-live', 'polite')
    toastEl.innerHTML =
      `<span class="xb-toast-mark" aria-hidden="true">${ICON_LIQUID_K}</span>` +
      '<span class="xb-toast-dot" aria-hidden="true"></span>' +
      '<span class="xb-toast-msg"></span>' +
      '<span class="xb-toast-sep" hidden></span>' +
      '<button type="button" class="xb-toast-act" hidden></button>'

    const actionBtn = toastEl.querySelector('.xb-toast-act')
    actionBtn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const fn = toastActionHandler
      hideToast()
      if (typeof fn === 'function') fn()
    })

    toastEl.addEventListener('mouseenter', () => {
      toastPaused = true
      clearTimeout(toastHideTimer)
    })
    toastEl.addEventListener('mouseleave', () => {
      toastPaused = false
      scheduleToastHide(TOAST_RESUME_MS)
    })
    toastEl.addEventListener('focusin', () => {
      toastPaused = true
      clearTimeout(toastHideTimer)
    })
    toastEl.addEventListener('focusout', () => {
      toastPaused = false
      scheduleToastHide(TOAST_RESUME_MS)
    })

    document.body.appendChild(toastEl)
    return toastEl
  }

  function scheduleToastHide(delayMs) {
    clearTimeout(toastHideTimer)
    if (toastPaused) return
    toastHideTimer = setTimeout(() => {
      hideToast()
    }, delayMs)
  }

  function hideToast() {
    clearTimeout(toastHideTimer)
    if (toastEl) {
      toastEl.dataset.show = 'false'
    }
    toastActionHandler = null
  }

  function renderToastText() {
    if (!toastEl || !toastState) return
    const msgEl = toastEl.querySelector('.xb-toast-msg')
    const sepEl = toastEl.querySelector('.xb-toast-sep')
    const actEl = toastEl.querySelector('.xb-toast-act')

    const { detail, actionLabelKey, actionIcon } = toastState
    if (detail && detail.key) {
      msgEl.textContent = t(detail.key, detail.params)
    } else {
      msgEl.textContent = (detail && detail.raw) || ''
    }

    if (actionLabelKey) {
      sepEl.hidden = false
      actEl.hidden = false
      actEl.innerHTML =
        `<span>${t(actionLabelKey)}</span>` + (actionIcon ? `<span class="xb-toast-act-ico">${actionIcon}</span>` : '')
    } else {
      sepEl.hidden = true
      actEl.hidden = true
      actEl.textContent = ''
    }
  }

  function showToast(detail, kind, options = {}) {
    const el = ensureToast()
    const actionType = options.action || null
    let actionLabelKey = null
    let actionIcon = ''
    toastActionHandler = null

    if (actionType === 'open-dashboard') {
      actionLabelKey = 'content.toast.open'
      actionIcon = ICON_ARROW_UP_RIGHT
      toastActionHandler = () => {
        chrome.runtime.sendMessage({ type: 'open-dashboard' }).catch(() => {})
      }
    } else if (actionType === 'configure') {
      actionLabelKey = 'content.toast.configure'
      toastActionHandler = () => {
        chrome.runtime.sendMessage({ type: 'open-settings' }).catch(() => {})
      }
    } else if (actionType === 'update') {
      actionLabelKey = 'content.toast.update'
      toastActionHandler = () => {
        chrome.runtime.sendMessage({ type: 'open-settings' }).catch(() => {})
      }
    } else if (actionType === 'retry' && typeof options.onRetry === 'function') {
      actionLabelKey = 'content.toast.retry'
      toastActionHandler = options.onRetry
    }

    toastState = { detail, kind, actionType, actionLabelKey, actionIcon }
    el.dataset.kind = kind || ''
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status')
    renderToastText()
    el.dataset.show = 'true'

    const duration = kind === 'error' || actionLabelKey ? TOAST_ERR_MS : TOAST_OK_MS
    scheduleToastHide(kind === 'ok' ? TOAST_OK_MS : duration)
  }

  function iconForState(state) {
    if (state === 'loading') return ICON_SPINNER
    if (state === 'saved') return ICON_SAVED
    if (state === 'error') return ICON_ERROR
    return ICON_LIQUID_K
  }

  function setButtonState(button, state, { errorDetail = null, pop = false } = {}) {
    const prev = button.dataset.state
    button.dataset.state = state

    if (state === 'error') {
      if (errorDetail && errorDetail.key) {
        button.dataset.errorKey = errorDetail.key
        button.dataset.errorParams = errorDetail.params ? JSON.stringify(errorDetail.params) : ''
        delete button.dataset.errorRaw
      } else {
        delete button.dataset.errorKey
        delete button.dataset.errorParams
        button.dataset.errorRaw = (errorDetail && errorDetail.raw) || ''
      }
    } else {
      delete button.dataset.errorKey
      delete button.dataset.errorParams
      delete button.dataset.errorRaw
    }

    if (prev !== state || !button.firstElementChild) {
      button.innerHTML = iconForState(state)
    }

    if (state === 'saved' && pop) {
      button.dataset.pop = '1'
      clearTimeout(button._xbPopTimer)
      button._xbPopTimer = setTimeout(() => {
        delete button.dataset.pop
      }, 320)
    } else {
      delete button.dataset.pop
    }

    applyButtonLabel(button)
  }

  function applyButtonLabel(button) {
    const state = button.dataset.state || 'idle'
    let label = t('content.saveButton')
    if (state === 'loading') {
      label = t('content.saving')
    } else if (state === 'saved') {
      label = t('content.savedHover')
    } else if (state === 'error') {
      if (button.dataset.errorKey) {
        label = t(button.dataset.errorKey, parseJson(button.dataset.errorParams))
      } else {
        label = button.dataset.errorRaw || t('content.submitFailed')
      }
    }
    button.setAttribute('aria-label', label)
    button.setAttribute('title', label)
  }

  function scheduleErrorReset(button) {
    clearTimeout(button._xbErrTimer)
    button._xbErrTimer = setTimeout(() => {
      if (button.dataset.state !== 'error') return
      if (button._xbHovered) {
        scheduleErrorReset(button)
        return
      }
      const tweetId = button.dataset.tweetId
      setButtonState(button, tweetId && savedTweetIds.has(tweetId) ? 'saved' : 'idle')
    }, ERROR_RESET_MS)
  }

  function refreshLocalizedUi() {
    document.querySelectorAll('.xb-save-btn').forEach((button) => {
      applyButtonLabel(button)
    })
    if (toastEl && toastEl.dataset.show === 'true') {
      renderToastText()
    }
  }

  function markStatusSavedOnPage(statusId) {
    if (!statusId) return
    savedTweetIds.add(statusId)
    document.querySelectorAll(`.xb-save-btn[data-tweet-id="${statusId}"]`).forEach((btn) => {
      if (btn.dataset.state !== 'loading') {
        setButtonState(btn, 'saved', { pop: true })
      }
    })
  }

  async function submit(article, button) {
    if (button.dataset.state === 'loading') return
    const info = extractTweetInfo(article)
    if (!info) {
      showToast({ key: 'content.urlNotFound' }, 'error')
      return
    }
    button.dataset.tweetId = info.id
    clearTimeout(button._xbErrTimer)
    setButtonState(button, 'loading')
    button.setAttribute('aria-busy', 'true')

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'submit-urls',
        urls: [info.url],
      })
      if (!response || !response.ok) {
        const err = new Error((response && response.error) || t('content.submitFailed'))
        if (response && response.errorKey) {
          err.i18nKey = response.errorKey
          err.i18nParams = response.errorParams || null
        } else if (!response || !response.error) {
          err.i18nKey = 'content.submitFailed'
        }
        err.errorCode = (response && response.errorCode) || 'error'
        throw err
      }
      const queued = (response.result && response.result.queued) || 0
      const rejected = (response.result && response.result.rejected) || []
      if (!queued) {
        const key = rejected.length ? 'content.unparseableUrl' : 'content.notQueued'
        const err = new Error(t(key))
        err.i18nKey = key
        err.errorCode = 'rejected'
        throw err
      }

      savedTweetIds.add(info.id)
      setButtonState(button, 'saved', { pop: true })
      showToast({ key: 'content.saved' }, 'ok', { action: 'open-dashboard' })
    } catch (error) {
      const detail =
        error && error.i18nKey
          ? { key: error.i18nKey, params: error.i18nParams || null }
          : error && error.message
            ? { raw: error.message }
            : { key: 'content.submitFailed' }

      const code = (error && error.errorCode) || 'error'
      let action = null
      if (code === 'unconfigured') action = 'configure'
      else if (code === 'unauthorized') action = 'update'
      else if (code === 'network' || code === 'timeout' || code === 'server' || code === 'error') {
        action = 'retry'
      }

      setButtonState(button, 'error', { errorDetail: detail })
      scheduleErrorReset(button)
      showToast(detail, 'error', {
        action,
        onRetry: action === 'retry' ? () => void submit(article, button) : null,
      })
    } finally {
      button.removeAttribute('aria-busy')
    }
  }

  function enhance(article) {
    const existingBtn = article.querySelector('.xb-save-btn')
    if (article.dataset.xbEnhanced === '1' && existingBtn) {
      const info = extractTweetInfo(article)
      if (info) {
        existingBtn.dataset.tweetId = info.id
        if (savedTweetIds.has(info.id) && existingBtn.dataset.state === 'idle') {
          setButtonState(existingBtn, 'saved')
        }
      }
      return
    }

    const bar = actionBar(article)
    if (!bar) return

    const existing = bar.querySelector(':scope > .xb-save')
    if (existing) {
      article.dataset.xbEnhanced = '1'
      return
    }

    const info = extractTweetInfo(article)
    const initialState = info && savedTweetIds.has(info.id) ? 'saved' : 'idle'

    const wrap = document.createElement('div')
    wrap.className = 'xb-save'

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'xb-save-btn'
    if (info) button.dataset.tweetId = info.id
    setButtonState(button, initialState)

    button.addEventListener('pointerenter', () => {
      button._xbHovered = true
    })
    button.addEventListener('pointerleave', () => {
      button._xbHovered = false
    })
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      void submit(article, button)
    })
    // Stop propagation so X's own action-bar handlers do not trigger post navigation.
    button.addEventListener('pointerdown', (event) => event.stopPropagation())

    wrap.appendChild(button)
    bar.appendChild(wrap)
    article.dataset.xbEnhanced = '1'
  }

  function scan(root) {
    const scope = root && root.querySelectorAll ? root : document
    if (IS_THREADS) {
      scope
        .querySelectorAll('[data-pressable-container="true"]')
        .forEach((container) => {
          if (container.querySelector('a[href*="/post/"]')) {
            enhance(container)
          }
        })
      return
    }
    scope
      .querySelectorAll('article[data-testid="tweet"]')
      .forEach((article) => enhance(article))
  }

  if (i18n) {
    i18n.getLocale().then((locale) => {
      currentLocale = locale
      refreshLocalizedUi()
    })
    i18n.onLocaleChange((locale) => {
      currentLocale = locale
      refreshLocalizedUi()
    })
  }

  // Receive in-page toast notifications pushed from background context-menu actions.
  if (chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || message.type !== 'keptra-toast') return
      if (message.statusId) {
        markStatusSavedOnPage(message.statusId)
      }
      const detail = message.key
        ? { key: message.key, params: message.params || null }
        : { raw: message.raw || '' }
      showToast(detail, message.kind || '', { action: message.action || null })
    })
  }

  let pending = null
  const observer = new MutationObserver((records) => {
    if (pending) return
    pending = requestAnimationFrame(() => {
      pending = null
      const touched = records.some((record) => {
        const node = record.target
        return node && node.isConnected !== false
      })
      if (touched) scan(document)
    })
  })

  observer.observe(document.documentElement, { childList: true, subtree: true })

  function observeBodyTheme() {
    syncHostTheme()
    if (!document.body) return
    const themeObserver = new MutationObserver(() => syncHostTheme())
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    })
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        observeBodyTheme()
        scan(document)
      },
      { once: true }
    )
  } else {
    observeBodyTheme()
    scan(document)
  }

  // Re-scan on SPA route changes.
  let lastHref = location.href
  setInterval(() => {
    syncHostTheme()
    if (location.href !== lastHref) {
      lastHref = location.href
      scan(document)
    }
  }, 1200)
})()
