const i18n = globalThis.XBoardI18n

const form = document.querySelector('#config-form')
const serverInput = document.querySelector('#server-url')
const tokenInput = document.querySelector('#api-token')
const openDashboardBtn = document.querySelector('#open-dashboard')
const toggleTokenBtn = document.querySelector('#toggle-token')
const eyeIcon = toggleTokenBtn.querySelector('.icon-eye')
const eyeOffIcon = toggleTokenBtn.querySelector('.icon-eye-off')

const statusBanner = document.querySelector('#status-banner')
const statusIcon = document.querySelector('#status-icon')
const statusText = document.querySelector('#status-text')

const saveButton = document.querySelector('#save-config')
const saveCheck = document.querySelector('#save-check')
const saveLabel = document.querySelector('#save-label')
const testButton = document.querySelector('#test')
const testSpinner = testButton.querySelector('.btn-spinner')
const testLabel = document.querySelector('#test-label')

const connPill = document.querySelector('#conn-pill')
const connPillLabel = document.querySelector('#conn-pill-label')
const langSeg = document.querySelector('#lang-seg')
const langButtons = Array.from(langSeg.querySelectorAll('.lang-btn'))
const guideEl = document.querySelector('#guide')

const quickSaveSection = document.querySelector('#quick-save')
const quickSaveHandle = document.querySelector('#quick-save-handle')
const quickSaveBtn = document.querySelector('#quick-save-btn')
const quickSaveIcon = document.querySelector('#quick-save-icon')
const quickSaveLabel = document.querySelector('#quick-save-label')

const STATUS_URL_RE = /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i
const THREADS_USER_URL_RE =
  /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)/i
const THREADS_SHORT_URL_RE =
  /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/(t|share)\/([A-Za-z0-9_-]+)/i
const XHS_NOTE_URL_RE =
  /^https?:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/([0-9a-f]{24})(?:[/?#].*)?$/i
const XHS_SHORT_URL_RE =
  /^https?:\/\/(?:www\.)?xhslink\.com\/((?:[A-Za-z0-9]+\/)?([A-Za-z0-9_-]+))/i
const LOCAL_HOST_RE =
  /^(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\]|[^./:]+\.local|[^/]+:\d+)(?:[:/]|$)/i

const ICONS = {
  liquidK:
    '<svg viewBox="10 8 82 84" fill="currentColor"><path d="M28 15A11 11 0 0 1 39 26C39 35.5 34.2 41.5 34.2 50C34.2 58.5 39 64.5 39 74A11 11 0 1 1 17 74C17 64.5 21.8 58.5 21.8 50C21.8 41.5 17 35.5 17 26A11 11 0 0 1 28 15Z"/><circle cx="74" cy="26" r="11"/><circle cx="52" cy="50" r="10.5"/><circle cx="74" cy="74" r="11"/><path d="M52.82 39.53Q60.05 35.3 63.15 27.82L73.14 36.97Q65.95 40.7 62.35 48.27Z"/><path d="M52.82 60.47Q60.05 64.7 63.15 72.18L73.14 63.03Q65.95 59.3 62.35 51.73Z"/></svg>',
  spinner:
    '<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.25" stroke="currentColor" stroke-opacity="0.24" stroke-width="2"/><path class="kp-spin-svg" d="M10 2.75a7.25 7.25 0 0 1 7.25 7.25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  success:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5 8 14l7.5-8"/></svg>',
  warning:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.2 17.5 16H2.5L10 3.2Z"/><path d="M10 8.2v3.3"/><circle cx="10" cy="13.8" r="0.7" fill="currentColor" stroke="none"/></svg>',
  error:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 6.5v4.2"/><circle cx="10" cy="13.6" r="0.9" fill="currentColor" stroke="none"/></svg>',
  info:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3"/><circle cx="10" cy="6.6" r="0.9" fill="currentColor" stroke="none"/></svg>',
}

let currentLocale = i18n.DEFAULT_LOCALE
let savedConfig = { serverUrl: '', apiToken: '' }
let connectionState = 'unconfigured' // unconfigured | saved | checking | connected | error | dirty
let lastStatus = null
let busy = false
let tokenVisible = false
let activePost = null // { url, handle, id }
let quickSaveState = 'idle' // idle | saving | saved | error
let probeSeq = 0

if (new URLSearchParams(location.search).get('view') === 'options') {
  document.documentElement.dataset.view = 'options'
}

function t(key, params) {
  return i18n.t(key, currentLocale, params)
}

function normalizeServerInput(raw, { addProtocol = false } = {}) {
  let value = String(raw || '').trim()
  if (!value) return ''
  if (addProtocol && !/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(value)) {
    const scheme = LOCAL_HOST_RE.test(value) ? 'http://' : 'https://'
    value = scheme + value
  }
  return value.replace(/\/+$/, '')
}

function parseValidHttpUrl(raw) {
  const normalized = normalizeServerInput(raw, { addProtocol: true })
  if (!normalized) return null
  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (!parsed.hostname) return null
    return normalized
  } catch {
    return null
  }
}

