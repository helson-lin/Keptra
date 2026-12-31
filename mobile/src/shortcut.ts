import { extractHostLabel, normalizeBaseUrl } from './api';
import { extractTweetUrls } from './format';
import type { ServerProfile } from './types';

export const SHORTCUT_CLIPBOARD_URL = 'keptra://ingest';
export const SHORTCUT_SHARE_URL_PREFIX = 'keptra://ingest?text=';
export const SHORTCUT_XCALLBACK_URL_PREFIX =
  'keptra://x-callback-url/ingest?text=';

export type ShortcutIngestSource = 'url' | 'clipboard';
export type ShortcutTargetTab = 'ingest' | 'feed' | 'stay';

export interface ParsedShortcutIngest {
  source: ShortcutIngestSource;
  urls: string[];
  rawText: string;
  autoTag: boolean;
  autoSubmit: boolean;
  serverHint?: string;
  tab: ShortcutTargetTab;
  xSuccess?: string;
  xError?: string;
}

export interface ShortcutIngestRequest extends ParsedShortcutIngest {
  id: number;
  rawDeepLink: string;
}

const KEPTRA_SCHEME_RE = /^keptra:\/\//i;
const SAFE_CALLBACK_RE = /^shortcuts(?:-production)?:\/\//i;
const ALLOWED_ACTIONS = new Set([
  'ingest',
  'import',
  'add',
  'save',
  'download',
  'shortcut',
  'share',
  'clipboard',
]);
const PAYLOAD_KEYS = new Set(['url', 'urls', 'text', 'input', 'q']);

// Only split `&` when the following segment starts with a known Keptra key
// matching its expected value constraints, so unencoded Xiaohongshu parameters
// like `&xsec_source=pc_feed` and `&source=webshare` remain intact.
const KNOWN_PARAM_RE =
  /(?:^|&)(?:(url|urls|text|input|q|server|x-source|x-success|x-error|x-cancel)=|(autoTag|auto_tag|autoSubmit|auto|clipboard)=(?=(?:0|1|true|false|yes|no|on|off)(?:&|$))|(source)=(?=(?:clipboard|clip|url|text|share)(?:&|$))|(tab|open)=(?=(?:ingest|feed|stay)(?:&|$)))/gi;

/**
 * Decode percent-encoded UTF-8 sequences without failing on stray `%` chars
 * (e.g. "50%折扣" in unencoded share captions) and without turning `+` into space.
 */
export function safeDecodeURIComponent(value: string): string {
  if (!value.includes('%')) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value.replace(/((?:%[0-9A-Fa-f]{2})+)/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    });
  }
}

/**
 * Only allow returning to Apple Shortcuts via `shortcuts://` / `shortcuts-production://`.
 */
export function isSafeShortcutCallbackUrl(
  raw?: string | null,
): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || !SAFE_CALLBACK_RE.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Append encoded query parameters to a validated callback URL.
 */
export function buildShortcutCallbackUrl(
  baseUrl: string,
  params: Record<string, string | number | undefined>,
): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  if (parts.length === 0) return baseUrl;
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}${parts.join('&')}`;
}

function parseBoolParam(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return fallback;
}

function parseQueryParams(queryString: string): Array<[string, string]> {
  if (!queryString) return [];
  const matches: Array<{
    start: number;
    valueStart: number;
    key: string;
  }> = [];

  KNOWN_PARAM_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = KNOWN_PARAM_RE.exec(queryString)) !== null) {
    const key = (m[1] || m[2] || m[3] || m[4] || '').toLowerCase();
    matches.push({
      start: m.index,
      valueStart: m.index + m[0].length,
      key,
    });
  }

  if (matches.length === 0) {
    return [['text', queryString]];
  }

  const out: Array<[string, string]> = [];
  if (matches[0].start > 0) {
    out.push(['text', queryString.slice(0, matches[0].start)]);
  }
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const end = i + 1 < matches.length ? matches[i + 1].start : queryString.length;
    out.push([cur.key, queryString.slice(cur.valueStart, end)]);
  }
  return out;
}

/**
 * Parse a `keptra://ingest...` (or alias / x-callback-url) deep link without
 * relying on `new URL()`, preserving unencoded `#hashtags` and foreign `&` params.
 */
