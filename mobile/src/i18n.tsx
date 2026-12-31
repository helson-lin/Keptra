import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from 'react';

import type { Locale } from './types';

export type { Locale };

export interface LocaleOption {
  value: Locale;
  label: string;
  shortLabel: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { value: 'en', label: 'English', shortLabel: 'EN' },
  { value: 'zh', label: '简体中文', shortLabel: '中文' },
];

export function getLocaleOption(locale: Locale): LocaleOption {
  return (
    LOCALE_OPTIONS.find((opt) => opt.value === locale) ?? LOCALE_OPTIONS[0]
  );
}

/**
 * Built-in tag display map (database tag keys stay untouched; only displayed label changes).
 * Covers system tags + all 24 config/tag_rules.json categories.
 */
const BUILTIN_TAG_EN: Record<string, string> = {
  // System tags
  视频: 'Video',
  长视频: 'Long Video',
  短视频: 'Short Video',
  图片: 'Image',
  纯文字: 'Text',
  多图: 'Gallery',
  GIF: 'GIF',
  中文: 'Chinese',
  英文: 'English',
  日文: 'Japanese',
  韩文: 'Korean',
  竖屏: 'Portrait',
  横屏: 'Landscape',
  未归类: 'Untagged',
  // 24 config/tag_rules.json categories
  AI: 'AI',
  科技: 'Tech',
  太空: 'Space',
  财经: 'Finance',
  加密货币: 'Crypto',
  游戏: 'Gaming',
  影视: 'Film & TV',
  音乐: 'Music',
  体育: 'Sports',
  搞笑: 'Humor',
  时事: 'News',
  政治: 'Politics',
  军事: 'Military',
  科学: 'Science',
  健康: 'Health',
  美食: 'Food',
  旅行: 'Travel',
  汽车: 'Auto',
  动物: 'Animals',
  设计: 'Design',
  教程: 'Tutorials',
  职场: 'Career',
  教育: 'Education',
  购物: 'Deals',
};

const BACKEND_JOB_STAGES: Record<string, { en: string; zh: string }> = {
  // Backend Chinese stages
  抓取推文: { en: 'Fetching post', zh: '抓取推文' },
  下载视频: { en: 'Downloading video', zh: '下载视频' },
  直链下载视频: { en: 'Direct video download', zh: '直链下载视频' },
  下载图片: { en: 'Downloading images', zh: '下载图片' },
  保存缩略图: { en: 'Saving thumbnail', zh: '保存缩略图' },
  自动归类: { en: 'Auto-tagging', zh: '自动归类' },
  // Internal / English stage keys
  fetch: { en: 'Fetching post', zh: '解析推文' },
  metadata: { en: 'Fetching post', zh: '解析推文' },
  info: { en: 'Fetching post', zh: '解析推文' },
  extract: { en: 'Fetching post', zh: '解析推文' },
  download: { en: 'Downloading media', zh: '下载媒体' },
  downloading: { en: 'Downloading media', zh: '下载媒体' },
  media: { en: 'Downloading media', zh: '下载媒体' },
  transcode: { en: 'Processing media', zh: '处理媒体' },
  process: { en: 'Processing media', zh: '处理媒体' },
  postprocess: { en: 'Processing media', zh: '处理媒体' },
  ffmpeg: { en: 'Processing media', zh: '处理媒体' },
  tag: { en: 'Auto-tagging', zh: '自动归类' },
  tagging: { en: 'Auto-tagging', zh: '自动归类' },
  ai: { en: 'Auto-tagging', zh: '自动归类' },
  upload: { en: 'Syncing storage', zh: '同步存储' },
  r2: { en: 'Syncing storage', zh: '同步存储' },
  sync: { en: 'Syncing storage', zh: '同步存储' },
};