function isConfigured() {
  return Boolean(savedConfig.serverUrl && savedConfig.apiToken)
}

function isDirty() {
  const curUrl = normalizeServerInput(serverInput.value)
  const curToken = tokenInput.value.trim()
  return curUrl !== savedConfig.serverUrl || curToken !== savedConfig.apiToken
}

function setFieldErrors({ url = false, token = false } = {}) {
  if (url) serverInput.setAttribute('aria-invalid', 'true')
  else serverInput.removeAttribute('aria-invalid')
  if (token) tokenInput.setAttribute('aria-invalid', 'true')
  else tokenInput.removeAttribute('aria-invalid')
}

function renderStatus() {
  if (!lastStatus) {
    statusBanner.hidden = true
    statusBanner.removeAttribute('data-kind')
    statusText.textContent = ''
    statusIcon.innerHTML = ''
    return
  }
  const kind = lastStatus.kind || 'info'
  const text = lastStatus.key ? t(lastStatus.key, lastStatus.params) : lastStatus.raw || ''
  statusBanner.hidden = false
  statusBanner.dataset.kind = kind
  statusBanner.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  statusIcon.innerHTML = ICONS[kind] || ICONS.info
  statusText.textContent = text
}

function setStatusKey(key, kind = 'info', params = null) {
  lastStatus = { key, kind, params }
  renderStatus()
}

function setStatusRaw(raw, kind = 'error') {
  lastStatus = { raw, kind }
  renderStatus()
}

function clearStatus() {
  lastStatus = null
  renderStatus()
}

function setConnectionState(next) {
  connectionState = next
  connPill.dataset.state = next
  connPillLabel.textContent = t(`popup.pill.${next}`)
}

function updateDashboardButton() {
  const valid = parseValidHttpUrl(serverInput.value)
  openDashboardBtn.disabled = !valid
}

function updateTokenToggleUi() {
  tokenInput.type = tokenVisible ? 'text' : 'password'
  toggleTokenBtn.setAttribute('aria-pressed', tokenVisible ? 'true' : 'false')
  const key = tokenVisible ? 'popup.hideToken' : 'popup.showToken'
  const label = t(key)
  toggleTokenBtn.setAttribute('title', label)
  toggleTokenBtn.setAttribute('aria-label', label)
  eyeIcon.hidden = tokenVisible
  eyeOffIcon.hidden = !tokenVisible
}

function updateButtons() {
  const dirty = isDirty()
  const configured = isConfigured()
  const hasInputs = Boolean(serverInput.value.trim() && tokenInput.value.trim())

  testButton.disabled = busy
  testButton.setAttribute('aria-busy', busy ? 'true' : 'false')
  testSpinner.hidden = !busy
  testLabel.textContent = t(busy ? 'popup.testing' : 'popup.testConnection')

  serverInput.readOnly = busy
  tokenInput.readOnly = busy

  if (configured && !dirty && !busy) {
    saveButton.disabled = true
    saveCheck.hidden = false
    saveLabel.textContent = t('popup.savedClean')
  } else {
    saveButton.disabled = busy || (!configured && !hasInputs)
    saveCheck.hidden = true
    saveLabel.textContent = t('popup.save')
  }
}

