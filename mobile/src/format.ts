import { getCurrentLocale, tFor } from './i18n';
import type { Locale, MediaItem, Post, SortKey } from './types';

export const SYSTEM_TAGS = new Set([
  '英文',
  '中文',
  '日文',
  '图片',
  '视频',
  '短视频',
  '长视频',
  '纯文字',
  '1080P',
  '4K',
  '2K',
  '720P',
]);

export const DEFAULT_SORT: SortKey = 'added';

export function getSortOptions(
  locale: Locale = getCurrentLocale(),
  options: { includeColor?: boolean } = {},
): { value: SortKey; label: string }[] {
  const base: { value: SortKey; label: string }[] = [
    { value: 'added', label: tFor(locale, 'sort.added') },
    { value: 'new', label: tFor(locale, 'sort.new') },
    { value: 'old', label: tFor(locale, 'sort.old') },
    { value: 'size', label: tFor(locale, 'sort.size') },
    { value: 'duration', label: tFor(locale, 'sort.duration') },
  ];
  if (options.includeColor) {
    return [{ value: 'color', label: tFor(locale, 'sort.color') }, ...base];
  }
  return base;
}

export const SORT_OPTIONS: { value: SortKey; label: string }[] =
  getSortOptions('en');

export function isVideoMedia(
  item?: { kind?: string | null; mime?: string | null } | null,
): boolean {
  if (!item) return false;
  return (
    item.kind === 'video' ||
    (item.kind === 'gif' && Boolean(item.mime?.startsWith('video/')))
  );
}

export function isThreadsPost(
  post?: { id?: string | null; url?: string | null; source?: string | null } | null,
): boolean {
  if (!post) return false;
  if (post.source === 'threads') return true;
  if (post.id?.startsWith('threads_')) return true;
  if (post.url) {
    try {
      const host = new URL(post.url).hostname;
      if (/(?:^|\.)threads\.(?:net|com)$/i.test(host)) return true;
    } catch {
      /* ignore invalid URL */
    }
  }
  return false;
}

export function isXhsPost(
  post?: { id?: string | null; url?: string | null; source?: string | null } | null,
): boolean {
  if (!post) return false;
  if (post.source === 'xiaohongshu') return true;
  if (post.id?.startsWith('xhs_')) return true;
  if (post.url) {
    try {
      const host = new URL(post.url).hostname;
      if (/(?:^|\.)(?:xiaohongshu|xhslink)\.com$/i.test(host)) return true;
    } catch {
      /* ignore invalid URL */
    }
  }
  return false;
}

export function sortMedia(post: Post): MediaItem[] {
  return post.media?.length
    ? [...post.media].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : [...(post.videos ?? []), ...(post.images ?? [])];
}