const EN_MESSAGES = {
  // Common
  'common.loading': 'Loading',
  'common.retry': 'Retry',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.clear': 'Clear',
  'common.clearInputA11y': 'Clear input',
  'common.refresh': 'Refresh',
  'common.loadFailed': 'Failed to load',
  'common.resetFilters': 'Reset Filters',
  'common.resetShort': 'Reset',
  'common.unknownAuthor': 'Unknown Author',
  'common.unknown': 'Unknown',
  'common.textOnlyPlaceholder': '(Text-only post)',
  'common.saveOriginal': 'Save Original',

  // Media kinds
  'kind.all': 'All',
  'kind.image': 'Photos',
  'kind.video': 'Videos',

  // Sort options
  'sort.added': 'Saved',
  'sort.new': 'Newest',
  'sort.old': 'Oldest',
  'sort.size': 'Size',
  'sort.duration': 'Duration',
  'sort.color': 'Closest Color',

  // Theme
  'theme.system': 'System',
  'theme.light': 'Light',
  'theme.dark': 'Dark',

  // Tabs & BottomTabBar
  'tab.feed': 'Feed',
  'tab.discover': 'Discover',
  'tab.profile': 'Settings',
  'tab.ingest': 'Add',
  'clip.detectedA11y': 'Clipboard link detected, tap to save',
  'clip.hasLink': 'Link in clipboard',
  'clip.quickIngest': 'Save',
  'clip.dismissA11y': 'Dismiss clipboard prompt',

  // Relative time
  'time.justNow': 'Just now',
  'time.minutesAgo': '{n}m ago',
  'time.hoursAgo': '{n}h ago',
  'time.daysAgo': '{n}d ago',

  // Format & meta
  'format.postFallback': 'Post {shortId}',
  'meta.mediaCount': '{count} items',
  'meta.video': 'Video',
  'meta.image': 'Original',
  'meta.textOnly': 'Text',

  // Error humanization
  'error.downloadFailed': 'Download failed, please retry',
  'error.unsupportedUrl': 'Unsupported link source',
  'error.restrictedContent':
    'Restricted content — X login cookie may be required',
  'error.networkTimeout': 'Network timeout or connection failed, please retry',
  'error.postUnavailable': 'Post deleted or unavailable',

  // API messages
  'api.dualUnreachable':
    'Both LAN and tunnel addresses are unreachable. Check your network or tunnel status.',
  'api.requestFailed': 'Request failed ({status})',
  'api.enterBaseUrl': 'Please enter a server URL first',
  'api.healthCheckFailed': 'Health check failed (HTTP {status})',
  'api.invalidHealthProtocol': 'Response does not match Keptra /healthz protocol',
  'api.onlineReadOnly': 'Online · {ms}ms · Read-only',
  'api.connectedTokenValid': 'Connected · {ms}ms · Token valid',
  'api.onlineTokenInvalid': 'Online · {ms}ms · Invalid token ({status})',
  'api.onlineTokenVerifyFailed':
    'Online · {ms}ms · Token check failed ({status})',
  'api.timeout':
    'Connection timed out. Check the URL and network (LAN / Tailscale).',
  'api.cannotConnect':
    'Unable to connect. Confirm the URL is correct and the server is running.',
  'api.dualBothOnline': 'LAN {lanMs}ms · Tunnel {remoteMs}ms',
  'api.tokenValidSuffix': ' · Token valid',
  'api.tokenInvalidSuffix': ' · Invalid token',
  'api.dualLanOnly': 'LAN online ({ms}ms) · Tunnel unreachable',
  'api.dualRemoteOnly': 'LAN offline · Connected via tunnel ({ms}ms)',

  // Save media messages
  'save.downloadStarted': 'Download started',
  'save.linkOpened': 'Media link opened',
  'save.downloadFailedDetail': 'Download failed: {detail}',
  'save.downloadFailed': 'Download failed',
  'save.savedToPhotos': 'Saved to Photos',
  'save.shareSheetOpened': 'Share sheet opened',
  'save.photosPermissionDenied': 'Photos permission denied — unable to save',
  'save.bundleStarted': 'ZIP download started',
  'save.bundleOpenedBrowser': 'Opened browser to download ZIP',
  'save.bundleFailed': 'Unable to start download. Check server URL.',

  // Progressive image
  'image.reloadA11y': 'Reload image',
  'image.tapToRetry': 'Tap to retry',

  // FeedScreen
  'feed.syncedNew': 'New items synced to gallery',
  'feed.ingestDone': 'Saved and synced to gallery',
  'feed.ingestFailed': 'Ingest failed: {msg}',
  'feed.connectError': 'Unable to connect to server. Check the URL.',
  'feed.noMediaToSave': 'This post has no media to save',
  'feed.saving': 'Saving…',
  'feed.copiedPostLink': 'Post link copied',
  'feed.clipNoValidUrl': 'No valid X / Threads / RedNote link found in clipboard',
  'feed.clipAlreadySubmitted': 'This post was just submitted',
  'feed.clipQueued': 'Queued for download — will sync automatically',
  'feed.submitFailedFormat': 'Submission failed. Check the link format.',
  'feed.ingestErrorFallback': 'Ingest failed',
  'feed.viewSubtabA11y': 'View {label}',
  'feed.filterA11y': 'Filter',
  'feed.activeFiltersCount': '{count} filters',
  'feed.switchServer': 'Switch Server',
  'feed.emptyTitle': 'No matching inspiration',
  'feed.emptyFilteredSubtitle': 'Clear filters to view your full library',
  'feed.emptyDefaultSubtitle': 'Tap + below to paste an X, Threads, or RedNote link and save',
  'feed.focusHint': 'Focus Mode · Release to restore UI',
  'feed.probingRoute': 'Connecting',
  'feed.switchedToRemote': 'LAN offline · Switched to tunnel',
  'feed.switchedToLan': 'Back on LAN · Switched to local route',

  // FeedSlide
  'slide.tallImageA11y': 'Tall image, tap to view and scroll fullscreen',
  'slide.viewImageA11y': 'Tap to view fullscreen',
  'slide.tallBadge': 'Tall · Tap to view',
  'slide.frameA11y': 'Frame {index}',
  'slide.viewDetailsA11y': 'View details',
  'slide.viewAuthorPostsA11y': 'View all posts by @{handle}',
  'slide.saveMediaA11y': 'Save media',
  'slide.viewFullCaptionA11y': 'View full description and details',

  // FeedVideoPlayer
  'video.pauseA11y': 'Pause video',
  'video.playA11y': 'Play video',
  'video.slowMoA11y': 'Hold for 0.5× slow motion',
  'video.slowMoBadge': '0.5× Slow-Mo',
  'video.unmuteA11y': 'Unmute',
  'video.muteA11y': 'Mute',

  // DiscoverTab
  'discover.title': 'Discover',
  'discover.viewPostA11y': 'View post by {author}',
  'discover.randomA11y': 'Random',
  'discover.moreFiltersA11y': 'More filters',
  'discover.searchPlaceholder': 'Search',
  'discover.emptyTitle': 'No matching items',
  'discover.emptySubtitle': 'Try another keyword or tag',
  'discover.openInFeed': 'Open in Feed',

  // IngestTab
  'ingest.title': 'Add',
  'ingest.activeCount': '{count} active',
  'ingest.serverBadgeA11y': 'Current server {name}, tap to switch or configure',
  'ingest.tunnelPrefix': 'Tunnel · {name}',
  'ingest.loadJobsFailed': 'Failed to load jobs',
  'ingest.clipboardEmpty': 'Clipboard is empty',
  'ingest.pasteRequired': 'Paste at least one X, Threads, or RedNote link first',
  'ingest.queuedPartial': 'Queued {queued}, skipped {rejected} invalid',
  'ingest.queuedAll': 'Queued {queued} — will sync to gallery when done',
  'ingest.noValidLink': 'No valid X, Threads, or RedNote post link detected',
  'ingest.submitFailed': 'Submission failed',
  'ingest.requeued': 'Re-added to download queue',
  'ingest.retryFailed': 'Retry failed',
  'ingest.retriedBatch': 'Re-queued {count} failed jobs',
  'ingest.retryBatchFailed': 'Batch retry failed, try again later',
  'ingest.copiedLink': 'Post link copied',
  'ingest.submitCount': 'Submit ({count})',
  'ingest.submit': 'Submit',
  'ingest.readonlyTitle': 'Read-Only Mode',
  'ingest.readonlyDesc':
    'Add an API Token to paste X post links\nand track download progress in real time.',
  'ingest.step1Prefix': 'Open Web Console → ',
  'ingest.step1Strong': 'Settings',
  'ingest.step2Prefix': 'Copy or generate a key under ',
  'ingest.step2Strong': 'API Token',
  'ingest.step2Suffix': '',
  'ingest.step3': 'Tap below to paste and save',
  'ingest.configureToken': 'Configure API Token',
  'ingest.switchServer': 'Switch Server',
  'ingest.inputPlaceholder':
    'Paste X, Threads, or RedNote links (multi-line or share text supported)…',
  'ingest.inputA11y': 'Post URL input',
  'ingest.detectedPrefix': 'Detected ',
  'ingest.detectedSuffixOne': ' post',
  'ingest.detectedSuffixMany': ' posts',
  'ingest.invalidLinks': 'No valid X, Threads, or RedNote links found',
  'ingest.autoTag': 'Auto-Tag',
  'ingest.autoTagDesc': 'Automatically classify topic tags and media type',
  'ingest.pasteClipboard': 'Paste',
  'ingest.recentJobs': 'Recent Jobs',
  'ingest.autoSync': 'Live',
  'ingest.retryAll': 'Retry All',
  'ingest.jobOpenA11y': 'View post by {target}, long press to copy link',
  'ingest.jobStatusA11y': '{target} {status}, long press to copy link',
  'ingest.shortcutEntryTitle': 'Shortcuts Auto-Import',
  'ingest.shortcutEntryDesc': 'One-tap import from Share Sheet or clipboard via keptra://',

  // Jobs
  'jobs.filterAll': 'All',
  'jobs.filterActive': 'Active',
  'jobs.filterFailed': 'Failed',
  'jobs.filterDone': 'Done',
  'jobs.statusDone': 'Done',
  'jobs.statusRunning': 'Running',
  'jobs.statusFailed': 'Failed',
  'jobs.statusQueued': 'Queued',
  'jobs.emptyFailed': 'All clear — no failed jobs',
  'jobs.emptyActive': 'No active jobs right now',
  'jobs.emptyDone': 'No completed jobs yet',
  'jobs.emptyAll': 'No recent download jobs',

  // ProfileTab
  'profile.otaStandaloneOnly':
    'OTA updates are only available in standalone builds',
  'profile.otaReloadFailed': 'Restart failed — please relaunch manually',
  'profile.otaUpToDate': 'Already up to date',
  'profile.otaDownloading': 'Update found, downloading…',
  'profile.otaReadyDesc': 'Update ready — tap Restart to apply',
  'profile.otaReadyTitle': 'Update Ready',
  'profile.otaReadyMessage': 'Restart Keptra now to apply the latest update?',
  'profile.otaLater': 'Later',
  'profile.otaRestartNow': 'Restart Now',
  'profile.otaCheckFailedDetail': 'Check failed: {msg}',
  'profile.otaCheckFailed': 'Failed to check for updates',
  'profile.deleteConfirmWeb':
    'Remove server "{name}"? Its saved URL and Token will be deleted from this device.',
  'profile.deleteTitle': 'Delete Server',
  'profile.deleteMessage':
    'Remove saved URL and API Token for "{name}" from this device?',
  'profile.addServer': 'Add Server',
  'profile.editServer': 'Edit Server',
  'profile.serverCountOne': ' server',
  'profile.serverCountMany': ' servers',
  'profile.addAndSwitch': 'Add & Switch',
  'profile.saveChanges': 'Save Changes',
  'profile.tunnelLine': 'Tunnel · {url}',
  'profile.tokenConnected': 'Token Active',
  'profile.readOnlyMode': 'Read-Only',
  'profile.routeRemote': 'Via Tunnel',
  'profile.routeLan': 'Via LAN',
  'profile.testConnection': 'Test Connection',
  'profile.savedServers': 'Saved Servers',
  'profile.editServerA11y': 'Edit {name}',
  'profile.deleteServerA11y': 'Delete {name}',
  'profile.addAnotherServer': 'Add Another Server',
  'profile.appearance': 'Appearance',
  'profile.themePrefix': 'Theme ',
  'profile.language': 'Language',
  'profile.languagePrefix': 'Language ',
  'profile.shortcuts': 'Shortcuts Auto-Import',
  'profile.muteByDefault': 'Mute Videos by Default',
  'profile.muteByDefaultDesc': 'Tap the speaker button anytime to unmute',
  'profile.otaTitle': 'OTA Updates',
  'profile.otaChannelDesc': 'Channel {channel} · Checks silently on launch',
  'profile.otaFallbackDesc': 'Standalone builds support quick OTA updates',
  'profile.checkUpdate': 'Check',

  // OnboardingScreen
  'onboarding.toggleThemeA11y': 'Switch appearance theme',
  'onboarding.toggleLanguageA11y': 'Switch language',
  'onboarding.subtitle':
    'Connect your self-hosted server to browse and archive visual inspiration like a native feed. Supports LAN, tunnels, and HTTPS.',
  'onboarding.submit': 'Save & Continue',
  'onboarding.footnote':
    'Saved locally on this device. Leave API Token blank for read-only mode —\nmanage multiple servers anytime in Settings.',
  'onboarding.shortcutWaiting':
    'Shortcut link received — connect a server to auto-import it.',

  // ServerForm
  'serverForm.qrSuccess': 'QR code scanned',
  'serverForm.pairImported': 'Pairing config imported',
  'serverForm.dualRouteSuffix': ' (LAN + Tunnel dual-route)',
  'serverForm.clipEmpty':
    'Clipboard is empty. Copy the pairing link from Web Settings first.',
  'serverForm.clipInvalid': 'No valid pairing link found in clipboard',
  'serverForm.enterUrl': 'Please enter a server URL',
  'serverForm.invalidUrl':
    'Invalid URL format, e.g. http://192.168.1.10:8765',
  'serverForm.invalidRemoteUrl':
    'Invalid tunnel URL, e.g. https://xxx.trycloudflare.com',
  'serverForm.scanQr': 'Scan QR',
  'serverForm.pastePairing': 'Paste Pairing Link',
  'serverForm.serverUrl': 'Server URL',
  'serverForm.lanFirst': 'LAN priority',
  'serverForm.tunnelUrl': 'Tunnel URL (Optional)',
  'serverForm.tunnelHint': 'Auto-switches when LAN is unreachable',
  'serverForm.nameLabel': 'Name (Optional)',
  'serverForm.namePlaceholder': 'e.g. Home NAS / Tailscale',
  'serverForm.nameA11y': 'Server name',
  'serverForm.tokenLabel': 'API Token (Optional)',
  'serverForm.tokenHint': 'For one-tap X link ingest',
  'serverForm.tokenPlaceholder': 'Leave blank for read-only mode',
  'serverForm.hideTokenA11y': 'Hide token',
  'serverForm.showTokenA11y': 'Show token',
  'serverForm.testing': 'Testing…',

  // QrScannerModal
  'qr.invalidCode': 'Invalid pairing QR code. Scan the code in Web Settings.',
  'qr.title': 'Scan to Pair',
  'qr.closeA11y': 'Close scanner',
  'qr.hint': 'Point at the mobile pairing QR code in Web Settings',
  'qr.webTitle': 'Use QR Scanner in Mobile App',
  'qr.permTitle': 'Camera Access Needed',
  'qr.webDesc':
    'Camera scanning is unavailable in web preview. Paste the pairing link copied from Web Settings instead.',
  'qr.permAskDesc':
    'Used only to scan the Keptra pairing QR code. No images are saved.',
  'qr.permDeniedDesc':
    'Camera access is disabled. Enable it in System Settings or paste a pairing link instead.',
  'qr.allowCamera': 'Allow Camera',
  'qr.openSettings': 'Open Settings',
  'qr.pasteInstead': 'Paste Pairing Link Instead',

  // DetailModal
  'detail.tallBadge': 'Tall',
  'detail.viewAllByHandle': '@{handle} · View all',
  'detail.archived': 'Archived',
  'detail.closeA11y': 'Close details',
  'detail.saveCurrent': 'Save Current Media',
  'detail.copyHexA11y': 'Copy color {hex}',
  'detail.selectSwatchA11y': 'Select color {hex}',
  'detail.copiedHex': 'Copied {hex}',
  'detail.findSimilar': 'Similar',
  'detail.findSimilarA11y': 'Find artworks similar to {hex}',
  'detail.downloadZip': 'Download All ZIP ({count})',
  'detail.linkCopied': 'Link Copied',
  'detail.copyLink': 'Copy Link',
  'detail.openOnX': 'Open on X',
  'detail.openOnThreads': 'Open on Threads',
  'detail.openOnXhs': 'Open on RedNote',

  // FilterSheet
  'filter.title': 'Filter & Search',
  'filter.random': 'Random',
  'filter.closeA11y': 'Close filters',
  'filter.apply': 'Apply',
  'filter.keyword': 'Keyword',
  'filter.keywordPlaceholder': 'Search text, author, or @handle',
  'filter.author': 'Author',
  'filter.mediaType': 'Media Type',
  'filter.platform': 'Source Platform',
  'filter.aspect': 'Aspect Ratio',
  'platform.x': 'X',
  'platform.threads': 'Threads',
  'platform.xiaohongshu': 'RedNote',
  'aspect.landscape': 'Landscape',
  'aspect.portrait': 'Portrait',
  'aspect.square': 'Square',
  'aspect.tall': 'Tall',
  'filter.sortBy': 'Sort By',
  'filter.topicTags': 'Topic Tags',
  'filter.allTopics': 'All Topics',
  'filter.color': 'Color Palette',
  'filter.colorPresetA11y': 'Filter by {name} ({hex})',
  'filter.colorUnsupported': 'Server version does not support color search yet — please update backend',
  'discover.emptyColorSubtitle': 'No artworks match this color (text-only or unanalyzed media are excluded)',

  // ImageLightbox
  'lightbox.tallScroll': 'Tall · Scroll',
  'lightbox.originalPreview': 'Original Preview',
  'lightbox.closeA11y': 'Close fullscreen preview',
  'lightbox.originalFallback': 'Original',
  'lightbox.prevA11y': 'Previous image',
  'lightbox.nextA11y': 'Next image',
  'lightbox.saving': 'Saving…',
  'lightbox.saved': 'Saved',

  // Shortcuts
  'shortcut.missingToken': 'Add an API Token first to auto-import via Shortcuts',
  'shortcut.clipEmpty': 'Clipboard is empty',
  'shortcut.clipNoValidUrl': 'No valid X / Threads / RedNote link found in clipboard',
  'shortcut.noValidUrl': 'No valid X / Threads / RedNote link detected in Shortcut input',
  'shortcut.prefilled': 'Filled {count} link(s) — tap Submit to import',
  'shortcut.importing': 'Auto-importing {count} link(s)…',
  'shortcut.queuedAll': 'Shortcut queued {queued} task(s) — syncing automatically',
  'shortcut.queuedPartial': 'Queued {queued}, skipped {rejected} invalid link(s)',
  'shortcut.importFailed': 'Auto-import failed: {msg}',
  'shortcut.guideTitle': 'Shortcuts Auto-Import',
  'shortcut.guideSubtitle': 'Recognize X, Threads & RedNote links automatically',
  'shortcut.tabScheme': 'App Scheme',
  'shortcut.tabApi': 'Silent API',
  'shortcut.shareCardTitle': 'Share Sheet Import',
  'shortcut.shareCardDesc': 'Open Keptra with shared text or URL and start downloading immediately.',
  'shortcut.sharePrefixLabel': 'Open URL prefix',
  'shortcut.xcallbackLabel': 'With return callback (x-callback-url)',
  'shortcut.shareStep1': 'Create a Shortcut and enable "Show in Share Sheet" (URLs & Text).',
  'shortcut.shareStep2': 'Add "URL Encode" on Shortcut Input, then "Open URLs" with the prefix + encoded input.',
  'shortcut.shareStep3': 'Optional flags: &autoTag=0, &tab=feed, &server=<name>, or &autoSubmit=0.',
  'shortcut.clipCardTitle': 'Clipboard Quick-Import',
  'shortcut.clipCardDesc': 'No Share Sheet needed — bind to Back Tap or Action Button to grab the copied link.',
  'shortcut.clipStep1': 'Copy a post link, then run "Open URLs" with keptra://ingest (allow paste prompt once on iOS 16+).',
  'shortcut.testNow': 'Test Now (Import from Clipboard)',
  'shortcut.apiTokenMissingTitle': 'API Token Required',
  'shortcut.apiTokenMissingDesc': 'Background HTTP requests require Bearer Token authentication.',
  'shortcut.apiEndpointLabel': 'POST Endpoint',
  'shortcut.apiAuthLabel': 'Authorization Header',
  'shortcut.apiBodyLabel': 'JSON Body (Shortcut Input in text)',
  'shortcut.apiStep1': 'Add "Get Contents of URL" with method POST and the endpoint above.',
  'shortcut.apiStep2': 'Set header Authorization to the copied Bearer token (uses tunnel URL when configured).',
  'shortcut.apiStep3': 'Send JSON body with Shortcut Input as "text" — links are extracted even from Chinese share captions.',
  'shortcut.copy': 'Copy',
  'shortcut.copied': 'Copied',
  'shortcut.copiedNotice': 'Copied {label}',
} as const;