function renderQuickSave() {
  if (!activePost || !isConfigured()) {
    quickSaveSection.hidden = true
    return
  }
  quickSaveSection.hidden = false
  quickSaveHandle.textContent = activePost.display || `@${activePost.handle}/status/${activePost.id}`
  quickSaveBtn.dataset.state = quickSaveState
  quickSaveBtn.disabled = quickSaveState === 'saving'
  quickSaveBtn.setAttribute('aria-busy', quickSaveState === 'saving' ? 'true' : 'false')

  if (quickSaveState === 'saving') {
    quickSaveIcon.innerHTML = ICONS.spinner
    quickSaveLabel.textContent = t('popup.quickSave.saving')
  } else if (quickSaveState === 'saved') {
    quickSaveIcon.innerHTML = ICONS.success
    quickSaveLabel.textContent = t('popup.quickSave.saved')
  } else if (quickSaveState === 'error') {
    quickSaveIcon.innerHTML = ICONS.error
    quickSaveLabel.textContent = t('popup.quickSave.retry')
  } else {
    quickSaveIcon.innerHTML = ICONS.liquidK
    quickSaveLabel.textContent = t('popup.quickSave.action')
  }
}

function applyLocale(locale) {
  currentLocale = i18n.normalizeLocale(locale)
  i18n.applyDom(currentLocale, document)
  langButtons.forEach((btn) => {
    const active = btn.dataset.locale === currentLocale
    btn.setAttribute('aria-checked', active ? 'true' : 'false')
    btn.tabIndex = active ? 0 : -1
  })
  setConnectionState(connectionState)
  updateTokenToggleUi()
  updateButtons()
  renderQuickSave()
  renderStatus()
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

async function probeServer(serverUrl, apiToken, timeoutMs) {
  try {
    const response = await fetchWithTimeout(
      `${serverUrl}/api/jobs?limit=1`,
      { headers: { Authorization: `Bearer ${apiToken}` } },
      timeoutMs
    )
    if (response.status === 401) {
      return { ok: false, key: 'popup.status.invalidToken' }
    }
    if (!response.ok) {
      return { ok: false, key: 'popup.status.serverError', params: { status: response.status } }
    }
    return { ok: true }
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return { ok: false, key: 'popup.status.timeout' }
    }
    return { ok: false, key: 'popup.status.connectionFailed' }
  }
}

async function runSilentProbe({ showWarningOnFailure = false } = {}) {
  if (!isConfigured()) return
  const seq = ++probeSeq
  const { serverUrl, apiToken } = savedConfig
  setConnectionState('checking')
  const result = await probeServer(serverUrl, apiToken, 3500)
  if (seq !== probeSeq || isDirty()) return
  if (result.ok) {
    setConnectionState('connected')
  } else {
    setConnectionState('error')
    if (showWarningOnFailure) {
      setStatusKey('popup.status.savedUnreachable', 'warning')
    } else if (result.key === 'popup.status.invalidToken') {
      setStatusKey(result.key, 'error')
    } else {
      setStatusKey(result.key, 'error', result.params || null)
    }
  }
}

function validateAndNormalizeForm() {
  const rawUrl = serverInput.value.trim()
  const apiToken = tokenInput.value.trim()
  if (!rawUrl || !apiToken) {
    setFieldErrors({ url: !rawUrl, token: !apiToken })
    return { ok: false, missing: true }
  }
  const serverUrl = parseValidHttpUrl(rawUrl)
  if (!serverUrl) {
    setFieldErrors({ url: true, token: false })
    return { ok: false, invalidUrl: true }
  }
  setFieldErrors()
  serverInput.value = serverUrl
  tokenInput.value = apiToken
  updateDashboardButton()
  return { ok: true, serverUrl, apiToken }
}