const TWEET_URL_RE =
  /^https?:\/\/(?:(?:www|mobile)\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com|fixupx\.com)\/(?:i\/web|[^/?#\s]+)\/status(?:es)?\/\d+(?:[/?#][^\s]*)?$/i;

const TWEET_URL_GLOBAL_RE =
  /https?:\/\/(?:(?:www|mobile)\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com|fixupx\.com)\/(?:i\/web|([^/?#\s]+))\/status(?:es)?\/(\d+)(?:[/?#][^\s]*)?/gi;

const THREADS_URL_RE =
  /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/(?:@[A-Za-z0-9._]+\/post|t|share)\/[A-Za-z0-9_-]+(?:\/(?:media)?)?(?:[/?#][^\s]*)?$/i;

const THREADS_URL_GLOBAL_RE =
  /https?:\/\/(?:www\.)?threads\.(?:net|com)\/(?:@([A-Za-z0-9._]+)\/post|(t|share))\/([A-Za-z0-9_-]+)(?:\/(?:media)?)?(?:[/?#][^\s]*)?/gi;

const XHS_NOTE_RE =
  /^https?:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/[0-9a-f]{24}(?:[/?#][^\s]*)?$/i;

const XHS_NOTE_GLOBAL_RE =
  /https?:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/([0-9a-f]{24})(?:\?[^\s,，。；;！!#"'<>()（）【】\[\]]*)?/gi;

const XHS_SHORT_RE =
  /^https?:\/\/(?:www\.)?xhslink\.com\/(?:[A-Za-z0-9]+\/)?[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/i;

const XHS_SHORT_GLOBAL_RE =
  /https?:\/\/(?:www\.)?xhslink\.com\/((?:[A-Za-z0-9]+\/)?([A-Za-z0-9_-]+))/gi;

export function isValidTweetUrl(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^\d{10,25}$/.test(s)) return true;
  return (
    TWEET_URL_RE.test(s) ||
    THREADS_URL_RE.test(s) ||
    XHS_NOTE_RE.test(s) ||
    XHS_SHORT_RE.test(s)
  );
}

/**
 * Extract normalized X, Threads, and Xiaohongshu URLs from raw text,
 * share captions, or multi-line paste (also accepts raw numeric tweet IDs).
 */
export function extractTweetUrls(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const text = raw.trim();
  if (!text) return out;

  for (const m of text.matchAll(TWEET_URL_GLOBAL_RE)) {
    const handle = m[1] || 'i';
    const id = m[2];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(`https://x.com/${handle}/status/${id}`);
  }

  for (const m of text.matchAll(THREADS_URL_GLOBAL_RE)) {
    const handle = m[1];
    const shortKind = m[2]?.toLowerCase();
    const code = m[3];
    const key = shortKind === 'share' ? `threads_share_${code}` : `threads_${code}`;
    if (!code || seen.has(key)) continue;
    seen.add(key);
    out.push(
      handle
        ? `https://www.threads.com/@${handle}/post/${code}`
        : `https://www.threads.com/${shortKind || 't'}/${code}`,
    );
  }

  for (const m of text.matchAll(XHS_NOTE_GLOBAL_RE)) {
    const noteId = m[1].toLowerCase();
    const key = `xhs_${noteId}`;
    if (!noteId || seen.has(key)) continue;
    seen.add(key);
    const full = m[0].replace(/^http:\/\//i, 'https://');
    out.push(full);
  }

  for (const m of text.matchAll(XHS_SHORT_GLOBAL_RE)) {
    const relPath = m[1];
    const token = m[2];
    const key = `xhs_share_${token}`;
    if (!token || seen.has(key)) continue;
    seen.add(key);
    out.push(`https://xhslink.com/${relPath}`);
  }

  // Fallback for plain numeric tweet IDs on separate lines/commas
  const tokens = text
    .replace(/,/g, '\n')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const token of tokens) {
    if (/^\d{10,25}$/.test(token) && !seen.has(token)) {
      seen.add(token);
      out.push(`https://x.com/i/status/${token}`);
    }
  }

  return out;
}

export function shortJobUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const m = /^\/([^/]+)\/status(?:es)?\/(\d+)/.exec(parsed.pathname);
    if (m && /(?:^|\.)(?:x|twitter)\.com$/i.test(parsed.hostname)) {
      const handle = m[1] === 'i' ? 'x.com' : `@${m[1]}`;
      return `${handle} / status/${m[2]}`;
    }
    if (/(?:^|\.)threads\.(?:net|com)$/i.test(parsed.hostname)) {
      const thUser = /^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)/.exec(
        parsed.pathname,
      );
      if (thUser) return `@${thUser[1]} / post/${thUser[2]}`;
      const thShort = /^\/(t|share)\/([A-Za-z0-9_-]+)/.exec(parsed.pathname);
      if (thShort) return `threads.com / ${thShort[1]}/${thShort[2]}`;
    }
    if (/(?:^|\.)xiaohongshu\.com$/i.test(parsed.hostname)) {
      const xhsNote = /^\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/([0-9a-f]{24})/i.exec(
        parsed.pathname,
      );
      if (xhsNote) return `xiaohongshu / ${xhsNote[1].slice(0, 8)}…`;
    }
    if (/(?:^|\.)xhslink\.com$/i.test(parsed.hostname)) {
      const xhsShort = /^\/(?:[A-Za-z0-9]+\/)?([A-Za-z0-9_-]+)/.exec(parsed.pathname);
      if (xhsShort) return `xhslink.com / ${xhsShort[1]}`;
    }
    return `${parsed.host}${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
  } catch {
    return url;
  }
}

export function parseJobMeta(
  url: string,
  locale: Locale = getCurrentLocale(),
): {
  author: string | null;
  shortId: string | null;
  fallback: string;
} {
  try {
    const parsed = new URL(url);
    const m = /^\/([^/]+)\/status(?:es)?\/(\d+)/.exec(parsed.pathname);
    if (
      m &&
      /(?:^|\.)(?:x|twitter|fxtwitter|vxtwitter|fixupx)\.com$/i.test(
        parsed.hostname,
      )
    ) {
      const author = m[1] === 'i' ? null : `@${m[1]}`;
      const id = m[2];
      const shortId = id.length > 6 ? `#${id.slice(-6)}` : `#${id}`;
      return {
        author,
        shortId,
        fallback: author
          ? `${author} ${shortId}`
          : tFor(locale, 'format.postFallback', { shortId }),
      };
    }
    if (/(?:^|\.)threads\.(?:net|com)$/i.test(parsed.hostname)) {
      const thUser = /^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)/.exec(
        parsed.pathname,
      );
      const thShort = /^\/(?:t|share)\/([A-Za-z0-9_-]+)/.exec(parsed.pathname);
      const code = thUser ? thUser[2] : thShort ? thShort[1] : null;
      if (code) {
        const author = thUser ? `@${thUser[1]}` : null;
        const shortId = code.length > 6 ? `#${code.slice(-6)}` : `#${code}`;
        return {
          author,
          shortId,
          fallback: author
            ? `${author} ${shortId}`
            : tFor(locale, 'format.postFallback', { shortId }),
        };
      }
    }
    if (/(?:^|\.)xiaohongshu\.com$/i.test(parsed.hostname)) {
      const xhsNote = /^\/(?:explore|discovery\/item|user\/profile\/[A-Za-z0-9]+)\/([0-9a-f]{24})/i.exec(
        parsed.pathname,
      );
      if (xhsNote) {
        const shortId = `#${xhsNote[1].slice(-6)}`;
        return {
          author: null,
          shortId,
          fallback: `xiaohongshu ${shortId}`,
        };
      }
    }
    if (/(?:^|\.)xhslink\.com$/i.test(parsed.hostname)) {
      const xhsShort = /^\/(?:[A-Za-z0-9]+\/)?([A-Za-z0-9_-]+)/.exec(parsed.pathname);
      if (xhsShort) {
        const code = xhsShort[1];
        const shortId = code.length > 6 ? `#${code.slice(-6)}` : `#${code}`;
        return {
          author: null,
          shortId,
          fallback: `xhslink ${shortId}`,
        };
      }
    }
    const clean = `${parsed.host}${parsed.pathname}${parsed.search}`.replace(
      /\/$/,
      '',
    );
    return { author: null, shortId: null, fallback: clean || url };
  } catch {
    return { author: null, shortId: null, fallback: url };
  }
}

export function formatSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const digits = value >= 100 || i === 0 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[i]}`;
}

export function formatCount(n?: number | null): string {
  if (n === null || n === undefined) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return '';
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}/${mo}/${da}`;
}

export function formatCompactDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() === new Date().getFullYear()) {
    return `${mo}/${da}`;
  }
  return `${d.getFullYear()}/${mo}/${da}`;
}

export function timeAgo(
  iso?: string | null,
  locale: Locale = getCurrentLocale(),
): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60000);
  if (min < 1) return tFor(locale, 'time.justNow');
  if (min < 60) return tFor(locale, 'time.minutesAgo', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return tFor(locale, 'time.hoursAgo', { n: h });
  const d = Math.floor(h / 24);
  if (d < 30) return tFor(locale, 'time.daysAgo', { n: d });
  return formatDate(iso);
}

export function humanizeError(
  raw?: string | null,
  locale: Locale = getCurrentLocale(),
): string {
  const detail = (raw ?? '').trim();
  if (!detail) return tFor(locale, 'error.downloadFailed');
  if (/unsupported url/i.test(detail)) {
    return tFor(locale, 'error.unsupportedUrl');
  }
  if (/private|protected|login|cookie|nsfw|age[- ]restricted/i.test(detail)) {
    return tFor(locale, 'error.restrictedContent');
  }
  if (/timeout|timed out|connection|network|urlopen|ssl/i.test(detail)) {
    return tFor(locale, 'error.networkTimeout');
  }
  if (/404|deleted|not found|suspended|no status found/i.test(detail)) {
    return tFor(locale, 'error.postUnavailable');
  }
  const firstLine = detail.split(/\r?\n/)[0].trim();
  return firstLine.length > 80 ? `${firstLine.slice(0, 78)}…` : firstLine;
}

export function getMetaParts(
  post: Post,
  media: MediaItem[],
  currentMedia: MediaItem | null,
  locale: Locale = getCurrentLocale(),
): string[] {
  const specText = (() => {
    if (currentMedia?.width && currentMedia?.height) {
      return `${currentMedia.width} × ${currentMedia.height}`;
    }
    if (post.width && post.height) {
      return `${post.width} × ${post.height}`;
    }
    if (media.length > 1) {
      return tFor(locale, 'meta.mediaCount', { count: media.length });
    }
    if (post.media_kind === 'video') return tFor(locale, 'meta.video');
    if (post.media_kind === 'image') return tFor(locale, 'meta.image');
    return tFor(locale, 'meta.textOnly');
  })();

  const sizeParts: string[] = [];
  const sz = post.total_size ?? post.size_bytes ?? 0;
  if (sz > 0) sizeParts.push(formatSize(sz));
  if (post.duration) sizeParts.push(formatDuration(post.duration));
  const sizeDurationText = sizeParts.join(' · ');

  return [
    specText,
    sizeDurationText || null,
    post.created_at ? formatDate(post.created_at) : null,
  ].filter((v): v is string => Boolean(v));
}
