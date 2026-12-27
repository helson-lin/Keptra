import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'en' | 'zh'

export interface LocaleOption {
  value: Locale
  label: string
  shortLabel: string
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { value: 'en', label: 'English', shortLabel: 'EN' },
  { value: 'zh', label: '简体中文', shortLabel: '中文' },
]

export function getLocaleOption(locale: Locale): LocaleOption {
  return LOCALE_OPTIONS.find((opt) => opt.value === locale) ?? LOCALE_OPTIONS[0]
}

const STORAGE_KEY = 'keptra_locale'

/** Map built-in system tags and 24 config/tag_rules.json categories to English display labels.
 *  Database tag keys NEVER change; any custom user tag returns unchanged. */
const TAG_NAME_EN: Record<string, string> = {
  // System tags (14)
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
}

/** Backend job stage / message translations for English UI. */
const JOB_STAGE_EN: Record<string, string> = {
  抓取推文: 'Fetching post',
  获取推文信息: 'Fetching post info',
  解析链接: 'Parsing URL',
  下载视频: 'Downloading video',
  直链下载视频: 'Downloading video directly',
  '转码 / 合并': 'Transcoding / Merging',
  下载图片: 'Downloading images',
  保存缩略图: 'Saving thumbnail',
  '上传媒体和头像到 R2': 'Uploading media to R2',
  自动归类: 'Auto-tagging',
  排队中: 'Queued',
  已重新排队: 'Re-queued',
  处理中: 'Processing',
  下载中: 'Downloading',
  完成: 'Done',
  已完成: 'Done',
  失败: 'Failed',
}