async function persistConfig(serverUrl, apiToken) {
  const wasUnconfigured = !isConfigured()
  await chrome.storage.sync.set({ serverUrl, apiToken })
  savedConfig = { serverUrl, apiToken }
  if (wasUnconfigured) {
    guideEl.open = false
  }
  updateButtons()
  renderQuickSave()
}

async function handleSave(event) {
  if (event) event.preventDefault()
  if (busy) return
  const check = validateAndNormalizeForm()
  if (!check.ok) {
    setStatusKey(check.invalidUrl ? 'popup.status.invalidUrl' : 'popup.status.missingFields', 'error')
    return
  }
  await persistConfig(check.serverUrl, check.apiToken)
  setStatusKey('popup.status.saved', 'success')
  void runSilentProbe({ showWarningOnFailure: true })
}

async function handleTestConnection() {
  if (busy) return
  const check = validateAndNormalizeForm()
  if (!check.ok) {
    setStatusKey(check.invalidUrl ? 'popup.status.invalidUrl' : 'popup.status.enterBeforeTest', 'error')
    return
  }
  const hadChanges =
    check.serverUrl !== savedConfig.serverUrl || check.apiToken !== savedConfig.apiToken
  probeSeq++
  busy = true
  setConnectionState('checking')
  setStatusKey('popup.status.connecting', 'loading')
  updateButtons()

  try {
    const result = await probeServer(check.serverUrl, check.apiToken, 8000)
    if (!result.ok) {
      setConnectionState('error')
      setStatusKey(result.key, 'error', result.params || null)
      return
    }
    if (hadChanges) {
      await persistConfig(check.serverUrl, check.apiToken)
      setStatusKey('popup.status.connectedAndSaved', 'success')
    } else {
      setStatusKey('popup.status.connected', 'success')
    }
    setConnectionState('connected')
  } finally {
    busy = false
    updateButtons()
  }
}

async function detectActiveTweetTab() {
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function') return
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    const rawUrl = (tab && tab.url) || ''
    const xMatch = rawUrl.match(STATUS_URL_RE)
    const thUser = !xMatch ? rawUrl.match(THREADS_USER_URL_RE) : null
    const thShort = !xMatch && !thUser ? rawUrl.match(THREADS_SHORT_URL_RE) : null
    const xhsNote = !xMatch && !thUser && !thShort ? rawUrl.match(XHS_NOTE_URL_RE) : null
    const xhsShort = !xMatch && !thUser && !thShort && !xhsNote ? rawUrl.match(XHS_SHORT_URL_RE) : null
    if (xMatch) {
      activePost = {
        url: `https://x.com/${xMatch[1]}/status/${xMatch[2]}`,
        handle: xMatch[1],
        id: xMatch[2],
        display: `@${xMatch[1]}/status/${xMatch[2]}`,
      }
    } else if (thUser) {
      activePost = {
        url: `https://www.threads.com/@${thUser[1]}/post/${thUser[2]}`,
        handle: thUser[1],
        id: thUser[2],
        display: `@${thUser[1]}/post/${thUser[2]}`,
      }
    } else if (thShort) {
      const kind = thShort[1].toLowerCase()
      activePost = {
        url: `https://www.threads.com/${kind}/${thShort[2]}`,
        handle: 'threads',
        id: thShort[2],
        display: `threads.com/${kind}/${thShort[2]}`,
      }
    } else if (xhsNote) {
      const nid = xhsNote[1].toLowerCase()
      activePost = {
        url: rawUrl.replace(/^http:\/\//i, 'https://'),
        handle: 'xiaohongshu',
        id: nid,
        display: `xiaohongshu/${nid.slice(0, 8)}…`,
      }
    } else if (xhsShort) {
      activePost = {
        url: `https://xhslink.com/${xhsShort[1]}`,
        handle: 'xhslink',
        id: xhsShort[2],
        display: `xhslink.com/${xhsShort[2]}`,
      }
    } else {
      activePost = null
    }
    renderQuickSave()
  } catch {
    activePost = null
    renderQuickSave()
  }
}

