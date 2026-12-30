import { tCurrent } from './i18n';
import type {
  ActiveRouteKind,
  ConnectionTestResult,
  Filters,
  Job,
  MediaItem,
  Post,
  PostsPage,
  ServerProfile,
  Tag,
} from './types';

const ROUTE_CACHE_TTL_MS = 60_000;
const LAN_PROBE_TIMEOUT_MS = 1200;
const REMOTE_PROBE_TIMEOUT_MS = 4500;
const LAN_FAILOVER_REQUEST_TIMEOUT_MS = 3000;
const LAN_FAILOVER_POST_TIMEOUT_MS = 5000;
const REMOTE_FALLBACK_LAN_TIMEOUT_MS = 1500;
const LAN_RECOVERY_COOLDOWN_MS = 15_000;
const MEDIA_FAILOVER_COOLDOWN_MS = 4_000;

type RouteEntry = { url: string; route: ActiveRouteKind; at: number };
type RouteChangeEvent = {
  url: string;
  route: ActiveRouteKind;
  prevUrl?: string;
  prevRoute?: ActiveRouteKind;
};
type RouteListener = (event: RouteChangeEvent) => void;

const routeCache = new Map<string, RouteEntry>();
const routeEpochs = new Map<string, number>();
const inflightProbes = new Map<
  string,
  Promise<{ url: string; route: ActiveRouteKind }>
>();
const inflightRecovery = new Map<string, Promise<void>>();
const lastLanRecoveryAt = new Map<string, number>();
const mediaFailoverAt = new Map<string, number>();
const routeListeners = new Map<string, Set<RouteListener>>();

let activeMediaErrorHandler: ((uri: string) => void) | null = null;

class HttpStatusError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

function getRouteEpoch(serverId: string): number {
  return routeEpochs.get(serverId) ?? 0;
}

function setRoute(
  serverId: string,
  url: string,
  route: ActiveRouteKind,
  expectedEpoch?: number,
): void {
  if (expectedEpoch !== undefined && getRouteEpoch(serverId) !== expectedEpoch) {
    return;
  }
  const prev = routeCache.get(serverId);
  routeCache.set(serverId, { url, route, at: Date.now() });
  if (prev && prev.url === url && prev.route === route) return;
  const listeners = routeListeners.get(serverId);
  if (!listeners || listeners.size === 0) return;
  const event: RouteChangeEvent = {
    url,
    route,
    prevUrl: prev?.url,
    prevRoute: prev?.route,
  };
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      /* isolate listener errors */
    }
  }
}

function touchRoute(serverId: string, url: string, route: ActiveRouteKind): void {
  const existing = routeCache.get(serverId);
  if (existing && existing.url === url && existing.route === route) {
    routeCache.set(serverId, { url, route, at: Date.now() });
  } else {
    setRoute(serverId, url, route);
  }
}

export function subscribeRouteChange(
  serverId: string,
  listener: RouteListener,
): () => void {
  let set = routeListeners.get(serverId);
  if (!set) {
    set = new Set();
    routeListeners.set(serverId, set);
  }
  set.add(listener);
  return () => {
    const cur = routeListeners.get(serverId);
    if (!cur) return;
    cur.delete(listener);
    if (cur.size === 0) routeListeners.delete(serverId);
  };
}

export function setActiveMediaErrorHandler(
  handler: ((uri: string) => void) | null,
): void {
  activeMediaErrorHandler = handler;
}

export function notifyMediaLoadError(uri: string): void {
  if (!uri || !activeMediaErrorHandler) return;
  activeMediaErrorHandler(uri);
}

export function getCachedRoute(
  server: ServerProfile,
): { url: string; route: ActiveRouteKind } | null {
  const lanUrl = normalizeBaseUrl(server.baseUrl);
  const remoteUrl = server.remoteUrl ? normalizeBaseUrl(server.remoteUrl) : '';
  const cached = routeCache.get(server.id);
  if (!cached) return null;
  if (cached.url === lanUrl || (remoteUrl && cached.url === remoteUrl)) {
    return { url: cached.url, route: cached.route };
  }
  return null;
}