const MESSAGES_EN = {
  // Common
  'common.loading': 'Loading…',
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.save': 'Save',
  'common.saving': 'Saving…',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.create': 'Create',
  'common.creating': 'Creating…',
  'common.close': 'Close',
  'common.closeEsc': 'Close (Esc)',
  'common.reset': 'Reset',
  'common.refresh': 'Refresh',
  'common.retry': 'Retry',
  'common.open': 'Open',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.view': 'View',
  'common.download': 'Download',
  'common.all': 'All',
  'common.or': 'or',
  'common.unknownAuthor': 'Unknown author',
  'common.untagged': 'Untagged',
  'common.moreActions': 'More actions',
  'common.dismissNotice': 'Dismiss notification',
  'common.switchToLight': 'Switch to light mode',
  'common.switchToDark': 'Switch to dark mode',
  'common.lightMode': 'Light mode',
  'common.darkMode': 'Dark mode',
  'common.systemMode': 'System',
  'common.theme': 'Theme',
  'common.switchLanguage': 'Switch to Simplified Chinese (简体中文)',
  'common.langToggleLabel': '中文',

  // Titles
  'title.admin': 'Keptra · X Post Archive',
  'title.public': 'Keptra · Inspiration Gallery',

  // Sort
  'sort.added': 'Recently Added',
  'sort.new': 'Published ↓',
  'sort.old': 'Published ↑',
  'sort.size': 'Size ↓',
  'sort.duration': 'Duration ↓',
  'sort.label': 'Sort',

  // Relative time
  'time.justNow': 'Just now',
  'time.minutesAgo': '{n}m ago',
  'time.hoursAgo': '{n}h ago',
  'time.daysAgo': '{n}d ago',

  // Errors
  'error.downloadFailed': 'Download failed, please retry',
  'error.unsupportedUrl': 'This link source is not supported yet',
  'error.restricted': 'Restricted content — X login cookies may be required',
  'error.networkTimeout': 'Network timeout or connection failed, please retry',
  'error.deletedOrUnavailable': 'Post has been deleted or is unavailable',
  'error.requestFailed': 'Request failed ({status})',
  'error.loadFailed': 'Failed to load',

  // Media kinds
  'kind.allTypes': 'All types',
  'kind.videoOnly': 'Videos only',
  'kind.imageOnly': 'Images only',
  'kind.textOnly': 'Text only',
  'kind.video': 'Video',
  'kind.image': 'Image',
  'kind.mixed': 'Image & Video',
  'kind.gif': 'GIF',
  'kind.text': 'Text',
  'kind.pureText': 'Text',
  'kind.originalImage': 'Original',
  'kind.tallImage': 'Tall',
  'kind.mediaItemsCount': '{n} media items',
  'kind.imagesCountBadge': '{n} imgs',

  // Navigation / Topbar
  'nav.board': 'Board',
  'nav.tags': 'Tags',
  'nav.jobs': 'Jobs',
  'nav.settings': 'Settings',
  'nav.backToBoard': 'Back to board',
  'nav.mainNav': 'Main navigation',
  'nav.searchPlaceholder': 'Search posts, authors, or tags…',
  'nav.searchAria': 'Search posts, authors, or tags ({shortcut})',
  'nav.searchAriaPlain': 'Search posts, authors, or tags',
  'nav.clearSearch': 'Clear search',
  'nav.addPost': 'Add Posts',
  'nav.menuAccount': 'Menu & account',
  'nav.refreshData': 'Refresh data',
  'nav.openPublicBoard': 'Open public gallery',
  'nav.logout': 'Sign out',

  // Login
  'login.welcomeTitle': 'Welcome back to Keptra',
  'login.welcomeSubtitle': 'Sign in with admin credentials to curate your post archive',
  'login.username': 'Username',
  'login.usernamePlaceholder': 'Enter username',
  'login.password': 'Password',
  'login.passwordPlaceholder': 'Enter password',
  'login.showPassword': 'Show password',
  'login.hidePassword': 'Hide password',
  'login.signingIn': 'Signing in…',
  'login.enterBoard': 'Sign In',
  'login.browsePublic': 'Browse public gallery',
  'login.footerNote': 'Session stored in local cookie · Self-hosted X archive',
  'login.failed': 'Sign in failed, please try again',

  // App / Dashboard
  'app.cannotOpenPost': 'Unable to open this post',
  'app.postDeleted': 'Post and local media deleted',
  'app.deletePostFailed': 'Failed to delete post',
  'app.tagDeleted': 'Deleted tag "{name}"',
  'app.deleteTagFailed': 'Failed to delete tag',
  'app.requeuedDownload': 'Added to download queue',
  'app.cannotRequeue': 'Unable to re-queue this URL',
  'app.retryFailed': 'Retry failed',
  'app.retaggedAll': 'Re-tagged {count} posts',
  'app.retagAllFailed': 'Bulk re-tagging failed',
  'app.refreshFailed': 'Refresh failed',
  'app.tagCreated': 'Created tag "{name}"',
  'app.tagUpdated': 'Updated tag "{name}"',
  'app.presetTagReadOnly': 'Rule preset tags can be edited in Settings',
  'app.jobRetried': 'Re-queued download job',
  'app.queuedWithRejected': 'Queued {queued} jobs, skipped {rejected} invalid URLs',
  'app.queuedJobs': 'Queued {queued} download job(s)',
  'app.submitJobFailed': 'Failed to submit job',
  'app.retaggedPost': 'Re-tagged ({count} tags)',
  'app.retagPostFailed': 'Re-tagging failed',
  'app.tagsSaved': 'Tags saved',
  'app.noteSaved': 'Note saved',
  'app.saveNoteFailed': 'Failed to save note',
  'app.deletePostTitle': 'Delete this post?',
  'app.deletePostDesc':
    'The post record and local media files will be permanently deleted and cannot be recovered.',
  'app.confirmDelete': 'Delete',
  'app.deleteTagTitle': 'Delete tag "{name}"?',
  'app.deleteTagDesc':
    'Only removes this tag and its post associations; posts themselves are not deleted.',

  // BoardPage
  'board.srHeading': 'X Post Archive Board',
  'board.emptyTitle': 'No posts yet',
  'board.emptyDesc': 'Paste an X, Threads, or Xiaohongshu link to start archiving your visual inspiration library',
  'board.allLoaded': 'All {count} archived posts loaded',

  // TagFilterBar
  'filter.button': 'Filter',
  'filter.mediaType': 'Media Type',
  'filter.viewMode': 'View Mode',
  'filter.gridView': 'Gallery Grid',
  'filter.listView': 'List View',
  'filter.gridViewTitle': 'Gallery grid view',
  'filter.listViewTitle': 'Horizontal list view',
  'filter.retagAll': 'Re-tag all posts',
  'filter.resetAll': 'Reset all filters',
  'filter.tagFilterAria': 'Filter by tag',

  // AddPostsDialog
  'addPosts.title': 'Add Posts',
  'addPosts.desc': 'Paste X, Threads, or Xiaohongshu post URLs, one per line. Batch import is supported.',
  'addPosts.urlsLabel': 'Post URLs',
  'addPosts.validCount': '{count} valid URL(s) recognized',
  'addPosts.invalidCount': '({count} invalid will be skipped)',
  'addPosts.autoTagLabel': 'Auto-tag posts',
  'addPosts.autoTagDesc':
    'Automatically assign tags based on keyword and media rules in Settings',
  'addPosts.submit': 'Add to Queue',

  // PostCard / Detail / Lightbox
  'post.playVideo': 'Play video: {alt}',
  'post.viewImage': 'View image: {alt}',
  'post.viewWork': 'View item: {alt}',
  'post.viewDetails': 'View details',
  'post.detailsShort': 'Details',
  'post.downloadMedia': 'Download media',
  'post.downloadOriginal': 'Download original',
  'post.downloadAllItems': 'Download all {count} items',
  'post.downloadItemsShort': 'Download {count}',
  'post.openOnX': 'Open on X',
  'post.openOriginal': 'Open original post',
  'post.openOriginalOnX': 'View original post on X',
  'post.originalPost': 'Original',
  'post.copyLink': 'Copy link',
  'post.copyOriginalLink': 'Copy original post link',
  'post.copiedLink': 'Original post link copied',
  'post.copyLinkFailed': 'Copy failed — please open the link manually',
  'post.prevImage': 'Previous image',
  'post.nextImage': 'Next image',
  'post.failedLink': 'Failed archive link',
  'post.authorArchive': "{author}'s {kind} archive",
  'post.authorKind': "{author}'s {kind}",
  'post.authorWork': "{author}'s post",
  'post.downloadFailedBadge': 'Download Failed',
  'post.cannotParseLink': 'Unable to parse or fetch this link',
  'post.clickToRetry': 'Click to view details or retry',
  'post.textPostPlaceholder': '(Text-only post)',
  'post.textInspirationPlaceholder': '(Text inspiration)',
  'post.detailTitle': 'Post Details',
  'post.detailDesc': 'Post media and metadata',
  'post.noPostSelected': 'No post selected',
  'post.statusFailed': 'Failed',
  'post.statusProcessing': 'Processing',
  'post.addedOn': 'Added {date}',
  'post.mediaLabel': 'Media',
  'post.noMedia': 'No media files',
  'post.noteLabel': 'Note',
  'post.notePlaceholder': 'Add a note for this post…',
  'post.retag': 'Re-tag',
  'post.saveNote': 'Save Note',
  'post.noteSynced': 'Note Saved',
  'post.retryDownload': 'Retry Download',
  'post.viewRawLog': 'View raw log',
  'post.toolbarAria': 'Detail toolbar',
  'post.previewToolbarAria': 'Preview toolbar',
  'post.zoomOut': 'Zoom out',
  'post.zoomIn': 'Zoom in',
  'post.zoomReset': 'Reset zoom',
  'post.resetZoomShort': 'Reset',
  'post.expandPanel': 'Expand details',
  'post.collapsePanel': 'Collapse details',
  'post.expandPanelTitle': 'Expand details panel',
  'post.collapsePanelTitle': 'Collapse details panel',
  'post.prevPost': 'Previous post',
  'post.prevPostTitle': 'Previous (←)',
  'post.nextPost': 'Next post',
  'post.nextPostTitle': 'Next (→)',
  'post.prevWork': 'Previous item',
  'post.prevWorkTitle': 'Previous (←)',
  'post.nextWork': 'Next item',
  'post.nextWorkTitle': 'Next (→)',
  'post.workDetailAria': 'Item details',
  'post.workDetailContentAria': 'Item detail sheet',
  'post.workInfoAria': 'Item info',
  'post.viewAllByAuthor': 'View all from @{handle}',
  'post.filterByAuthor': 'Filter all items by @{handle}',
  'post.filterByTag': 'Filter by "{tag}"',
  'post.viewAllSuffix': 'View all',
  'post.archivedItem': 'Archived item',
  'post.viewAllTagsAndText': 'View all tags & full text (I)',
  'post.collapse': 'Collapse',
  'post.expandText': 'Read more',
  'post.collapseDetailTitle': 'Collapse details (Esc)',
  'post.swipeUpHint': '· Swipe up',

  // PostTagEditor
  'tagEditor.editTags': 'Edit tags',
  'tagEditor.modifyTags': 'Edit Tags',
  'tagEditor.help':
    'Click tags to toggle, or type a new one. Saving with none selected marks as Untagged.',
  'tagEditor.newTagAria': 'New tag name',
  'tagEditor.newTagPlaceholder': 'Enter new tag',
  'tagEditor.add': 'Add',
  'tagEditor.saveTags': 'Save Tags',
  'tagEditor.saveFailed': 'Failed to save, please retry',

  // Media controls
  'media.shelfAria': 'Media frame strip',
  'media.viewFrame': 'View frame {n}',
  'media.scrubberAria': 'Switch image frame',
  'media.switchToImage': 'Switch to image {n}',
  'media.play': 'Play',
  'media.pause': 'Pause',
  'media.mute': 'Mute',
  'media.unmute': 'Unmute',
  'media.fullscreen': 'Fullscreen',

  // TagsPage
  'tags.title': 'Tags',
  'tags.summaryCreated': '{count} created tag(s)',
  'tags.summaryPresets': ', plus {count} rule preset(s)',
  'tags.summaryUntagged': ' · {count} untagged post(s)',
  'tags.newShort': 'New',
  'tags.newTag': 'New Tag',
  'tags.tabAria': 'Tag category',
  'tags.tabCreated': 'Created',
  'tags.tabPresets': 'Rule Presets',
  'tags.colTag': 'Tag',
  'tags.colPosts': 'Posts',
  'tags.colActions': 'Actions',
  'tags.emptyCreated': 'No created tags yet',
  'tags.emptyPresets': 'No unused rule presets',
  'tags.presetBadge': 'Rule preset',
  'tags.presetShort': 'Preset',
  'tags.editTagAria': 'Edit tag "{name}"',
  'tags.editTagTitle': 'Edit "{name}"',
  'tags.deleteTagAria': 'Delete tag "{name}"',
  'tags.deleteTagTitle': 'Delete "{name}"',
  'tags.editRules': 'Edit Rules',
  'tags.editRulesTitle': 'This tag comes from auto-tag rule presets. Edit rules in Settings.',
  'tags.createTitle': 'New Tag',
  'tags.createDesc': 'Tags are used to organize and filter posts.',
  'tags.nameLabel': 'Name',
  'tags.namePlaceholder': 'e.g. Tech',
  'tags.colorLabel': 'Color',
  'tags.preview': 'Preview',
  'tags.createFailed': 'Failed to create tag, please retry',
  'tags.editTitle': 'Edit Tag',
  'tags.editDesc': 'Update name or color. All associated posts will be updated.',
  'tags.saveFailed': 'Failed to save tag, please retry',

  // JobsPage
  'jobs.title': 'Download Jobs',
  'jobs.summary': '{all} total, {active} active',
  'jobs.summaryFailed': ' · {failed} failed',
  'jobs.filterAria': 'Filter jobs by status',
  'jobs.tabAll': 'All',
  'jobs.tabActive': 'Active',
  'jobs.tabFailed': 'Failed',
  'jobs.tabDone': 'Done',
  'jobs.statusQueued': 'Queued',
  'jobs.statusRunning': 'Downloading',
  'jobs.statusDone': 'Done',
  'jobs.statusFailed': 'Failed',
  'jobs.emptyAll': 'No jobs yet',
  'jobs.emptyFiltered': 'No jobs match the current filter',
  'jobs.colStatus': 'Status',
  'jobs.colUrl': 'URL',
  'jobs.colStageError': 'Stage / Error',
  'jobs.colTime': 'Time',
  'jobs.colActions': 'Actions',

  // SettingsPage
  'settings.title': 'Settings',
  'settings.subtitle':
    'Manage download concurrency, auto-tag rules, tunnel access, and browser extension auth',
  'settings.collapseAll': 'Collapse All',
  'settings.expandAll': 'Expand All',
  'settings.saveSettings': 'Save Settings',
  'settings.saved': 'Settings saved',
  'settings.saveFailed': 'Failed to save settings, please retry',
  'settings.unsavedChanges': 'You have unsaved changes',
  'settings.downloadTitle': 'Downloads',
  'settings.downloadDesc': 'yt-dlp resolution, concurrency, and X login cookies',
  'settings.concurrencyBadge': 'Concurrency {n}',
  'settings.originalQuality': 'Original quality',
  'settings.cookieConfigured': 'Configured',
  'settings.cookieMissing': 'Not set',
  'settings.cookieBadgeConfigured': 'Cookie Configured',
  'settings.cookieBadgeMissing': 'Cookie Not Set',
  'settings.concurrencyLabel': 'Concurrent downloads',
  'settings.concurrencyHelp': 'Range 1–8, default 2',
  'settings.maxHeightLabel': 'Max height',
  'settings.maxHeightHelp': 'In pixels (px), 0 = keep original resolution',
  'settings.xCookiesLabel': 'X Login Cookies',
  'settings.xCookiesHelpBefore': 'Place Netscape-format cookies in ',
  'settings.xCookiesHelpAfter': ' to fetch content requiring authentication',
  'settings.autoTagTitle': 'Auto-Tagging',
  'settings.autoTagDesc':
    'Automatically assign tags based on keyword rules after download',
  'settings.enabled': 'Enabled',
  'settings.disabled': 'Disabled',
  'settings.categoriesCount': '{count} categories',
  'settings.enableAutoTag': 'Enable auto-tagging',
  'settings.enableAutoTagDesc': 'Automatically tag new posts right after archiving',
  'settings.rulesLabel': 'Tagging Rules (JSON)',
  'settings.formatJson': 'Format JSON',
  'settings.rulesInvalidJsonFormat':
    'Rules are not valid JSON and cannot be formatted',
  'settings.rulesInvalidJson': 'Rules are not valid JSON',
  'settings.rulesMissingCategories':
    'Rules JSON must be an object containing a "categories" field',
  'settings.rulesSaveFailed': 'Failed to save rules',
  'settings.rulesHint':
    'JSON category & keyword rules (must include a "categories" field)',
  'settings.pluginTitle': 'Browser Extension',
  'settings.pluginDesc': 'Save posts directly from X using a dedicated API token',
  'settings.tokenReady': 'Token Ready',
  'settings.tokenNotLoaded': 'Not loaded',
  'settings.extensionDesc':
    'Supports Chrome & Edge. Download ZIP, extract, and load unpacked extension.',
  'settings.downloadPlugin': 'Download Extension',
  'settings.pluginTokenLabel': 'Extension API Token',
  'settings.tokenPrivateHint': 'Keep private — do not share',
  'settings.hideToken': 'Hide Token',
  'settings.showToken': 'Show Token',
  'settings.regenerate': 'Regenerate',
  'settings.pluginTokenNote':
    'Set the extension server URL to this Keptra site address; regenerating immediately invalidates the old token.',
  'settings.tokenCopied': 'Copied extension API token',
  'settings.tokenCopyFailed': 'Copy failed — please select and copy the token manually',
  'settings.tokenRotated': 'Generated new API token; old token is now invalid',
  'settings.tokenRotateFailed': 'Failed to regenerate token',
  'settings.rotateTitle': 'Regenerate extension API token?',
  'settings.rotateDesc':
    'Existing tokens configured in browser extensions and scripts will stop working immediately and must be updated.',
  'settings.rotateConfirm': 'Regenerate',

  // TunnelSettingsCard
  'tunnel.title': 'Tunnel & Mobile Pairing',
  'tunnel.desc':
    'Built-in Cloudflare Tunnel and FRP (frpc) client for instant remote access and automatic LAN/remote mobile switching',
  'tunnel.statusRunning': 'Running',
  'tunnel.statusStarting': 'Connecting…',
  'tunnel.statusError': 'Error',
  'tunnel.statusStopped': 'Stopped',
  'tunnel.stop': 'Stop',
  'tunnel.start': 'Start Tunnel',
  'tunnel.loadingStatus': 'Loading tunnel status…',
  'tunnel.configSaved': 'Tunnel configuration saved',
  'tunnel.configSaveFailed': 'Failed to save tunnel configuration',
  'tunnel.startingToast': 'Starting tunnel…',
  'tunnel.startFailed': 'Failed to start tunnel',
  'tunnel.stoppedToast': 'Tunnel stopped',
  'tunnel.stopFailed': 'Failed to stop tunnel',
  'tunnel.installedToast': 'Installed {provider}',
  'tunnel.installFailed': 'Failed to install {provider}',
  'tunnel.urlCopied': 'Copied public tunnel URL',
  'tunnel.pairCopied':
    "Copied mobile pairing link — paste it in the mobile app's Add Server screen",
  'tunnel.publicUrlLabel': 'Public Tunnel URL',
  'tunnel.waitingEdge': 'Waiting for edge registration…',
  'tunnel.binaryReady': '{provider} ready',
  'tunnel.binaryMissing': '{provider} not found',
  'tunnel.installing': 'Installing…',
  'tunnel.installBinary': 'Install {provider}',
  'tunnel.cfQuick': 'Quick (No Account)',
  'tunnel.cfNamed': 'Named (Token)',
  'tunnel.protocol': 'Protocol',
  'tunnel.cfQuickHintBefore':
    'No Cloudflare account required. Automatically assigns a temporary ',
  'tunnel.cfQuickHintMid': ' HTTPS URL (keeping ',
  'tunnel.cfQuickHintAfter': ' is recommended for stability).',
  'tunnel.cfTokenPlaceholderSaved': 'Saved (leave blank or keep *** unchanged)',
  'tunnel.cfPublicUrlLabel': 'Custom Public Domain (for pairing QR)',
  'tunnel.frpForm': 'Form Config',
  'tunnel.frpToml': 'Custom frpc.toml',
  'tunnel.frpMapBefore': 'Maps local ',
  'tunnel.frpMapAfter': ' to your VPS',
  'tunnel.frpAddrLabel': 'Server Address (serverAddr)',
  'tunnel.frpAddrPlaceholder': 'vps.example.com or public IP',
  'tunnel.frpPortLabel': 'Server Port (serverPort)',
  'tunnel.frpTokenLabel': 'Auth Token (auth.token, optional)',
  'tunnel.frpTokenSaved': 'Saved',
  'tunnel.frpProxyType': 'Proxy Type',
  'tunnel.frpRemotePortLabel': 'Remote Port (remotePort)',
  'tunnel.frpRemotePortPlaceholder': 'e.g. 18765',
  'tunnel.frpDomainLabel': 'Custom Domain (customDomains)',
  'tunnel.frpPublicUrlLabel': 'Public URL (optional, for HTTPS reverse proxy)',
  'tunnel.frpPublicUrlPlaceholder': 'Auto-derived from domain or port if blank',
  'tunnel.frpTomlLabel': 'frpc.toml Configuration',
  'tunnel.frpTomlUrlLabel': 'Public URL (for mobile pairing QR)',
  'tunnel.autoStart': 'Auto-start tunnel with Keptra',
  'tunnel.logs': 'Logs ({count})',
  'tunnel.saveConfig': 'Save Tunnel Config',
  'tunnel.noLogs': 'No tunnel logs yet',
  'tunnel.publicAuthLabel':
    'Require auth for public gallery (recommended with tunnel)',
  'tunnel.publicAuthAria': 'Require authentication for public gallery',
  'tunnel.publicAuthDesc':
    'When enabled, anonymous visitors must sign in or supply an API token; automatically works in the mobile app once paired',
  'tunnel.pairingTitle': 'One-Tap Mobile Pairing',
  'tunnel.pairingSubtitle': 'LAN-first with automatic fallback to remote tunnel',
  'tunnel.qrAlt': 'Keptra mobile pairing QR code',
  'tunnel.generatingQr': 'Generating…',
  'tunnel.includeLan': 'LAN address',
  'tunnel.includeRemote': 'Tunnel URL',
  'tunnel.notStartedSuffix': ' (not started)',
  'tunnel.includeToken': 'Include API Token',
  'tunnel.lanPrefix': 'LAN:',
  'tunnel.tunnelPrefix': 'Tunnel:',
  'tunnel.copiedPairLink': 'Pairing Link Copied',
  'tunnel.copyPairLink': 'Copy Pairing Link',
  'tunnel.pairingHelp':
    'In the mobile app\'s "Add / Edit Server" screen, tap "Paste Pairing Link" to fill all URLs and token automatically.',

  // Public Gallery
  'public.srHeading': 'Keptra Design Inspiration Gallery',
  'public.brandAria': 'Keptra Inspiration Gallery',
  'public.searchAria': 'Search collection',
  'public.searchPlaceholder': 'Search designs, motion, authors…',
  'public.searchTitle': 'Search ({shortcut})',
  'public.random': 'Random pick',
  'public.switchToWall': 'Switch to wall mode',
  'public.switchToGallery': 'Switch to gallery mode',
  'public.wallModeShortcut': 'Wall mode (W)',
  'public.galleryModeShortcut': 'Gallery mode (W)',
  'public.modeGalleryShort': 'Gallery',
  'public.modeWallShort': 'Wall',
  'public.switchedToWall': 'Switched to Wall mode',
  'public.switchedToGallery': 'Switched to Gallery mode',
  'public.openAdmin': 'Open admin console',
  'public.admin': 'Admin',
  'public.mediaFilterAria': 'Filter by media',
  'public.topicFilterAria': 'Filter by topic',
  'public.allTopics': 'All Topics',
  'public.emptyFilteredTitle': 'No matching items',
  'public.emptyTitle': 'No public items yet',
  'public.emptyFilteredDesc': 'Try changing filters or clearing your search query',
  'public.emptyDesc':
    'Posts archived in the admin console will appear here automatically',
  'public.resetFilters': 'Reset Filters',
  'public.loadingMore': 'Loading more items…',
  'public.totalItems': '{count} items',
  'public.backToTop': 'Back to top',
  'public.searchModalPlaceholder': 'Search designs, motion, @handle, or post ID…',
  'public.allMedia': 'All media',
  'public.mediaTypeHeading': 'Media Type',
  'public.topicsHeading': 'Topics',
  'public.recentHeading': 'Recent Additions',
  'public.matchedCount': '{count} matching items',
  'public.searchHint': 'Type keywords to filter gallery live',
  'public.keyboardHint': 'Enter to apply · Esc to close',
} as const