async function handleQuickSave() {
  if (!activePost || quickSaveState === 'saving') return
  quickSaveState = 'saving'
  renderQuickSave()
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'submit-urls',
      urls: [activePost.url],
    })
    if (!response || !response.ok) {
      quickSaveState = 'error'
      if (response && response.errorKey) {
        setStatusKey(response.errorKey, 'error', response.errorParams || null)
      } else {
        setStatusRaw((response && response.error) || t('content.submitFailed'), 'error')
      }
      renderQuickSave()
      return
    }
    const queued = (response.result && response.result.queued) || 0
    if (!queued) {
      quickSaveState = 'error'
      setStatusKey('content.notQueued', 'error')
      renderQuickSave()
      return
    }
    quickSaveState = 'saved'
    setStatusKey('content.saved', 'success')
    renderQuickSave()
  } catch (error) {
    quickSaveState = 'error'
    setStatusRaw((error && error.message) || t('content.submitFailed'), 'error')
    renderQuickSave()
  }
}

function handleFieldEdit() {
  setFieldErrors()
  updateDashboardButton()
  if (isDirty()) {
    setConnectionState('dirty')
    clearStatus()
  } else if (isConfigured()) {
    setConnectionState('saved')
  } else {
    setConnectionState('unconfigured')
  }
  updateButtons()
}

form.addEventListener('submit', (event) => void handleSave(event))
testButton.addEventListener('click', () => void handleTestConnection())
quickSaveBtn.addEventListener('click', () => void handleQuickSave())

serverInput.addEventListener('input', handleFieldEdit)
tokenInput.addEventListener('input', handleFieldEdit)

serverInput.addEventListener('blur', () => {
  const trimmed = serverInput.value.trim()
  if (!trimmed) return
  const valid = parseValidHttpUrl(trimmed)
  if (valid && valid !== serverInput.value) {
    serverInput.value = valid
    updateDashboardButton()
  }
})

openDashboardBtn.addEventListener('click', () => {
  const valid = parseValidHttpUrl(serverInput.value)
  if (!valid) return
  if (chrome.tabs && typeof chrome.tabs.create === 'function') {
    chrome.tabs.create({ url: valid })
  } else {
    window.open(valid, '_blank', 'noreferrer')
  }
})

toggleTokenBtn.addEventListener('click', () => {
  tokenVisible = !tokenVisible
  updateTokenToggleUi()
  tokenInput.focus()
  try {
    const len = tokenInput.value.length
    tokenInput.setSelectionRange(len, len)
  } catch {
    // ignore
  }
})

langButtons.forEach((btn, idx) => {
  btn.addEventListener('click', async () => {
    const nextLocale = i18n.normalizeLocale(btn.dataset.locale)
    applyLocale(nextLocale)
    await i18n.setLocale(nextLocale)
  })
  btn.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const nextIdx = (idx + (event.key === 'ArrowRight' ? 1 : -1) + langButtons.length) % langButtons.length
    const target = langButtons[nextIdx]
    target.focus()
    target.click()
  })
})

i18n.onLocaleChange((locale) => {
  applyLocale(locale)
})

document.addEventListener('DOMContentLoaded', async () => {
  const [locale, config] = await Promise.all([
    i18n.getLocale(),
    chrome.storage.sync.get(['serverUrl', 'apiToken']),
  ])

  const storedUrl = normalizeServerInput(config.serverUrl || '')
  const storedToken = String(config.apiToken || '').trim()
  savedConfig = { serverUrl: storedUrl, apiToken: storedToken }

  serverInput.value = storedUrl
  tokenInput.value = storedToken

  const configured = isConfigured()
  guideEl.open = !configured
  connectionState = configured ? 'saved' : 'unconfigured'

  applyLocale(locale)
  updateDashboardButton()

  if (!configured) {
    serverInput.focus()
  } else {
    void detectActiveTweetTab()
    void runSilentProbe()
  }
})