export function parseShortcutIngestUrl(
  rawUrl: string | null | undefined,
): ParsedShortcutIngest | null {
  const input = (rawUrl ?? '').trim();
  if (!input || !KEPTRA_SCHEME_RE.test(input)) return null;

  const rest = input.replace(KEPTRA_SCHEME_RE, '');
  const qIdx = rest.indexOf('?');
  const head = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
  const queryString = qIdx >= 0 ? rest.slice(qIdx + 1) : '';

  const slashIdx = head.indexOf('/');
  const firstSeg = (slashIdx >= 0 ? head.slice(0, slashIdx) : head).toLowerCase();
  const afterFirst = slashIdx >= 0 ? head.slice(slashIdx + 1) : '';

  let action = firstSeg;
  let pathPayload = afterFirst;
  if (firstSeg === 'x-callback-url') {
    const subSlash = afterFirst.indexOf('/');
    action = (
      subSlash >= 0 ? afterFirst.slice(0, subSlash) : afterFirst
    ).toLowerCase();
    pathPayload = subSlash >= 0 ? afterFirst.slice(subSlash + 1) : '';
  }

  if (!ALLOWED_ACTIONS.has(action)) {
    return null;
  }

  const rawParts: string[] = [];
  const decodedPath = safeDecodeURIComponent(pathPayload).trim();
  if (decodedPath) {
    rawParts.push(decodedPath);
  }

  let autoTag = true;
  let autoSubmit = true;
  let serverHint: string | undefined;
  let tab: ShortcutTargetTab = 'ingest';
  let sourceParam: string | undefined;
  let clipboardFlag = false;
  let xSuccess: string | undefined;
  let xError: string | undefined;

  for (const [key, rawVal] of parseQueryParams(queryString)) {
    const val = safeDecodeURIComponent(rawVal);
    if (PAYLOAD_KEYS.has(key)) {
      if (val.trim()) rawParts.push(val.trim());
    } else if (key === 'autotag' || key === 'auto_tag') {
      autoTag = parseBoolParam(val, true);
    } else if (key === 'autosubmit' || key === 'auto') {
      autoSubmit = parseBoolParam(val, true);
    } else if (key === 'clipboard') {
      clipboardFlag = parseBoolParam(val, false);
    } else if (key === 'source') {
      sourceParam = val.trim().toLowerCase();
    } else if (key === 'tab' || key === 'open') {
      const normalized = val.trim().toLowerCase();
      if (normalized === 'ingest' || normalized === 'feed' || normalized === 'stay') {
        tab = normalized;
      }
    } else if (key === 'server') {
      const trimmed = val.trim();
      if (trimmed) serverHint = trimmed;
    } else if (key === 'x-success') {
      xSuccess = isSafeShortcutCallbackUrl(val);
    } else if (key === 'x-error') {
      xError = isSafeShortcutCallbackUrl(val);
    }
  }

  const rawText = rawParts.join('\n').trim();
  const explicitClipboard =
    action === 'clipboard' ||
    sourceParam === 'clipboard' ||
    sourceParam === 'clip' ||
    clipboardFlag;

  const isClipboard = !rawText || (explicitClipboard && !rawText);
  const source: ShortcutIngestSource = isClipboard ? 'clipboard' : 'url';
  const urls = isClipboard ? [] : extractTweetUrls(rawText);

  return {
    source,
    urls,
    rawText,
    autoTag,
    autoSubmit,
    ...(serverHint ? { serverHint } : {}),
    tab,
    ...(xSuccess ? { xSuccess } : {}),
    ...(xError ? { xError } : {}),
  };
}

/**
 * Resolve a server hint against ID, name, LAN host, or tunnel host (case-insensitive).
 */
export function findMatchingServer(
  servers: ServerProfile[],
  serverHint?: string,
): ServerProfile | null {
  const hint = (serverHint ?? '').trim().toLowerCase();
  if (!hint) return null;
  for (const srv of servers) {
    if (srv.id.toLowerCase() === hint) return srv;
    if (srv.name.trim().toLowerCase() === hint) return srv;
    if (extractHostLabel(srv.baseUrl).toLowerCase() === hint) return srv;
    if (srv.remoteUrl && extractHostLabel(srv.remoteUrl).toLowerCase() === hint) {
      return srv;
    }
  }
  return null;
}

/**
 * Build the HTTP API download endpoint for background silent Shortcuts.
 * Prefers the tunnel URL when configured so Shortcuts keep working off LAN.
 */
export function buildShortcutApiEndpoint(
  server: ServerProfile,
  activeBaseUrl?: string,
): string {
  const base = normalizeBaseUrl(
    server.remoteUrl || activeBaseUrl || server.baseUrl,
  );
  return `${base}/api/download`;
}