export type TranslationKey = keyof typeof EN_MESSAGES;

const ZH_MESSAGES: Record<TranslationKey, string> = {
  // Common
  'common.loading': '加载中',
  'common.retry': '重试',
  'common.cancel': '取消',
  'common.delete': '删除',
  'common.clear': '清空',
  'common.clearInputA11y': '清空输入',
  'common.refresh': '刷新',
  'common.loadFailed': '加载失败',
  'common.resetFilters': '重置筛选',
  'common.resetShort': '重置',
  'common.unknownAuthor': '未知作者',
  'common.unknown': '未知',
  'common.textOnlyPlaceholder': '（纯文字灵感）',
  'common.saveOriginal': '保存原图',

  // Media kinds
  'kind.all': '全部',
  'kind.image': '图片',
  'kind.video': '视频',

  // Sort options
  'sort.added': '入库',
  'sort.new': '最新',
  'sort.old': '最早',
  'sort.size': '体积',
  'sort.duration': '时长',
  'sort.color': '配色最接近',

  // Theme
  'theme.system': '跟随系统',
  'theme.light': '浅色',
  'theme.dark': '深色',

  // Tabs & BottomTabBar
  'tab.feed': '刷设计',
  'tab.discover': '发现',
  'tab.profile': '设置',
  'tab.ingest': '入库',
  'clip.detectedA11y': '检测到剪贴板链接，一键入库',
  'clip.hasLink': '剪贴板有链接',
  'clip.quickIngest': '一键入库',
  'clip.dismissA11y': '忽略剪贴板提示',

  // Relative time
  'time.justNow': '刚刚',
  'time.minutesAgo': '{n} 分钟前',
  'time.hoursAgo': '{n} 小时前',
  'time.daysAgo': '{n} 天前',

  // Format & meta
  'format.postFallback': '推文 {shortId}',
  'meta.mediaCount': '{count} 项媒体',
  'meta.video': '视频',
  'meta.image': '原图',
  'meta.textOnly': '纯文字',

  // Error humanization
  'error.downloadFailed': '下载失败，请重试',
  'error.unsupportedUrl': '暂不支持该链接来源',
  'error.restrictedContent': '内容受限，可能需要配置 X 登录 Cookie',
  'error.networkTimeout': '网络超时或连接失败，请重试',
  'error.postUnavailable': '推文已删除或不可访问',

  // API messages
  'api.dualUnreachable': '局域网与外网穿透地址均无法连接，请检查网络或 Web 端穿透状态',
  'api.requestFailed': '请求失败 ({status})',
  'api.enterBaseUrl': '请先填写后端服务地址',
  'api.healthCheckFailed': '健康检查失败 (HTTP {status})',
  'api.invalidHealthProtocol': '返回格式不符合 Keptra /healthz 协议',
  'api.onlineReadOnly': '服务在线 · {ms}ms · 只读模式',
  'api.connectedTokenValid': '连接成功 · {ms}ms · Token 有效',
  'api.onlineTokenInvalid': '服务在线 · {ms}ms · Token 无效 ({status})',
  'api.onlineTokenVerifyFailed': '服务在线 · {ms}ms · Token 校验失败 ({status})',
  'api.timeout': '连接超时，请检查地址与网络（局域网 / Tailscale）',
  'api.cannotConnect': '无法连接服务，请确认地址正确且服务已启动',
  'api.dualBothOnline': '局域网 {lanMs}ms · 穿透 {remoteMs}ms',
  'api.tokenValidSuffix': ' · Token 有效',
  'api.tokenInvalidSuffix': ' · Token 无效',
  'api.dualLanOnly': '局域网在线 ({ms}ms) · 穿透暂不可达',
  'api.dualRemoteOnly': '局域网离线 · 已通过穿透连通 ({ms}ms)',

  // Save media messages
  'save.downloadStarted': '已开始下载素材',
  'save.linkOpened': '已打开素材链接',
  'save.downloadFailedDetail': '下载失败：{detail}',
  'save.downloadFailed': '下载失败',
  'save.savedToPhotos': '已保存到系统相册',
  'save.shareSheetOpened': '已打开系统分享菜单',
  'save.photosPermissionDenied': '未授予相册权限，无法保存素材',
  'save.bundleStarted': '已开始打包下载',
  'save.bundleOpenedBrowser': '已跳转浏览器下载压缩包',
  'save.bundleFailed': '无法发起下载，请检查服务地址',

  // Progressive image
  'image.reloadA11y': '重新加载图片',
  'image.tapToRetry': '轻点重试',

  // FeedScreen
  'feed.syncedNew': '新入库已同步到画廊',
  'feed.ingestDone': '入库完成，已同步到画廊',
  'feed.ingestFailed': '入库失败：{msg}',
  'feed.connectError': '无法连接后端服务，请检查地址',
  'feed.noMediaToSave': '该推文没有可保存的媒体文件',
  'feed.saving': '正在保存…',
  'feed.copiedPostLink': '已复制原推文链接',
  'feed.clipNoValidUrl': '剪贴板中未识别到有效的 X / Threads / 小红书链接',
  'feed.clipAlreadySubmitted': '该推文刚刚已提交入库',
  'feed.clipQueued': '已加入下载队列，完成后将自动同步',
  'feed.submitFailedFormat': '提交失败，请检查链接格式',
  'feed.ingestErrorFallback': '入库失败',
  'feed.viewSubtabA11y': '查看{label}',
  'feed.filterA11y': '筛选',
  'feed.activeFiltersCount': '已选 {count} 项',
  'feed.switchServer': '切换服务器',
  'feed.emptyTitle': '暂无匹配的设计灵感',
  'feed.emptyFilteredSubtitle': '尝试清空筛选条件查看全部收藏',
  'feed.emptyDefaultSubtitle': '切到底部 + 粘贴推文链接开始收藏',
  'feed.focusHint': '展厅静默态 · 松手恢复界面',
  'feed.probingRoute': '探测线路',
  'feed.switchedToRemote': '局域网已断开，已自动切换至穿透线路',
  'feed.switchedToLan': '已恢复局域网连接，已切回本地线路',

  // FeedSlide
  'slide.tallImageA11y': '长图，轻点全屏滚动查看',
  'slide.viewImageA11y': '轻点全屏查看大图',
  'slide.tallBadge': '长图 · 轻点全览',
  'slide.frameA11y': '第 {index} 帧',
  'slide.viewDetailsA11y': '查看详情',
  'slide.viewAuthorPostsA11y': '查看 @{handle} 全部作品',
  'slide.saveMediaA11y': '保存素材',
  'slide.viewFullCaptionA11y': '查看完整描述与详情',

  // FeedVideoPlayer
  'video.pauseA11y': '暂停视频',
  'video.playA11y': '播放视频',
  'video.slowMoA11y': '长按 0.5 倍慢放拆解',
  'video.slowMoBadge': '0.5× 慢放拆解',
  'video.unmuteA11y': '取消静音',
  'video.muteA11y': '静音',

  // DiscoverTab
  'discover.title': '发现',
  'discover.viewPostA11y': '查看作品 {author}',
  'discover.randomA11y': '随机浏览',
  'discover.moreFiltersA11y': '更多筛选',
  'discover.searchPlaceholder': '搜索',
  'discover.emptyTitle': '没有匹配的灵感',
  'discover.emptySubtitle': '换个关键词或标签试试',
  'discover.openInFeed': '定位到刷设计',

  // IngestTab
  'ingest.title': '入库',
  'ingest.activeCount': '{count} 进行中',
  'ingest.serverBadgeA11y': '当前服务器 {name}，点击切换或设置',
  'ingest.tunnelPrefix': '穿透 · {name}',
  'ingest.loadJobsFailed': '加载任务失败',
  'ingest.clipboardEmpty': '剪贴板为空',
  'ingest.pasteRequired': '请先粘贴至少一条 X / Threads / 小红书链接',
  'ingest.queuedPartial': '已提交 {queued} 条，忽略 {rejected} 条无效链接',
  'ingest.queuedAll': '已提交 {queued} 条任务，完成后自动同步到画廊',
  'ingest.noValidLink': '未识别到有效的 X / Threads / 小红书链接',
  'ingest.submitFailed': '提交失败',
  'ingest.requeued': '已重新加入下载队列',
  'ingest.retryFailed': '重试失败',
  'ingest.retriedBatch': '已重新提交 {count} 条失败任务',
  'ingest.retryBatchFailed': '批量重试失败，请稍后再试',
  'ingest.copiedLink': '已复制推文链接',
  'ingest.submitCount': '提交 ({count})',
  'ingest.submit': '提交入库',
  'ingest.readonlyTitle': '当前为只读浏览模式',
  'ingest.readonlyDesc':
    '填写 API Token 后，即可直接粘贴 X 推文链接\n一键入库，并实时查看任务进度。',
  'ingest.step1Prefix': '打开 Web 管理台 → ',
  'ingest.step1Strong': '「设置」',
  'ingest.step2Prefix': '在「',
  'ingest.step2Strong': 'API Token',
  'ingest.step2Suffix': '」栏生成或复制密钥',
  'ingest.step3': '点击下方按钮粘贴并保存',
  'ingest.configureToken': '去配置 API Token',
  'ingest.switchServer': '切换已有服务器',
  'ingest.inputPlaceholder': '粘贴 X、Threads 或小红书链接（支持多行或分享文案）…',
  'ingest.inputA11y': '推文链接输入框',
  'ingest.detectedPrefix': '已识别 ',
  'ingest.detectedSuffixOne': ' 条推文',
  'ingest.detectedSuffixMany': ' 条推文',
  'ingest.invalidLinks': '未识别到有效 X / Threads / 小红书链接',
  'ingest.autoTag': '自动归类',
  'ingest.autoTagDesc': '自动识别主题标签与媒介类型',
  'ingest.pasteClipboard': '粘贴剪贴板',
  'ingest.recentJobs': '近期任务',
  'ingest.autoSync': '自动同步',
  'ingest.retryAll': '全部重试',
  'ingest.jobOpenA11y': '查看 {target} 的作品，长按复制链接',
  'ingest.jobStatusA11y': '{target} {status}，长按复制链接',
  'ingest.shortcutEntryTitle': '快捷指令自动导入',
  'ingest.shortcutEntryDesc': '通过 keptra:// 从系统分享菜单或剪贴板一键入库',

  // Jobs
  'jobs.filterAll': '全部',
  'jobs.filterActive': '进行中',
  'jobs.filterFailed': '失败',
  'jobs.filterDone': '已完成',
  'jobs.statusDone': '已完成',
  'jobs.statusRunning': '处理中',
  'jobs.statusFailed': '失败',
  'jobs.statusQueued': '排队中',
  'jobs.emptyFailed': '太棒了，暂无失败任务',
  'jobs.emptyActive': '当前没有正在处理的任务',
  'jobs.emptyDone': '暂无已完成的任务',
  'jobs.emptyAll': '暂无近期下载任务',

  // ProfileTab
  'profile.otaStandaloneOnly': '仅独立安装的 App 支持在线热更新',
  'profile.otaReloadFailed': '重启应用失败，请手动重启',
  'profile.otaUpToDate': '已是最新版本',
  'profile.otaDownloading': '发现新版本，正在下载…',
  'profile.otaReadyDesc': '热更新已就绪，点右侧立即重启生效',
  'profile.otaReadyTitle': '热更新已就绪',
  'profile.otaReadyMessage': '是否立即重启 Keptra 应用最新优化？',
  'profile.otaLater': '稍后',
  'profile.otaRestartNow': '立即重启',
  'profile.otaCheckFailedDetail': '检查失败：{msg}',
  'profile.otaCheckFailed': '检查热更新失败',
  'profile.deleteConfirmWeb':
    '确定删除服务器「{name}」吗？本地保存的地址与 Token 将被移除。',
  'profile.deleteTitle': '删除服务器',
  'profile.deleteMessage': '将移除本地保存的「{name}」地址与 API Token，确认删除？',
  'profile.addServer': '添加服务器',
  'profile.editServer': '编辑服务器',
  'profile.serverCountOne': ' 台服务器',
  'profile.serverCountMany': ' 台服务器',
  'profile.addAndSwitch': '添加并切换',
  'profile.saveChanges': '保存修改',
  'profile.tunnelLine': '穿透 · {url}',
  'profile.tokenConnected': 'Token 已连接',
  'profile.readOnlyMode': '只读模式',
  'profile.routeRemote': '当前走穿透',
  'profile.routeLan': '当前走局域网',
  'profile.testConnection': '测试连接',
  'profile.savedServers': '已保存服务器',
  'profile.editServerA11y': '编辑 {name}',
  'profile.deleteServerA11y': '删除 {name}',
  'profile.addAnotherServer': '添加另一台服务器',
  'profile.appearance': '外观主题',
  'profile.themePrefix': '主题',
  'profile.language': '语言',
  'profile.languagePrefix': '语言',
  'profile.shortcuts': '快捷指令自动导入',
  'profile.muteByDefault': '刷视频默认静音',
  'profile.muteByDefaultDesc': '点击视频右下角可随时开启声音',
  'profile.otaTitle': '在线热更新',
  'profile.otaChannelDesc': '通道 {channel} · 启动时自动静默检查',
  'profile.otaFallbackDesc': '独立安装包支持 10 秒热更新，无需重装',
  'profile.checkUpdate': '检查更新',

  // OnboardingScreen
  'onboarding.toggleThemeA11y': '切换外观主题',
  'onboarding.toggleLanguageA11y': '切换语言',
  'onboarding.subtitle':
    '连接自托管服务，像刷短视频一样浏览与珍藏设计灵感。支持局域网、穿透与 HTTPS。',
  'onboarding.submit': '保存并进入',
  'onboarding.footnote':
    '配置仅保存在本机。留空 API Token 将以只读模式进入，\n可随时在「设置」管理多台服务器。',
  'onboarding.shortcutWaiting':
    '已收到快捷指令链接，连接服务器后将自动导入任务。',

  // ServerForm
  'serverForm.qrSuccess': '扫码成功',
  'serverForm.pairImported': '已导入配对配置',
  'serverForm.dualRouteSuffix': '（含局域网 + 外网穿透双线路）',
  'serverForm.clipEmpty': '剪贴板为空，请先在 Web 设置页复制配对链接',
  'serverForm.clipInvalid': '剪贴板中未识别到有效的配对链接',
  'serverForm.enterUrl': '请输入后端服务地址',
  'serverForm.invalidUrl': '地址格式不正确，例如 http://192.168.1.10:8765',
  'serverForm.invalidRemoteUrl':
    '外网穿透地址格式不正确，例如 https://xxx.trycloudflare.com',
  'serverForm.scanQr': '扫码配对',
  'serverForm.pastePairing': '粘贴配对链接',
  'serverForm.serverUrl': '服务器地址',
  'serverForm.lanFirst': '局域网优先',
  'serverForm.tunnelUrl': '外网穿透地址（可选）',
  'serverForm.tunnelHint': '局域网不通时自动切换',
  'serverForm.nameLabel': '名称（可选）',
  'serverForm.namePlaceholder': '例如：家里 NAS / Tailscale',
  'serverForm.nameA11y': '服务器名称',
  'serverForm.tokenLabel': 'API Token（可选）',
  'serverForm.tokenHint': '用于一键入库 X 链接',
  'serverForm.tokenPlaceholder': '留空则为只读浏览模式',
  'serverForm.hideTokenA11y': '隐藏 Token',
  'serverForm.showTokenA11y': '显示 Token',
  'serverForm.testing': '测试中…',

  // QrScannerModal
  'qr.invalidCode': '非有效配对二维码，请扫描 Web 设置页的配对码',
  'qr.title': '扫码配对',
  'qr.closeA11y': '关闭扫码',
  'qr.hint': '对准 Web 管理台「设置」中的移动端配对二维码',
  'qr.webTitle': '请在手机 App 中使用扫码',
  'qr.permTitle': '需要相机权限以扫描二维码',
  'qr.webDesc':
    '浏览器预览暂不调用摄像头，你可以直接粘贴 Web 设置页复制的配对链接。',
  'qr.permAskDesc': '仅用于识别 Keptra 配对二维码，不会保存任何图像。',
  'qr.permDeniedDesc':
    '相机权限已被关闭，请在系统设置中开启权限，或改用粘贴配对链接。',
  'qr.allowCamera': '允许使用相机',
  'qr.openSettings': '前往系统设置',
  'qr.pasteInstead': '改用粘贴配对链接',

  // DetailModal
  'detail.tallBadge': '长图',
  'detail.viewAllByHandle': '@{handle} · 查看全部',
  'detail.archived': '归档收藏',
  'detail.closeA11y': '收起详情',
  'detail.saveCurrent': '保存当前素材',
  'detail.copyHexA11y': '复制色值 {hex}',
  'detail.selectSwatchA11y': '选中色值 {hex}',
  'detail.copiedHex': '已复制 {hex}',
  'detail.findSimilar': '找相似',
  'detail.findSimilarA11y': '查找与 {hex} 配色相近的作品',
  'detail.downloadZip': '下载全部 ZIP ({count} 项)',
  'detail.linkCopied': '已复制链接',
  'detail.copyLink': '复制原帖链接',
  'detail.openOnX': '在 X 查看',
  'detail.openOnThreads': '在 Threads 查看',
  'detail.openOnXhs': '在小红书查看',

  // FilterSheet
  'filter.title': '筛选与搜索',
  'filter.random': '随机',
  'filter.closeA11y': '关闭筛选',
  'filter.apply': '应用',
  'filter.keyword': '关键词',
  'filter.keywordPlaceholder': '搜索文案、作者名或 @handle',
  'filter.author': '当前作者',
  'filter.mediaType': '媒体类型',
  'filter.platform': '平台来源',
  'filter.aspect': '画幅比例',
  'platform.x': 'X',
  'platform.threads': 'Threads',
  'platform.xiaohongshu': '小红书',
  'aspect.landscape': '横图',
  'aspect.portrait': '竖图',
  'aspect.square': '方图',
  'aspect.tall': '长图',
  'filter.sortBy': '排序方式',
  'filter.topicTags': '主题标签',
  'filter.allTopics': '全部主题',
  'filter.color': '按色系筛选',
  'filter.colorPresetA11y': '按 {name}（{hex}）筛选',
  'filter.colorUnsupported': '当前服务端暂不支持按色筛选，请升级后端',
  'discover.emptyColorSubtitle': '当前颜色暂无匹配作品（纯文字或未提取色卡素材不参与颜色检索）',

  // ImageLightbox
  'lightbox.tallScroll': '长图滚动',
  'lightbox.originalPreview': '原图预览',
  'lightbox.closeA11y': '关闭全屏预览',
  'lightbox.originalFallback': '原图',
  'lightbox.prevA11y': '上一张',
  'lightbox.nextA11y': '下一张',
  'lightbox.saving': '保存中…',
  'lightbox.saved': '已保存',

  // Shortcuts
  'shortcut.missingToken': '请先配置 API Token 后再使用快捷指令自动导入',
  'shortcut.clipEmpty': '剪贴板为空',
  'shortcut.clipNoValidUrl': '剪贴板中未识别到有效的 X / Threads / 小红书链接',
  'shortcut.noValidUrl': '快捷指令输入中未识别到有效的 X / Threads / 小红书链接',
  'shortcut.prefilled': '已填入 {count} 条链接，点击提交即可入库',
  'shortcut.importing': '正在自动识别并导入 {count} 条链接…',
  'shortcut.queuedAll': '快捷指令已入队 {queued} 条任务，完成后自动同步',
  'shortcut.queuedPartial': '已入队 {queued} 条，跳过 {rejected} 条无效内容',
  'shortcut.importFailed': '自动导入失败：{msg}',
  'shortcut.guideTitle': '快捷指令自动导入',
  'shortcut.guideSubtitle': '自动识别 X、Threads 与小红书链接并加入下载队列',
  'shortcut.tabScheme': 'App 协议',
  'shortcut.tabApi': '后台静默',
  'shortcut.shareCardTitle': '分享菜单一键导入',
  'shortcut.shareCardDesc': '从系统分享菜单唤起 Keptra，自动提取链接并立即创建任务。',
  'shortcut.sharePrefixLabel': '打开 URL 前缀',
  'shortcut.xcallbackLabel': '带回调返回（x-callback-url）',
  'shortcut.shareStep1': '新建快捷指令并开启「在共享表单中显示」，接收 URL 与文本。',
  'shortcut.shareStep2': '对快捷指令输入执行「URL 编码」，再「打开 URL」拼接前缀与编码内容。',
  'shortcut.shareStep3': '可选参数：&autoTag=0、&tab=feed、&server=服务器名、&autoSubmit=0。',
  'shortcut.clipCardTitle': '剪贴板快速导入',
  'shortcut.clipCardDesc': '无需分享菜单，可绑定轻点背面或操作按钮直接导入已复制的链接。',
  'shortcut.clipStep1': '复制链接后运行「打开 URL」访问 keptra://ingest（iOS 16+ 首次请允许粘贴）。',
  'shortcut.testNow': '立即测试（从剪贴板导入）',
  'shortcut.apiTokenMissingTitle': '需先配置 API Token',
  'shortcut.apiTokenMissingDesc': '后台静默 HTTP 接口需要使用 Bearer Token 鉴权。',
  'shortcut.apiEndpointLabel': 'POST 接口地址',
  'shortcut.apiAuthLabel': 'Authorization 请求头',
  'shortcut.apiBodyLabel': 'JSON 请求体（text 填入快捷指令输入）',
  'shortcut.apiStep1': '添加「获取 URL 内容」，方法选 POST，地址填入上方接口。',
  'shortcut.apiStep2': '请求头添加 Authorization，值粘贴上方 Bearer Token（已优先使用穿透地址）。',
  'shortcut.apiStep3': '请求体使用 JSON，将快捷指令输入放入 text，支持直接解析中文分享文案。',
  'shortcut.copy': '复制',
  'shortcut.copied': '已复制',
  'shortcut.copiedNotice': '已复制{label}',
};