export type TranslationKey = keyof typeof MESSAGES_EN

const MESSAGES_ZH: Record<TranslationKey, string> = {
  // Common
  'common.loading': '加载中…',
  'common.cancel': '取消',
  'common.confirm': '确定',
  'common.save': '保存',
  'common.saving': '保存中…',
  'common.delete': '删除',
  'common.edit': '编辑',
  'common.create': '创建',
  'common.creating': '创建中…',
  'common.close': '关闭',
  'common.closeEsc': '关闭 (Esc)',
  'common.reset': '重置',
  'common.refresh': '刷新',
  'common.retry': '重试',
  'common.open': '打开',
  'common.copy': '复制',
  'common.copied': '已复制',
  'common.view': '查看',
  'common.download': '下载',
  'common.all': '全部',
  'common.or': '或',
  'common.unknownAuthor': '未知作者',
  'common.untagged': '未归类',
  'common.moreActions': '更多操作',
  'common.dismissNotice': '关闭提示',
  'common.switchToLight': '切换到浅色模式',
  'common.switchToDark': '切换到深色模式',
  'common.lightMode': '浅色模式',
  'common.darkMode': '深色模式',
  'common.systemMode': '跟随系统',
  'common.theme': '主题',
  'common.switchLanguage': '切换到英文 (English)',
  'common.langToggleLabel': 'EN',

  // Titles
  'title.admin': 'Keptra · X 推文看板',
  'title.public': 'Keptra · 灵感画廊',

  // Sort
  'sort.added': '最近入库',
  'sort.new': '发布时间 ↓',
  'sort.old': '发布时间 ↑',
  'sort.size': '体积 ↓',
  'sort.duration': '时长 ↓',
  'sort.label': '排序',

  // Relative time
  'time.justNow': '刚刚',
  'time.minutesAgo': '{n} 分钟前',
  'time.hoursAgo': '{n} 小时前',
  'time.daysAgo': '{n} 天前',

  // Errors
  'error.downloadFailed': '下载失败，请重试',
  'error.unsupportedUrl': '暂不支持该链接来源',
  'error.restricted': '内容受限，可能需要配置 X 登录 Cookie',
  'error.networkTimeout': '网络超时或连接失败，请重试',
  'error.deletedOrUnavailable': '推文已删除或不可访问',
  'error.requestFailed': '请求失败 ({status})',
  'error.loadFailed': '加载失败',

  // Media kinds
  'kind.allTypes': '全部类型',
  'kind.videoOnly': '仅视频',
  'kind.imageOnly': '仅图片',
  'kind.textOnly': '仅纯文字',
  'kind.video': '视频',
  'kind.image': '图片',
  'kind.mixed': '图文+视频',
  'kind.gif': '动图',
  'kind.text': '文字',
  'kind.pureText': '纯文字',
  'kind.originalImage': '原图',
  'kind.tallImage': '长图',
  'kind.mediaItemsCount': '{n} 项媒体',
  'kind.imagesCountBadge': '{n} 图',

  // Navigation / Topbar
  'nav.board': '看板',
  'nav.tags': '标签',
  'nav.jobs': '任务',
  'nav.settings': '设置',
  'nav.backToBoard': '返回看板',
  'nav.mainNav': '主导航',
  'nav.searchPlaceholder': '搜索推文、作者或标签…',
  'nav.searchAria': '搜索推文、作者或标签（{shortcut}）',
  'nav.searchAriaPlain': '搜索推文、作者或标签',
  'nav.clearSearch': '清空搜索',
  'nav.addPost': '添加推文',
  'nav.menuAccount': '菜单与账户',
  'nav.refreshData': '刷新数据',
  'nav.openPublicBoard': '打开公开看板',
  'nav.logout': '退出登录',

  // Login
  'login.welcomeTitle': '欢迎回到 Keptra',
  'login.welcomeSubtitle': '输入管理员凭据，整理你的推文灵感库',
  'login.username': '用户名',
  'login.usernamePlaceholder': '请输入用户名',
  'login.password': '密码',
  'login.passwordPlaceholder': '请输入密码',
  'login.showPassword': '显示密码',
  'login.hidePassword': '隐藏密码',
  'login.signingIn': '登录中…',
  'login.enterBoard': '进入看板',
  'login.browsePublic': '浏览公开只读看板',
  'login.footerNote': '会话仅保存在本地 Cookie · 自托管推文归档看板',
  'login.failed': '登录失败，请重试',

  // App / Dashboard
  'app.cannotOpenPost': '无法打开该推文',
  'app.postDeleted': '已删除推文及本地媒体',
  'app.deletePostFailed': '删除推文失败',
  'app.tagDeleted': '已删除标签「{name}」',
  'app.deleteTagFailed': '删除标签失败',
  'app.requeuedDownload': '已加入重新下载队列',
  'app.cannotRequeue': '该链接无法重新入队',
  'app.retryFailed': '重试失败',
  'app.retaggedAll': '已重新归类 {count} 条推文',
  'app.retagAllFailed': '批量重新归类失败',
  'app.refreshFailed': '刷新失败',
  'app.tagCreated': '已创建标签「{name}」',
  'app.tagUpdated': '已更新标签「{name}」',
  'app.presetTagReadOnly': '规则预设标签请在设置中修改',
  'app.jobRetried': '已重新加入下载队列',
  'app.queuedWithRejected': '已加入 {queued} 个任务，跳过 {rejected} 条无效链接',
  'app.queuedJobs': '已加入 {queued} 个下载任务',
  'app.submitJobFailed': '提交任务失败',
  'app.retaggedPost': '已重新归类（{count} 个标签）',
  'app.retagPostFailed': '重新归类失败',
  'app.tagsSaved': '标签已保存',
  'app.noteSaved': '备注已保存',
  'app.saveNoteFailed': '保存备注失败',
  'app.deletePostTitle': '删除这条推文？',
  'app.deletePostDesc': '推文记录及本地媒体文件将被永久删除，无法恢复。',
  'app.confirmDelete': '确定删除',
  'app.deleteTagTitle': '删除标签「{name}」？',
  'app.deleteTagDesc': '仅移除该标签及其推文关联，不会删除推文内容。',

  // BoardPage
  'board.srHeading': '推文归档看板',
  'board.emptyTitle': '还没有推文',
  'board.emptyDesc': '粘贴 X、Threads 或小红书链接开始归档你的视觉灵感库',
  'board.allLoaded': '已加载全部 {count} 条归档',

  // TagFilterBar
  'filter.button': '筛选',
  'filter.mediaType': '媒体类型',
  'filter.viewMode': '视图模式',
  'filter.gridView': '画廊网格',
  'filter.listView': '横向列表',
  'filter.gridViewTitle': '画廊网格视图',
  'filter.listViewTitle': '横向列表视图',
  'filter.retagAll': '全部重新归类',
  'filter.resetAll': '重置所有筛选',
  'filter.tagFilterAria': '标签筛选',

  // AddPostsDialog
  'addPosts.title': '添加推文',
  'addPosts.desc': '粘贴 X、Threads 或小红书链接，每行一个，支持批量导入。',
  'addPosts.urlsLabel': '推文链接',
  'addPosts.validCount': '已识别 {count} 个有效链接',
  'addPosts.invalidCount': '（{count} 条无效格式将被跳过）',
  'addPosts.autoTagLabel': '自动归类标签',
  'addPosts.autoTagDesc': '按设置中的关键词与媒体规则自动生成标签',
  'addPosts.submit': '加入下载队列',

  // PostCard / Detail / Lightbox
  'post.playVideo': '播放视频：{alt}',
  'post.viewImage': '查看图片：{alt}',
  'post.viewWork': '查看作品：{alt}',
  'post.viewDetails': '查看详情',
  'post.detailsShort': '详情',
  'post.downloadMedia': '下载素材',
  'post.downloadOriginal': '下载原素材',
  'post.downloadAllItems': '下载全部 {count} 项',
  'post.downloadItemsShort': '下载 {count} 项',
  'post.openOnX': '在 X 打开',
  'post.openOriginal': '在原站打开',
  'post.openOriginalOnX': '在 X 查看原推文',
  'post.originalPost': '原推文',
  'post.copyLink': '复制链接',
  'post.copyOriginalLink': '复制原推文链接',
  'post.copiedLink': '已复制原推文链接',
  'post.copyLinkFailed': '复制失败，请手动打开链接',
  'post.prevImage': '上一张',
  'post.nextImage': '下一张',
  'post.failedLink': '下载失败的归档链接',
  'post.authorArchive': '{author}的{kind}归档',
  'post.authorKind': '{author}的{kind}',
  'post.authorWork': '{author} 作品',
  'post.downloadFailedBadge': '下载失败',
  'post.cannotParseLink': '无法解析或抓取该链接',
  'post.clickToRetry': '点击查看详情或重试',
  'post.textPostPlaceholder': '（纯文字推文）',
  'post.textInspirationPlaceholder': '（纯文字灵感）',
  'post.detailTitle': '推文详情',
  'post.detailDesc': '推文媒体与元数据',
  'post.noPostSelected': '未选择推文',
  'post.statusFailed': '失败',
  'post.statusProcessing': '处理中',
  'post.addedOn': '入库 {date}',
  'post.mediaLabel': '媒体',
  'post.noMedia': '无媒体文件',
  'post.noteLabel': '备注',
  'post.notePlaceholder': '给这条推文加个备注…',
  'post.retag': '重新归类',
  'post.saveNote': '保存备注',
  'post.noteSynced': '备注已同步',
  'post.retryDownload': '重试下载',
  'post.viewRawLog': '查看原始日志',
  'post.toolbarAria': '详情工具栏',
  'post.previewToolbarAria': '预览工具栏',
  'post.zoomOut': '缩小图片',
  'post.zoomIn': '放大图片',
  'post.zoomReset': '复位图片',
  'post.resetZoomShort': '复位',
  'post.expandPanel': '展开详情',
  'post.collapsePanel': '收起详情',
  'post.expandPanelTitle': '展开详情面板',
  'post.collapsePanelTitle': '收起详情面板',
  'post.prevPost': '上一条推文',
  'post.prevPostTitle': '上一条 (←)',
  'post.nextPost': '下一条推文',
  'post.nextPostTitle': '下一条 (→)',
  'post.prevWork': '上一件作品',
  'post.prevWorkTitle': '上一件 (←)',
  'post.nextWork': '下一件作品',
  'post.nextWorkTitle': '下一件 (→)',
  'post.workDetailAria': '作品详情',
  'post.workDetailContentAria': '作品详情内容',
  'post.workInfoAria': '作品信息',
  'post.viewAllByAuthor': '查看 @{handle} 全部收藏',
  'post.filterByAuthor': '筛选 @{handle} 的全部收藏',
  'post.filterByTag': '按「{tag}」筛选',
  'post.viewAllSuffix': '查看全部',
  'post.archivedItem': '归档收藏',
  'post.viewAllTagsAndText': '查看全部标签与正文 (I)',
  'post.collapse': '收起',
  'post.expandText': '展开全文',
  'post.collapseDetailTitle': '收起详情 (Esc)',
  'post.swipeUpHint': '· 上滑切换',

  // PostTagEditor
  'tagEditor.editTags': '编辑标签',
  'tagEditor.modifyTags': '修改标签',
  'tagEditor.help': '点击标签选择或移除，也可以输入新标签。清空后保存即为未归类。',
  'tagEditor.newTagAria': '新标签名称',
  'tagEditor.newTagPlaceholder': '输入新标签',
  'tagEditor.add': '添加',
  'tagEditor.saveTags': '保存标签',
  'tagEditor.saveFailed': '保存失败，请重试',

  // Media controls
  'media.shelfAria': '多帧切换条',
  'media.viewFrame': '查看第 {n} 帧',
  'media.scrubberAria': '图片帧切换',
  'media.switchToImage': '切换到第 {n} 张',
  'media.play': '播放',
  'media.pause': '暂停',
  'media.mute': '静音',
  'media.unmute': '取消静音',
  'media.fullscreen': '全屏',

  // TagsPage
  'tags.title': '标签',
  'tags.summaryCreated': '已创建 {count} 个标签',
  'tags.summaryPresets': '，另有 {count} 个归类规则预设',
  'tags.summaryUntagged': ' · {count} 条推文未归类',
  'tags.newShort': '新建',
  'tags.newTag': '新建标签',
  'tags.tabAria': '标签分类',
  'tags.tabCreated': '已创建',
  'tags.tabPresets': '规则预设',
  'tags.colTag': '标签',
  'tags.colPosts': '推文数',
  'tags.colActions': '操作',
  'tags.emptyCreated': '还没有已创建的标签',
  'tags.emptyPresets': '暂无未启用的规则预设',
  'tags.presetBadge': '规则预设',
  'tags.presetShort': '预设',
  'tags.editTagAria': '编辑标签「{name}」',
  'tags.editTagTitle': '编辑「{name}」',
  'tags.deleteTagAria': '删除标签「{name}」',
  'tags.deleteTagTitle': '删除「{name}」',
  'tags.editRules': '编辑规则',
  'tags.editRulesTitle': '该标签来自归类规则预设，前往设置修改规则',
  'tags.createTitle': '新建标签',
  'tags.createDesc': '标签用于对推文分类与筛选。',
  'tags.nameLabel': '名称',
  'tags.namePlaceholder': '例如：技术',
  'tags.colorLabel': '颜色',
  'tags.preview': '预览',
  'tags.createFailed': '创建标签失败，请重试',
  'tags.editTitle': '编辑标签',
  'tags.editDesc': '修改名称或颜色，所有关联推文会同步更新。',
  'tags.saveFailed': '保存标签失败，请重试',

  // JobsPage
  'jobs.title': '下载任务',
  'jobs.summary': '共 {all} 个任务，{active} 个进行中',
  'jobs.summaryFailed': ' · {failed} 个失败',
  'jobs.filterAria': '任务状态筛选',
  'jobs.tabAll': '全部',
  'jobs.tabActive': '进行中',
  'jobs.tabFailed': '失败',
  'jobs.tabDone': '已完成',
  'jobs.statusQueued': '排队中',
  'jobs.statusRunning': '下载中',
  'jobs.statusDone': '已完成',
  'jobs.statusFailed': '失败',
  'jobs.emptyAll': '暂无任务',
  'jobs.emptyFiltered': '当前筛选下暂无任务',
  'jobs.colStatus': '状态',
  'jobs.colUrl': '链接',
  'jobs.colStageError': '阶段 / 错误',
  'jobs.colTime': '时间',
  'jobs.colActions': '操作',

  // SettingsPage
  'settings.title': '设置',
  'settings.subtitle': '管理下载并发、自动归类规则、内网穿透与浏览器插件认证',
  'settings.collapseAll': '全部收起',
  'settings.expandAll': '全部展开',
  'settings.saveSettings': '保存设置',
  'settings.saved': '设置已保存',
  'settings.saveFailed': '保存设置失败，请重试',
  'settings.unsavedChanges': '有未保存的更改',
  'settings.downloadTitle': '下载',
  'settings.downloadDesc': 'yt-dlp 抓取分辨率、并发与 X 登录 Cookie 配置',
  'settings.concurrencyBadge': '并发 {n}',
  'settings.originalQuality': '原始画质',
  'settings.cookieConfigured': '已配置',
  'settings.cookieMissing': '未配置',
  'settings.cookieBadgeConfigured': 'Cookie 已配置',
  'settings.cookieBadgeMissing': 'Cookie 未配置',
  'settings.concurrencyLabel': '并发下载数',
  'settings.concurrencyHelp': '范围 1–8，默认 2',
  'settings.maxHeightLabel': '最大高度',
  'settings.maxHeightHelp': '单位像素 px，0 = 保持原始分辨率',
  'settings.xCookiesLabel': 'X 登录 Cookie',
  'settings.xCookiesHelpBefore': '将 Netscape 格式 Cookie 放入 ',
  'settings.xCookiesHelpAfter': '，用于抓取需要登录的内容',
  'settings.autoTagTitle': '自动归类',
  'settings.autoTagDesc': '下载完成后按关键词规则自动为推文生成标签',
  'settings.enabled': '已开启',
  'settings.disabled': '已关闭',
  'settings.categoriesCount': '{count} 个分类',
  'settings.enableAutoTag': '启用自动归类',
  'settings.enableAutoTagDesc': '新推文入库后立即按规则打标签',
  'settings.rulesLabel': '归类规则（JSON）',
  'settings.formatJson': '格式化 JSON',
  'settings.rulesInvalidJsonFormat': '归类规则不是有效的 JSON 格式，无法格式化',
  'settings.rulesInvalidJson': '归类规则不是有效的 JSON 格式',
  'settings.rulesMissingCategories': '规则 JSON 必须是一个包含 categories 的对象',
  'settings.rulesSaveFailed': '保存规则失败',
  'settings.rulesHint': 'JSON 格式的分类与关键词规则（需包含 categories 字段）',
  'settings.pluginTitle': '浏览器插件',
  'settings.pluginDesc': '从 X 页面一键提交推文链接，使用独立 API Token 认证',
  'settings.tokenReady': 'Token 已就绪',
  'settings.tokenNotLoaded': '未加载',
  'settings.extensionDesc':
    '支持 Chrome 与 Edge，下载 ZIP 后解压并加载已解压的扩展程序',
  'settings.downloadPlugin': '下载插件',
  'settings.pluginTokenLabel': '插件 API Token',
  'settings.tokenPrivateHint': '请勿分享给不可信的人',
  'settings.hideToken': '隐藏 Token',
  'settings.showToken': '显示 Token',
  'settings.regenerate': '重新生成',
  'settings.pluginTokenNote':
    '插件服务器地址填写当前 Keptra 站点地址；重新生成会使旧 Token 立即失效。',
  'settings.tokenCopied': '已复制插件 API Token',
  'settings.tokenCopyFailed': '复制失败，请手动选中 Token 复制',
  'settings.tokenRotated': '已生成新的 API Token，旧 Token 已失效',
  'settings.tokenRotateFailed': '重新生成 Token 失败',
  'settings.rotateTitle': '重新生成插件 API Token？',
  'settings.rotateDesc':
    '重新生成后，已安装浏览器插件和脚本中的旧 Token 将立即失效，需要重新配置。',
  'settings.rotateConfirm': '确定重新生成',

  // TunnelSettingsCard
  'tunnel.title': '内网穿透与移动端配对',
  'tunnel.desc':
    '内置 Cloudflare Tunnel 与 FRP（frpc）客户端，一键获得外网访问地址并配对移动端双线路自动切换',
  'tunnel.statusRunning': '运行中',
  'tunnel.statusStarting': '正在连接…',
  'tunnel.statusError': '连接异常',
  'tunnel.statusStopped': '未启动',
  'tunnel.stop': '停止',
  'tunnel.start': '启动穿透',
  'tunnel.loadingStatus': '正在加载穿透状态…',
  'tunnel.configSaved': '穿透配置已保存',
  'tunnel.configSaveFailed': '保存穿透配置失败',
  'tunnel.startingToast': '穿透服务启动中…',
  'tunnel.startFailed': '启动穿透失败',
  'tunnel.stoppedToast': '穿透服务已停止',
  'tunnel.stopFailed': '停止穿透失败',
  'tunnel.installedToast': '已安装 {provider}',
  'tunnel.installFailed': '安装 {provider} 失败',
  'tunnel.urlCopied': '已复制外网穿透地址',
  'tunnel.pairCopied': '已复制移动端配对链接，可在 App 添加服务器页一键导入',
  'tunnel.publicUrlLabel': '外网穿透地址',
  'tunnel.waitingEdge': '等待边缘节点注册完成…',
  'tunnel.binaryReady': '{provider} 已就绪',
  'tunnel.binaryMissing': '未检测到 {provider}',
  'tunnel.installing': '正在下载安装…',
  'tunnel.installBinary': '一键安装 {provider}',
  'tunnel.cfQuick': '临时免账号（Quick）',
  'tunnel.cfNamed': '固定域名（Token）',
  'tunnel.protocol': '传输协议',
  'tunnel.cfQuickHintBefore': '无需 Cloudflare 账号，启动后自动分配临时 ',
  'tunnel.cfQuickHintMid': ' HTTPS 公网地址（推荐保持 ',
  'tunnel.cfQuickHintAfter': ' 协议，国内网络更稳）。',
  'tunnel.cfTokenPlaceholderSaved': '已保存（留空或保持 *** 不变）',
  'tunnel.cfPublicUrlLabel': '自定义公网域名（用于生成配对码）',
  'tunnel.frpForm': '表单配置',
  'tunnel.frpToml': '自定义 frpc.toml',
  'tunnel.frpMapBefore': '将本机 ',
  'tunnel.frpMapAfter': ' 映射到你的 VPS',
  'tunnel.frpAddrLabel': '服务端地址（serverAddr）',
  'tunnel.frpAddrPlaceholder': 'vps.example.com 或公网 IP',
  'tunnel.frpPortLabel': '服务端端口（serverPort）',
  'tunnel.frpTokenLabel': '认证 Token（auth.token，可选）',
  'tunnel.frpTokenSaved': '已保存',
  'tunnel.frpProxyType': '代理类型',
  'tunnel.frpRemotePortLabel': '远程映射端口（remotePort）',
  'tunnel.frpRemotePortPlaceholder': '例如 18765',
  'tunnel.frpDomainLabel': '绑定域名（customDomains）',
  'tunnel.frpPublicUrlLabel': '外网访问地址（可选，反代 HTTPS 时填写）',
  'tunnel.frpPublicUrlPlaceholder': '留空则按域名或端口自动推导',
  'tunnel.frpTomlLabel': 'frpc.toml 配置内容',
  'tunnel.frpTomlUrlLabel': '外网访问地址（用于生成移动端配对码）',
  'tunnel.autoStart': '随 Keptra 服务启动自动开启穿透',
  'tunnel.logs': '日志 ({count})',
  'tunnel.saveConfig': '保存穿透配置',
  'tunnel.noLogs': '暂无穿透运行日志',
  'tunnel.publicAuthLabel': '公开画廊需鉴权（公网穿透建议开启）',
  'tunnel.publicAuthAria': '公开画廊需鉴权',
  'tunnel.publicAuthDesc':
    '开启后匿名访问画廊和媒体需登录或携带 API Token；移动端填入 Token 后自动生效',
  'tunnel.pairingTitle': '移动端一键配对',
  'tunnel.pairingSubtitle': '支持局域网优先、外出自动切穿透双线路',
  'tunnel.qrAlt': 'Keptra 移动端配对二维码',
  'tunnel.generatingQr': '生成中…',
  'tunnel.includeLan': '局域网地址',
  'tunnel.includeRemote': '外网穿透地址',
  'tunnel.notStartedSuffix': '（未启动）',
  'tunnel.includeToken': '携带 API Token',
  'tunnel.lanPrefix': '局域网:',
  'tunnel.tunnelPrefix': '穿透:',
  'tunnel.copiedPairLink': '已复制配对链接',
  'tunnel.copyPairLink': '复制配对链接',
  'tunnel.pairingHelp':
    '在手机端「添加 / 编辑服务器」点击「粘贴配对链接」即可自动填入全部地址与 Token',

  // Public Gallery
  'public.srHeading': 'Keptra 设计灵感画廊',
  'public.brandAria': 'Keptra 灵感画廊',
  'public.searchAria': '搜索藏品',
  'public.searchPlaceholder': '搜索设计、动效、作者…',
  'public.searchTitle': '搜索 ({shortcut})',
  'public.random': '随机灵感',
  'public.switchToWall': '切换纯图模式',
  'public.switchToGallery': '切换画廊模式',
  'public.wallModeShortcut': '纯图模式 (W)',
  'public.galleryModeShortcut': '画廊模式 (W)',
  'public.modeGalleryShort': '画廊',
  'public.modeWallShort': '纯图',
  'public.switchedToWall': '已切换至纯图模式',
  'public.switchedToGallery': '已切换至画廊模式',
  'public.openAdmin': '进入管理台',
  'public.admin': '管理台',
  'public.mediaFilterAria': '媒介筛选',
  'public.topicFilterAria': '主题筛选',
  'public.allTopics': '全部主题',
  'public.emptyFilteredTitle': '没有匹配的收藏',
  'public.emptyTitle': '这里还没有公开的收藏',
  'public.emptyFilteredDesc': '试试切换筛选条件或清空关键词',
  'public.emptyDesc': '在管理台归档推文后会自动展示在这里',
  'public.resetFilters': '重置筛选',
  'public.loadingMore': '正在加载更多收藏…',
  'public.totalItems': '共 {count} 件收藏',
  'public.backToTop': '回到顶部',
  'public.searchModalPlaceholder': '搜索设计、动效、作者 @handle 或推文 ID…',
  'public.allMedia': '全部媒介',
  'public.mediaTypeHeading': '媒介类型',
  'public.topicsHeading': '内容主题',
  'public.recentHeading': '最新收藏',
  'public.matchedCount': '已匹配 {count} 件收藏',
  'public.searchHint': '输入关键词实时筛选画廊',
  'public.keyboardHint': 'Enter 确认 · Esc 关闭',
}

