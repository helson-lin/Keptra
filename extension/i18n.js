/* Zero-dependency i18n helper shared by popup, content script, and MV3 service worker. */
;(function (root) {
  'use strict'

  const STORAGE_KEY = 'keptra_locale'
  const DEFAULT_LOCALE = 'en'
  const SUPPORTED_LOCALES = ['en', 'zh-CN']

  const MESSAGES = {
    en: {
      'popup.title': 'Keptra Saver',
      'popup.subtitle': 'One-click X, Threads & RedNote archiving',
      'popup.localeToggleTitle': 'Switch language',
      'popup.pill.unconfigured': 'Not set',
      'popup.pill.saved': 'Saved',
      'popup.pill.checking': 'Checking',
      'popup.pill.connected': 'Connected',
      'popup.pill.error': 'Error',
      'popup.pill.dirty': 'Unsaved',
      'popup.quickSave.eyebrow': 'Current post',
      'popup.quickSave.action': 'Save post',
      'popup.quickSave.saving': 'Saving…',
      'popup.quickSave.saved': 'Queued',
      'popup.quickSave.retry': 'Retry',
      'popup.serverUrlLabel': 'Keptra URL',
      'popup.serverUrlPlaceholder': 'http://127.0.0.1:8765',
      'popup.openDashboard': 'Open Keptra dashboard',
      'popup.apiTokenLabel': 'API Token',
      'popup.apiTokenPlaceholder': 'xb_...',
      'popup.showToken': 'Show API Token',
      'popup.hideToken': 'Hide API Token',
      'popup.testConnection': 'Test Connection',
      'popup.testing': 'Testing…',
      'popup.save': 'Save',
      'popup.savedClean': 'Saved',
      'popup.guide.summary': 'How it works',
      'popup.guide.step1': 'Copy your API Token from Keptra Settings → Browser Extension.',
      'popup.guide.step2':
        'Click the Liquid K icon at the end of any X or Threads post’s action bar to queue it. After first install, refresh open tabs once.',
      'popup.status.missingFields': 'Enter both Keptra URL and API Token',
      'popup.status.invalidUrl': 'Enter a valid http:// or https:// URL',
      'popup.status.saved': 'Settings saved and active immediately',
      'popup.status.savedUnreachable':
        'Settings saved, but the server could not be reached right now',
      'popup.status.enterBeforeTest': 'Enter URL and Token before testing',
      'popup.status.connecting': 'Testing connection…',
      'popup.status.connected': 'Connection successful',
      'popup.status.connectedAndSaved': 'Connected — settings saved and active immediately',
      'popup.status.invalidToken': 'API Token is invalid or has been rotated',
      'popup.status.serverError': 'Server returned HTTP {status}',
      'popup.status.timeout': 'Connection timed out. Check the URL or network',
      'popup.status.connectionFailed': 'Could not reach Keptra server',
      'content.saveButton': 'Save to Keptra',
      'content.saving': 'Saving to Keptra…',
      'content.saved': 'Added to download queue',
      'content.savedHover': 'Queued in Keptra · Click to queue again',
      'content.urlNotFound': 'No valid post link found',
      'content.submitFailed': 'Submission failed',
      'content.unparseableUrl': 'This link could not be parsed',
      'content.notQueued': 'No download job was queued',
      'content.invalidToken': 'API Token is invalid or expired',
      'content.timeout': 'Request timed out',
      'content.unreachable': 'Could not reach Keptra server',
      'content.toast.open': 'Open',
      'content.toast.configure': 'Configure',
      'content.toast.update': 'Update',
      'content.toast.retry': 'Retry',
      'background.contextMenuTitle': 'Save to Keptra',
      'background.actionTitle': 'Keptra Saver',
      'background.notConfigured': 'Set up Keptra URL & API Token first',
      'background.invalidContextLink':
        'Right-click a post link or use the Keptra icon below a post',
      'background.submitFailedWithStatus': 'Submission failed (HTTP {status})',
    },
    'zh-CN': {
      'popup.title': 'Keptra Saver',
      'popup.subtitle': 'X / Threads / 小红书 一键归档',
      'popup.localeToggleTitle': '切换语言',
      'popup.pill.unconfigured': '未配置',
      'popup.pill.saved': '已保存',
      'popup.pill.checking': '检测中',
      'popup.pill.connected': '已连接',
      'popup.pill.error': '异常',
      'popup.pill.dirty': '未保存',
      'popup.quickSave.eyebrow': '当前帖子',
      'popup.quickSave.action': '一键保存',
      'popup.quickSave.saving': '保存中…',
      'popup.quickSave.saved': '已入队',
      'popup.quickSave.retry': '重试',
      'popup.serverUrlLabel': 'Keptra 地址',
      'popup.serverUrlPlaceholder': 'http://127.0.0.1:8765',
      'popup.openDashboard': '打开 Keptra 看板',
      'popup.apiTokenLabel': 'API Token',
      'popup.apiTokenPlaceholder': 'xb_...',
      'popup.showToken': '显示 API Token',
      'popup.hideToken': '隐藏 API Token',
      'popup.testConnection': '测试连接',
      'popup.testing': '连接中…',
      'popup.save': '保存',
      'popup.savedClean': '已保存',
      'popup.guide.summary': '使用说明',
      'popup.guide.step1': '在 Keptra「设置 → 浏览器插件」中复制 API Token。',
      'popup.guide.step2':
        'X 或 Threads 帖子底部操作栏末尾会出现 Liquid K 图标，点击即可入队下载。首次安装后若未出现，刷新一次页面即可。',
      'popup.status.missingFields': '请填写 Keptra 地址和 API Token',
      'popup.status.invalidUrl': '请输入有效的 http:// 或 https:// 地址',
      'popup.status.saved': '配置已保存并立即生效',
      'popup.status.savedUnreachable': '配置已保存，但当前无法连接到服务器',
      'popup.status.enterBeforeTest': '请先填写地址和 Token',
      'popup.status.connecting': '正在测试连接…',
      'popup.status.connected': '连接正常',
      'popup.status.connectedAndSaved': '连接正常，配置已保存并立即生效',
      'popup.status.invalidToken': 'API Token 无效或已轮换',
      'popup.status.serverError': '服务器返回 HTTP {status}',
      'popup.status.timeout': '连接超时，请检查地址或网络',
      'popup.status.connectionFailed': '无法连接到 Keptra 服务器',
      'content.saveButton': '保存到 Keptra',
      'content.saving': '正在提交到 Keptra…',
      'content.saved': '已加入下载队列',
      'content.savedHover': '已加入 Keptra 队列 · 点击重新提交',
      'content.urlNotFound': '未识别到有效的推文链接',
      'content.submitFailed': '提交失败',
      'content.unparseableUrl': '这条链接无法解析',
      'content.notQueued': '没有排入下载任务',
      'content.invalidToken': 'API Token 无效或已失效',
      'content.timeout': '请求超时，请稍后重试',
      'content.unreachable': '无法连接到 Keptra 服务器',
      'content.toast.open': '查看',
      'content.toast.configure': '前往配置',
      'content.toast.update': '更新配置',
      'content.toast.retry': '重试',
      'background.contextMenuTitle': '保存到 Keptra',
      'background.actionTitle': 'Keptra Saver',
      'background.notConfigured': '请先配置 Keptra 地址与 API Token',
      'background.invalidContextLink':
        '请右键点击具体推文链接，或点击推文下方的 Keptra 图标',
      'background.submitFailedWithStatus': '提交失败 (HTTP {status})',
    },
  }

  function detectBrowserLocale() {
    let raw = ''
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getUILanguage === 'function') {
        raw = chrome.i18n.getUILanguage()
      }
    } catch {
      // ignore
    }
    if (!raw && typeof navigator !== 'undefined') {
      raw = navigator.language || (Array.isArray(navigator.languages) ? navigator.languages[0] : '') || ''
    }
    return normalizeLocale(raw)
  }

  function normalizeLocale(value) {
    if (typeof value === 'string' && value.toLowerCase().startsWith('zh')) {
      return 'zh-CN'
    }
    return DEFAULT_LOCALE
  }

  function format(template, params) {
    if (!params) return template
    return template.replace(/\{(\w+)\}/g, (_match, key) =>
      Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : `{${key}}`
    )
  }

  function t(key, locale, params) {
    const lang = normalizeLocale(locale)
    const table = MESSAGES[lang] || MESSAGES[DEFAULT_LOCALE]
    const fallback = MESSAGES[DEFAULT_LOCALE]
    const raw =
      (Object.prototype.hasOwnProperty.call(table, key) && table[key]) ||
      (Object.prototype.hasOwnProperty.call(fallback, key) && fallback[key]) ||
      key
    return format(raw, params)
  }

  async function getLocale() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      return detectBrowserLocale()
    }
    try {
      const data = await chrome.storage.local.get(STORAGE_KEY)
      if (data && typeof data[STORAGE_KEY] === 'string' && data[STORAGE_KEY]) {
        return normalizeLocale(data[STORAGE_KEY])
      }
      return detectBrowserLocale()
    } catch {
      return detectBrowserLocale()
    }
  }

  async function setLocale(locale) {
    const normalized = normalizeLocale(locale)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: normalized })
    }
    return normalized
  }

  function onLocaleChange(callback) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.onChanged) {
      return () => {}
    }
    const listener = (changes, areaName) => {
      if (areaName !== 'local') return
      if (!Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) return
      const next = changes[STORAGE_KEY].newValue
      callback(next ? normalizeLocale(next) : detectBrowserLocale())
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }

  function applyDom(locale, doc) {
    const targetDoc = doc || (typeof document !== 'undefined' ? document : null)
    if (!targetDoc) return
    const lang = normalizeLocale(locale)
    if (targetDoc.documentElement) {
      targetDoc.documentElement.lang = lang
    }
    targetDoc.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n')
      if (key) el.textContent = t(key, lang)
    })
    targetDoc.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder')
      if (key) el.setAttribute('placeholder', t(key, lang))
    })
    targetDoc.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title')
      if (key) el.setAttribute('title', t(key, lang))
    })
    targetDoc.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria-label')
      if (key) el.setAttribute('aria-label', t(key, lang))
    })
  }

  const LOCALE_OPTIONS = [
    { value: 'en', label: 'English', shortLabel: 'EN' },
    { value: 'zh-CN', label: '简体中文', shortLabel: '中' },
  ]

  root.XBoardI18n = {
    STORAGE_KEY,
    DEFAULT_LOCALE,
    SUPPORTED_LOCALES,
    LOCALE_OPTIONS,
    MESSAGES,
    detectBrowserLocale,
    normalizeLocale,
    t,
    getLocale,
    setLocale,
    onLocaleChange,
    applyDom,
  }
})(typeof globalThis !== 'undefined' ? globalThis : self)