export function invalidateRouteCache(serverId?: string): void {
  if (serverId) {
    routeEpochs.set(serverId, getRouteEpoch(serverId) + 1);
    routeCache.delete(serverId);
    inflightProbes.delete(serverId);
    inflightRecovery.delete(serverId);
    lastLanRecoveryAt.delete(serverId);
    mediaFailoverAt.delete(serverId);
  } else {
    for (const id of routeCache.keys()) {
      routeEpochs.set(id, getRouteEpoch(id) + 1);
    }
    routeCache.clear();
    inflightProbes.clear();
    inflightRecovery.clear();
    lastLanRecoveryAt.clear();
    mediaFailoverAt.clear();
  }
}

function getDualUrls(server: ServerProfile): { lanUrl: string; remoteUrl: string } {
  const lanUrl = normalizeBaseUrl(server.baseUrl);
  const rawRemote = server.remoteUrl ? normalizeBaseUrl(server.remoteUrl) : '';
  const remoteUrl = rawRemote && rawRemote !== lanUrl ? rawRemote : '';
  return { lanUrl, remoteUrl };
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

const GATEWAY_STATUSES = new Set([502, 503, 504, 521, 522, 523, 524, 530]);
const NETWORK_ERR_RE =
  /network request failed|failed to fetch|fetch failed|econn|enet|ehost|enotfound|socket|timeout|timed out|aborted/i;

export function isSwitchableRouteError(err: unknown): boolean {
  if (err instanceof HttpStatusError) {
    return GATEWAY_STATUSES.has(err.status);
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TypeError') return true;
    if (NETWORK_ERR_RE.test(err.message)) return true;
  }
  return false;
}

export function rewriteServerMediaUrl(
  url: string | null | undefined,
  server: ServerProfile,
  targetBaseUrl: string,
): string | null | undefined {
  if (!url) return url;
  const target = normalizeBaseUrl(targetBaseUrl);
  if (!target) return url;
  const { lanUrl, remoteUrl } = getDualUrls(server);
  const origins = [lanUrl, remoteUrl].filter(Boolean);
  for (const origin of origins) {
    if (origin === target) continue;
    if (url.startsWith(`${origin}/`) || url === origin) {
      return `${target}${url.slice(origin.length)}`;
    }
  }
  return url;
}

export function rewritePostMediaUrls(
  post: Post,
  server: ServerProfile,
  targetBaseUrl: string,
): Post {
  const fixUrl = (u: string | null | undefined) =>
    rewriteServerMediaUrl(u, server, targetBaseUrl) ?? null;
  const fixList = (items?: MediaItem[]) =>
    items?.map((item) => ({
      ...item,
      url: rewriteServerMediaUrl(item.url, server, targetBaseUrl) ?? '',
    }));

  const nextAvatar = fixUrl(post.author_avatar);
  const nextPoster = fixUrl(post.poster_url);
  const nextMedia = fixList(post.media) ?? [];
  const nextVideos = fixList(post.videos);
  const nextImages = fixList(post.images);

  const sameMedia =
    nextMedia.length === (post.media?.length ?? 0) &&
    nextMedia.every((m, i) => m.url === post.media?.[i]?.url);
  const sameVideos =
    nextVideos?.length === post.videos?.length &&
    (nextVideos?.every((m, i) => m.url === post.videos?.[i]?.url) ?? true);
  const sameImages =
    nextImages?.length === post.images?.length &&
    (nextImages?.every((m, i) => m.url === post.images?.[i]?.url) ?? true);

  if (
    nextAvatar === post.author_avatar &&
    nextPoster === post.poster_url &&
    sameMedia &&
    sameVideos &&
    sameImages
  ) {
    return post;
  }

  return {
    ...post,
    author_avatar: nextAvatar,
    poster_url: nextPoster,
    media: nextMedia,
    videos: nextVideos,
    images: nextImages,
  };
}

async function probeHealth(
  baseUrl: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/healthz`,
      {},
      timeoutMs,
      externalSignal,
    );
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean };
    return Boolean(body?.ok);
  } catch {
    return false;
  }
}

function scheduleLanRecovery(server: ServerProfile, force = false): void {
  const { lanUrl, remoteUrl } = getDualUrls(server);
  if (!remoteUrl) return;
  if (inflightRecovery.has(server.id)) return;
  const now = Date.now();
  const lastAt = lastLanRecoveryAt.get(server.id) ?? 0;
  if (!force && now - lastAt < LAN_RECOVERY_COOLDOWN_MS) return;
  lastLanRecoveryAt.set(server.id, now);
  const epoch = getRouteEpoch(server.id);

  const task = (async () => {
    const lanOk = await probeHealth(lanUrl, LAN_PROBE_TIMEOUT_MS);
    if (lanOk) {
      setRoute(server.id, lanUrl, 'lan', epoch);
    }
  })().finally(() => {
    if (inflightRecovery.get(server.id) === task) {
      inflightRecovery.delete(server.id);
    }
  });
  inflightRecovery.set(server.id, task);
}

/**
 * Check route health on foreground resume without blocking the UI:
 * - On LAN: if LAN dropped (e.g. WiFi toggled off), probe tunnel and switch.
 * - On remote: if back on home WiFi, quietly promote back to LAN.
 */
export async function checkRouteOnResume(server: ServerProfile): Promise<void> {
  const { lanUrl, remoteUrl } = getDualUrls(server);
  if (!remoteUrl) return;
  const cached = getCachedRoute(server);
  const epoch = getRouteEpoch(server.id);

  if (!cached || cached.route === 'lan') {
    const lanOk = await probeHealth(lanUrl, LAN_PROBE_TIMEOUT_MS);
    if (lanOk) {
      touchRoute(server.id, lanUrl, 'lan');
      return;
    }
    const remoteOk = await probeHealth(remoteUrl, REMOTE_PROBE_TIMEOUT_MS);
    if (remoteOk) {
      setRoute(server.id, remoteUrl, 'remote', epoch);
    }
    return;
  }

  // Currently on remote — check if LAN is reachable again.
  lastLanRecoveryAt.set(server.id, Date.now());
  const lanOk = await probeHealth(lanUrl, LAN_PROBE_TIMEOUT_MS);
  if (lanOk) {
    setRoute(server.id, lanUrl, 'lan', epoch);
  }
}

/**
 * Triggered when a media asset on the LAN origin fails to load.
 * Confirms LAN is actually down before switching to the tunnel so a single
 * 404/corrupt image never causes route flapping.
 */
export async function reportMediaLoadError(
  server: ServerProfile,
  failedUrl: string,
): Promise<boolean> {
  const { lanUrl, remoteUrl } = getDualUrls(server);
  if (!remoteUrl) return false;
  if (!failedUrl || (!failedUrl.startsWith(`${lanUrl}/`) && failedUrl !== lanUrl)) {
    return false;
  }
  const now = Date.now();
  const lastAt = mediaFailoverAt.get(server.id) ?? 0;
  if (now - lastAt < MEDIA_FAILOVER_COOLDOWN_MS) return false;
  mediaFailoverAt.set(server.id, now);
  const epoch = getRouteEpoch(server.id);

  const lanOk = await probeHealth(lanUrl, LAN_PROBE_TIMEOUT_MS);
  if (lanOk) return false;

  const remoteOk = await probeHealth(remoteUrl, REMOTE_PROBE_TIMEOUT_MS);
  if (!remoteOk) return false;

  setRoute(server.id, remoteUrl, 'remote', epoch);
  return true;
}

/**
 * Parallel dual-address resolver with LAN priority, in-flight deduplication,
 * abort cleanup, and non-blocking LAN recovery when cached on remote.
 */
export async function resolveServerEndpoint(
  server: ServerProfile,
  forceReprobe = false,
): Promise<{ url: string; route: ActiveRouteKind }> {
  const { lanUrl, remoteUrl } = getDualUrls(server);
  if (!remoteUrl) {
    return { url: lanUrl, route: 'lan' };
  }

  const cached = routeCache.get(server.id);
  const cacheMatches =
    cached && (cached.url === lanUrl || cached.url === remoteUrl);

  if (!forceReprobe && cacheMatches) {
    const fresh = Date.now() - cached.at < ROUTE_CACHE_TTL_MS;
    if (fresh) {
      return { url: cached.url, route: cached.route };
    }
    if (cached.route === 'remote') {
      // Away from home: keep serving remote immediately, probe LAN quietly.
      scheduleLanRecovery(server);
      return { url: cached.url, route: cached.route };
    }
  }

  if (!forceReprobe) {
    const pending = inflightProbes.get(server.id);
    if (pending) return pending;
  }

  const epoch = getRouteEpoch(server.id);
  const task = (async (): Promise<{ url: string; route: ActiveRouteKind }> => {
    const remoteCtrl = new AbortController();
    const lanProbe = probeHealth(lanUrl, LAN_PROBE_TIMEOUT_MS);
    const remoteProbe = probeHealth(
      remoteUrl,
      REMOTE_PROBE_TIMEOUT_MS,
      remoteCtrl.signal,
    );

    if (await lanProbe) {
      remoteCtrl.abort();
      setRoute(server.id, lanUrl, 'lan', epoch);
      return { url: lanUrl, route: 'lan' };
    }

    if (await remoteProbe) {
      setRoute(server.id, remoteUrl, 'remote', epoch);
      return { url: remoteUrl, route: 'remote' };
    }

    if (getRouteEpoch(server.id) === epoch) {
      routeCache.delete(server.id);
    }
    throw new Error(tCurrent('api.dualUnreachable'));
  })().finally(() => {
    if (inflightProbes.get(server.id) === task) {
      inflightProbes.delete(server.id);
    }
  });

  inflightProbes.set(server.id, task);
  return task;
}

/**
 * Execute an API call against the resolved endpoint with automatic single-retry
 * failover between LAN and tunnel on transport/timeout/gateway errors.
 */
export async function executeWithFailover<T>(
  server: ServerProfile,
  fn: (baseUrl: string, timeoutMs: number) => Promise<T>,
  options: {
    idempotent?: boolean;
    lanTimeoutMs?: number;
    defaultTimeoutMs?: number;
  } = {},
): Promise<{ result: T; url: string; route: ActiveRouteKind }> {
  const {
    idempotent = true,
    lanTimeoutMs = idempotent
      ? LAN_FAILOVER_REQUEST_TIMEOUT_MS
      : LAN_FAILOVER_POST_TIMEOUT_MS,
    defaultTimeoutMs = 12000,
  } = options;
  const { lanUrl, remoteUrl } = getDualUrls(server);
  if (!remoteUrl) {
    const result = await fn(lanUrl, defaultTimeoutMs);
    return { result, url: lanUrl, route: 'lan' };
  }

  const primary = await resolveServerEndpoint(server, false);
  const epoch = getRouteEpoch(server.id);
  const primaryTimeout =
    primary.route === 'lan' ? lanTimeoutMs : defaultTimeoutMs;

  try {
    const result = await fn(primary.url, primaryTimeout);
    touchRoute(server.id, primary.url, primary.route);
    return { result, url: primary.url, route: primary.route };
  } catch (primaryErr) {
    if (!isSwitchableRouteError(primaryErr)) {
      throw primaryErr;
    }

    const altRoute: ActiveRouteKind =
      primary.route === 'lan' ? 'remote' : 'lan';
    const altUrl = altRoute === 'remote' ? remoteUrl : lanUrl;

    // Avoid double-submitting non-idempotent POSTs when LAN merely responded slowly.
    if (!idempotent && primary.route === 'lan' && isAbortError(primaryErr)) {
      const lanAlive = await probeHealth(lanUrl, LAN_PROBE_TIMEOUT_MS);
      if (lanAlive) {
        throw primaryErr;
      }
    }

    const altTimeout =
      altRoute === 'lan' ? REMOTE_FALLBACK_LAN_TIMEOUT_MS : defaultTimeoutMs;
    try {
      const result = await fn(altUrl, altTimeout);
      setRoute(server.id, altUrl, altRoute, epoch);
      return { result, url: altUrl, route: altRoute };
    } catch (altErr) {
      if (getRouteEpoch(server.id) === epoch) {
        routeCache.delete(server.id);
      }
      // When remote failed and LAN fallback also failed, surface the remote error.
      if (primary.route === 'remote') {
        throw primaryErr;
      }
      throw altErr;
    }
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function extractHostLabel(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  try {
    const u = new URL(normalized);
    return u.host || normalized;
  } catch {
    return normalized.replace(/^https?:\/\//i, '');
  }
}

export function resolveMediaUrl(
  baseUrl: string,
  url: string | null | undefined,
  apiToken?: string,
): string | null {
  if (!url) return null;
  if (url.startsWith('/')) {
    const full = `${normalizeBaseUrl(baseUrl)}${url}`;
    const tok = apiToken?.trim();
    if (tok && url.startsWith('/media/')) {
      const sep = full.includes('?') ? '&' : '?';
      return `${full}${sep}token=${encodeURIComponent(tok)}`;
    }
    return full;
  }
  return url;
}

function normalizePost(
  baseUrl: string,
  post: Post,
  apiToken?: string,
): Post {
  const fixList = (items?: MediaItem[]) =>
    items?.map((item) => ({
      ...item,
      url: resolveMediaUrl(baseUrl, item.url, apiToken) ?? '',
    }));
  return {
    ...post,
    author_avatar: resolveMediaUrl(baseUrl, post.author_avatar, apiToken),
    poster_url: resolveMediaUrl(baseUrl, post.poster_url, apiToken),
    media: fixList(post.media) ?? [],
    videos: fixList(post.videos),
    images: fixList(post.images),
  };
}

function qs(params: Record<string, string | number | null | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: string; message?: string };
    return (
      data.detail ||
      data.message ||
      tCurrent('api.requestFailed', { status: res.status })
    );
  } catch {
    return tCurrent('api.requestFailed', { status: res.status });
  }
}

export async function testConnection(
  rawBaseUrl: string,
  apiToken?: string,
): Promise<ConnectionTestResult> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  if (!baseUrl) {
    return {
      ok: false,
      latencyMs: 0,
      tokenStatus: 'none',
      message: tCurrent('api.enterBaseUrl'),
    };
  }
  const started = Date.now();
  try {
    const healthRes = await fetchWithTimeout(`${baseUrl}/healthz`, {}, 8000);
    const latencyMs = Date.now() - started;
    if (!healthRes.ok) {
      return {
        ok: false,
        latencyMs,
        tokenStatus: 'none',
        message: tCurrent('api.healthCheckFailed', { status: healthRes.status }),
      };
    }
    const body = (await healthRes.json()) as { ok?: boolean };
    if (!body?.ok) {
      return {
        ok: false,
        latencyMs,
        tokenStatus: 'none',
        message: tCurrent('api.invalidHealthProtocol'),
      };
    }

    const token = apiToken?.trim();
    if (!token) {
      return {
        ok: true,
        latencyMs,
        tokenStatus: 'none',
        message: tCurrent('api.onlineReadOnly', { ms: latencyMs }),
      };
    }

    const authRes = await fetchWithTimeout(
      `${baseUrl}/api/auth/me`,
      { headers: { Authorization: `Bearer ${token}` } },
      8000,
    );
    if (authRes.ok) {
      return {
        ok: true,
        latencyMs,
        tokenStatus: 'valid',
        message: tCurrent('api.connectedTokenValid', { ms: latencyMs }),
      };
    }
    if (authRes.status === 401 || authRes.status === 403) {
      return {
        ok: true,
        latencyMs,
        tokenStatus: 'invalid',
        message: tCurrent('api.onlineTokenInvalid', {
          ms: latencyMs,
          status: authRes.status,
        }),
      };
    }
    return {
      ok: true,
      latencyMs,
      tokenStatus: 'invalid',
      message: tCurrent('api.onlineTokenVerifyFailed', {
        ms: latencyMs,
        status: authRes.status,
      }),
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      latencyMs,
      tokenStatus: 'none',
      message: isAbort ? tCurrent('api.timeout') : tCurrent('api.cannotConnect'),
    };
  }
}

export async function testDualConnection(
  rawBaseUrl: string,
  rawRemoteUrl?: string,
  apiToken?: string,
  serverId?: string,
): Promise<ConnectionTestResult> {
  const remote = rawRemoteUrl ? normalizeBaseUrl(rawRemoteUrl) : '';
  const base = normalizeBaseUrl(rawBaseUrl);
  if (!remote || remote === base) {
    return testConnection(rawBaseUrl, apiToken);
  }
  const [lanRes, remoteRes] = await Promise.all([
    testConnection(base, apiToken),
    testConnection(remote, apiToken),
  ]);
  const tokenStatus =
    lanRes.tokenStatus === 'invalid' || remoteRes.tokenStatus === 'invalid'
      ? 'invalid'
      : lanRes.tokenStatus === 'valid' || remoteRes.tokenStatus === 'valid'
        ? 'valid'
        : 'none';
  if (lanRes.ok && remoteRes.ok) {
    if (serverId) setRoute(serverId, base, 'lan');
    const tokenSuffix =
      tokenStatus === 'valid'
        ? tCurrent('api.tokenValidSuffix')
        : tokenStatus === 'invalid'
          ? tCurrent('api.tokenInvalidSuffix')
          : '';
    return {
      ok: true,
      latencyMs: lanRes.latencyMs,
      tokenStatus,
      message: `${tCurrent('api.dualBothOnline', {
        lanMs: lanRes.latencyMs,
        remoteMs: remoteRes.latencyMs,
      })}${tokenSuffix}`,
    };
  }
  if (lanRes.ok) {
    if (serverId) setRoute(serverId, base, 'lan');
    return {
      ok: true,
      latencyMs: lanRes.latencyMs,
      tokenStatus: lanRes.tokenStatus,
      message: tCurrent('api.dualLanOnly', { ms: lanRes.latencyMs }),
    };
  }
  if (remoteRes.ok) {
    if (serverId) setRoute(serverId, remote, 'remote');
    const validSuffix =
      remoteRes.tokenStatus === 'valid'
        ? tCurrent('api.tokenValidSuffix')
        : '';
    return {
      ok: true,
      latencyMs: remoteRes.latencyMs,
      tokenStatus: remoteRes.tokenStatus,
      message: `${tCurrent('api.dualRemoteOnly', {
        ms: remoteRes.latencyMs,
      })}${validSuffix}`,
    };
  }
  if (serverId) routeCache.delete(serverId);
  return {
    ok: false,
    latencyMs: lanRes.latencyMs,
    tokenStatus: 'none',
    message: tCurrent('api.dualUnreachable'),
  };
}

export async function fetchPosts(
  rawBaseUrl: string,
  filters: Filters,
  limit = 24,
  offset = 0,
  apiToken?: string,
  timeoutMs = 12000,
): Promise<PostsPage> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const url = `${baseUrl}/public/posts${qs({
    tag: filters.tag,
    kind: filters.kind,
    q: filters.q,
    author: filters.author,
    platform: filters.platform,
    aspect: filters.aspect,
    color: filters.color,
    color_threshold: filters.color ? filters.colorThreshold : null,
    sort: filters.sort,
    limit,
    offset,
  })}`;
  const tok = apiToken?.trim();
  const headers: Record<string, string> = tok
    ? { Authorization: `Bearer ${tok}` }
    : {};
  const res = await fetchWithTimeout(url, { headers }, timeoutMs);
  if (!res.ok) {
    throw new HttpStatusError(res.status, await readErrorMessage(res));
  }
  const page = (await res.json()) as PostsPage;
  return {
    ...page,
    items: (page.items ?? []).map((p) => normalizePost(baseUrl, p, tok)),
  };
}

export async function fetchTags(
  rawBaseUrl: string,
  apiToken?: string,
  timeoutMs = 10000,
): Promise<Tag[]> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const tok = apiToken?.trim();
  const headers: Record<string, string> = tok
    ? { Authorization: `Bearer ${tok}` }
    : {};
  const res = await fetchWithTimeout(
    `${baseUrl}/public/tags`,
    { headers },
    timeoutMs,
  );
  if (!res.ok) {
    throw new HttpStatusError(res.status, await readErrorMessage(res));
  }
  const body = (await res.json()) as { items?: Tag[] };
  return body.items ?? [];
}

export async function fetchMediaSwatches(
  rawBaseUrl: string,
  mediaId: number,
  apiToken?: string,
  timeoutMs = 10000,
): Promise<string[]> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const tok = apiToken?.trim();
  const headers: Record<string, string> = tok
    ? { Authorization: `Bearer ${tok}` }
    : {};
  const res = await fetchWithTimeout(
    `${baseUrl}/public/media/${encodeURIComponent(String(mediaId))}/swatches`,
    { headers },
    timeoutMs,
  );
  if (!res.ok) {
    throw new HttpStatusError(res.status, await readErrorMessage(res));
  }
  const body = (await res.json()) as { swatches?: string[] };
  return Array.isArray(body.swatches) ? body.swatches : [];
}

export function getPostDownloadUrl(
  rawBaseUrl: string,
  postId: string,
  apiToken?: string,
): string {
  const base = `${normalizeBaseUrl(rawBaseUrl)}/public/posts/${encodeURIComponent(postId)}/download`;
  const tok = apiToken?.trim();
  return tok ? `${base}?token=${encodeURIComponent(tok)}` : base;
}

export async function submitDownload(
  rawBaseUrl: string,
  apiToken: string,
  urls: string | string[],
  autoTag = true,
  timeoutMs = 12000,
): Promise<{ queued: number; job_ids: string[]; rejected: string[] }> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/download`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiToken.trim()}`,
      },
      body: JSON.stringify({ urls, auto_tag: autoTag }),
    },
    timeoutMs,
  );
  if (!res.ok) {
    throw new HttpStatusError(res.status, await readErrorMessage(res));
  }
  return (await res.json()) as {
    queued: number;
    job_ids: string[];
    rejected: string[];
  };
}

export async function fetchJobs(
  rawBaseUrl: string,
  apiToken: string,
  limit = 15,
  timeoutMs = 10000,
): Promise<Job[]> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/jobs?limit=${limit}`,
    { headers: { Authorization: `Bearer ${apiToken.trim()}` } },
    timeoutMs,
  );
  if (!res.ok) {
    throw new HttpStatusError(res.status, await readErrorMessage(res));
  }
  const body = (await res.json()) as { items?: Job[] };
  return body.items ?? [];
}

export async function retryJob(
  rawBaseUrl: string,
  apiToken: string,
  jobId: string,
  timeoutMs = 10000,
): Promise<{ job_id: string }> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/jobs/${encodeURIComponent(jobId)}/retry`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken.trim()}` },
    },
    timeoutMs,
  );
  if (!res.ok) {
    throw new HttpStatusError(res.status, await readErrorMessage(res));
  }
  return (await res.json()) as { job_id: string };
}