const MESSAGES: Record<Locale, Record<TranslationKey, string>> = {
  en: MESSAGES_EN,
  zh: MESSAGES_ZH,
}

export function getStoredLocale(): Locale {
  if (typeof window === 'undefined') return 'en'
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw === 'zh' ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}

export function tFor(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = MESSAGES[locale] ?? MESSAGES.en
  let text = dict[key] ?? MESSAGES.en[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

export function formatTagName(name: string, locale: Locale = getStoredLocale()): string {
  if (locale === 'zh') return name
  return TAG_NAME_EN[name] ?? name
}

const MEDIA_COUNT_RE = /^(\d+)\s*个媒体文件$/

export function translateJobStage(
  stage?: string | null,
  locale: Locale = getStoredLocale(),
): string {
  const s = (stage ?? '').trim()
  if (!s) return ''
  if (locale === 'zh') return s
  const direct = JOB_STAGE_EN[s]
  if (direct) return direct
  const m = MEDIA_COUNT_RE.exec(s)
  if (m) {
    const n = Number(m[1])
    return `${n} media file${n === 1 ? '' : 's'}`
  }
  return s
}

interface I18nContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
  formatTagName: (name: string) => string
  translateStage: (stage?: string | null) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(getStoredLocale)

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
  }, [locale])

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setLocaleState(e.newValue === 'zh' ? 'zh' : 'en')
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore storage errors */
    }
  }, [])

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: Locale = prev === 'en' ? 'zh' : 'en'
      try {
        window.localStorage.setItem(STORAGE_KEY, next)
      } catch {
        /* ignore storage errors */
      }
      return next
    })
  }, [])

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t: (key, params) => tFor(locale, key, params),
      formatTagName: (name) => formatTagName(name, locale),
      translateStage: (stage) => translateJobStage(stage, locale),
    }),
    [locale, setLocale, toggleLocale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (ctx) return ctx
  const fallbackLocale = getStoredLocale()
  return {
    locale: fallbackLocale,
    setLocale: () => undefined,
    toggleLocale: () => undefined,
    t: (key, params) => tFor(fallbackLocale, key, params),
    formatTagName: (name) => formatTagName(name, fallbackLocale),
    translateStage: (stage) => translateJobStage(stage, fallbackLocale),
  }
}