const MESSAGES: Record<Locale, Record<TranslationKey, string>> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
};

export type TranslationParams = Record<string, string | number>;

let currentLocale: Locale = 'en';

export function getCurrentLocale(): Locale {
  return currentLocale;
}

export function setCurrentLocale(locale: Locale): void {
  currentLocale = locale;
}

export function tFor(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const dict = MESSAGES[locale] ?? MESSAGES.en;
  let template = dict[key] ?? MESSAGES.en[key] ?? key;
  if (!params) return template;
  for (const [k, v] of Object.entries(params)) {
    template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return template;
}

export function tCurrent(
  key: TranslationKey,
  params?: TranslationParams,
): string {
  return tFor(currentLocale, key, params);
}

export function formatTagName(
  name: string,
  locale: Locale = currentLocale,
): string {
  if (locale === 'zh') return name;
  return BUILTIN_TAG_EN[name] ?? name;
}

export function formatJobStage(
  stage?: string | null,
  message?: string | null,
  locale: Locale = currentLocale,
): string | null {
  const rawStage = (stage ?? '').trim();
  if (rawStage) {
    const exact = BACKEND_JOB_STAGES[rawStage];
    if (exact) return exact[locale];
    const lower = BACKEND_JOB_STAGES[rawStage.toLowerCase()];
    if (lower) return lower[locale];
  }
  const rawMsg = (message ?? '').trim();
  if (rawMsg) {
    const exactMsg = BACKEND_JOB_STAGES[rawMsg];
    if (exactMsg) return exactMsg[locale];
    const lowerMsg = BACKEND_JOB_STAGES[rawMsg.toLowerCase()];
    if (lowerMsg) return lowerMsg[locale];
    return rawMsg;
  }
  return null;
}

export interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  formatTagName: (name: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => {},
  t: (key, params) => tFor('en', key, params),
  formatTagName: (name) => formatTagName(name, 'en'),
});

export function I18nProvider({
  locale,
  onChangeLocale,
  children,
}: {
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
  children: ReactNode;
}) {
  // Keep module-level locale in sync synchronously for non-React helpers (api/format/saveMedia)
  currentLocale = locale;

  useEffect(() => {
    currentLocale = locale;
  }, [locale]);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) =>
      tFor(locale, key, params),
    [locale],
  );

  const formatTag = useCallback(
    (name: string) => formatTagName(name, locale),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale: onChangeLocale,
      t,
      formatTagName: formatTag,
    }),
    [locale, onChangeLocale, t, formatTag],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
