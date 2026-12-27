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
const routeCache = new Map<
  string,
  { url: string; route: ActiveRouteKind; at: number }
>();

export function invalidateRouteCache(serverId?: string): void {
  if (serverId) routeCache.delete(serverId);
  else routeCache.clear();
}

async function probeHealth(baseUrl: string, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`${baseUrl}/healthz`, {}, timeoutMs);
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean };
    return Boolean(body?.ok);
  } catch {
    return false;
  }
}

/**
 * Parallel dual-address resolver with LAN priority:
 * Fires LAN (1.2s) and Remote (4.5s) probes concurrently so away-from-home 5G
 * switches seamlessly without stacking sequential timeouts, and fails fast if
 * neither route is reachable.
 */
export async function resolveServerEndpoint(
  server: ServerProfile,
  forceReprobe = false,
): Promise<{ url: string; route: ActiveRouteKind }> {
  const lanUrl = normalizeBaseUrl(server.baseUrl);
  const remoteUrl = server.remoteUrl ? normalizeBaseUrl(server.remoteUrl) : '';
  if (!remoteUrl || remoteUrl === lanUrl) {
    return { url: lanUrl, route: 'lan' };
  }

  const cached = routeCache.get(server.id);
  if (
    !forceReprobe &&
    cached &&
    Date.now() - cached.at < ROUTE_CACHE_TTL_MS &&
    (cached.url === lanUrl || cached.url === remoteUrl)
  ) {
    return { url: cached.url, route: cached.route };
  }

  const lanProbe = probeHealth(lanUrl, 1200);
  const remoteProbe = probeHealth(remoteUrl, 4500);

  if (await lanProbe) {
    const hit = { url: lanUrl, route: 'lan' as const, at: Date.now() };
    routeCache.set(server.id, hit);
    return { url: hit.url, route: hit.route };
  }

  if (await remoteProbe) {
    const hit = { url: remoteUrl, route: 'remote' as const, at: Date.now() };
    routeCache.set(server.id, hit);
    return { url: hit.url, route: hit.route };
  }

  throw new Error(tCurrent('api.dualUnreachable'));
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
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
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
    return {
      ok: true,
      latencyMs: lanRes.latencyMs,
      tokenStatus: lanRes.tokenStatus,
      message: tCurrent('api.dualLanOnly', { ms: lanRes.latencyMs }),
    };
  }
  if (remoteRes.ok) {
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
): Promise<PostsPage> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const url = `${baseUrl}/public/posts${qs({
    tag: filters.tag,
    kind: filters.kind,
    q: filters.q,
    author: filters.author,
    sort: filters.sort,
    limit,
    offset,
  })}`;
  const tok = apiToken?.trim();
  const headers: Record<string, string> = tok
    ? { Authorization: `Bearer ${tok}` }
    : {};
  const res = await fetchWithTimeout(url, { headers }, 12000);
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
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
): Promise<Tag[]> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const tok = apiToken?.trim();
  const headers: Record<string, string> = tok
    ? { Authorization: `Bearer ${tok}` }
    : {};
  const res = await fetchWithTimeout(
    `${baseUrl}/public/tags`,
    { headers },
    10000,
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
  const body = (await res.json()) as { items?: Tag[] };
  return body.items ?? [];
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
    12000,
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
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
): Promise<Job[]> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/jobs?limit=${limit}`,
    { headers: { Authorization: `Bearer ${apiToken.trim()}` } },
    10000,
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
  const body = (await res.json()) as { items?: Job[] };
  return body.items ?? [];
}

export async function retryJob(
  rawBaseUrl: string,
  apiToken: string,
  jobId: string,
): Promise<{ job_id: string }> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/jobs/${encodeURIComponent(jobId)}/retry`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken.trim()}` },
    },
    10000,
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
  return (await res.json()) as { job_id: string };
}
