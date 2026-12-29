const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const MAX_CACHE_ENTRIES = 512;

export interface PresetColor {
  key: string;
  hex: string;
  threshold: number;
  labelZh: string;
  labelEn: string;
}

export const PRESET_COLORS: readonly PresetColor[] = [
  { key: 'crimson', hex: '#DC2626', threshold: 125, labelZh: '绯红', labelEn: 'Red' },
  { key: 'orange', hex: '#EA580C', threshold: 125, labelZh: '暖橙', labelEn: 'Orange' },
  { key: 'amber', hex: '#EAB308', threshold: 125, labelZh: '琥珀黄', labelEn: 'Yellow' },
  { key: 'emerald', hex: '#16A34A', threshold: 125, labelZh: '翠绿', labelEn: 'Green' },
  { key: 'teal', hex: '#0D9488', threshold: 125, labelZh: '青绿', labelEn: 'Teal' },
  { key: 'sky', hex: '#0284C7', threshold: 125, labelZh: '天蓝', labelEn: 'Sky' },
  { key: 'cobalt', hex: '#2563EB', threshold: 125, labelZh: '钴蓝', labelEn: 'Blue' },
  { key: 'violet', hex: '#7C3AED', threshold: 125, labelZh: '紫罗兰', labelEn: 'Purple' },
  { key: 'rose', hex: '#EC4899', threshold: 125, labelZh: '玫粉', labelEn: 'Pink' },
  { key: 'earth', hex: '#92400E', threshold: 125, labelZh: '焦糖棕', labelEn: 'Brown' },
  { key: 'charcoal', hex: '#18181B', threshold: 60, labelZh: '深炭黑', labelEn: 'Dark' },
  { key: 'ivory', hex: '#F4F4F5', threshold: 60, labelZh: '浅灰白', labelEn: 'Light' },
];

function rgbSaturation(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  const mx = Math.max(r, g, b);
  if (mx <= 0) return 0;
  const mn = Math.min(r, g, b);
  return (mx - mn) / mx;
}

/**
 * Picks the most visually distinctive default swatch (highest HSV saturation >= 0.12),
 * falling back to the middle tone for purely achromatic/grayscale palettes.
 */
export function pickDefaultActiveSwatch(
  raw: readonly string[] | null | undefined,
): string | null {
  const list = normalizeSwatches(raw);
  if (list.length === 0) return null;
  let bestHex: string | null = null;
  let bestSat = -1;
  for (const hex of list) {
    const sat = rgbSaturation(hex);
    if (sat >= 0.12 && sat > bestSat) {
      bestSat = sat;
      bestHex = hex;
    }
  }
  return bestHex ?? list[Math.floor(list.length / 2)];
}

const paletteCache = new Map<string, string[]>();

function toHex(r: number, g: number, b: number): string {
  const c = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${c(r)}${c(g)}${c(b)}`;
}

function colorDist(
  a: [number, number, number],
  b: [number, number, number],
): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function normalizeSwatches(
  raw: readonly string[] | null | undefined,
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || !HEX_RE.test(item)) continue;
    const upper = item.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      out.push(upper);
    }
  }
  return out;
}

function cacheSet(key: string, swatches: string[]): void {
  if (paletteCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = paletteCache.keys().next().value;
    if (oldest !== undefined) paletteCache.delete(oldest);
  }
  paletteCache.set(key, swatches);
}

export function clearPaletteCache(): void {
  paletteCache.clear();
}

export interface ExtractSwatchesOptions {
  mediaId?: number | null;
  serverSwatches?: readonly string[] | null;
  fetchRemote?: () => Promise<string[]>;
}

function cacheKeyFor(
  uri?: string | null,
  mediaId?: number | null,
): string | null {
  if (typeof mediaId === 'number' && Number.isFinite(mediaId)) {
    return `media:${mediaId}`;
  }
  return uri || null;
}

/**
 * Resolves real dominant HEX swatches for a specific media item:
 * 1. Backend-provided swatches attached to the MediaItem payload (instant, authoritative)
 * 2. In-memory memoized cache (keyed per media item)
 * 3. On-demand backend extraction via `/public/media/{id}/swatches` (for legacy rows not yet backfilled)
 * 4. Offscreen HTML5 Canvas pixel sampling on Web when backend swatches are unavailable
 *
 * Never fabricates synthetic URL-hash colors on native when pixel data is unavailable.
 */
export async function extractSwatches(
  uri?: string | null,
  options: ExtractSwatchesOptions = {},
): Promise<string[]> {
  const key = cacheKeyFor(uri, options.mediaId);

  const inline = normalizeSwatches(options.serverSwatches);
  if (inline.length > 0) {
    if (key) cacheSet(key, inline);
    return inline;
  }

  if (key) {
    const cached = paletteCache.get(key);
    if (cached && cached.length > 0) return cached;
  }

  if (options.fetchRemote) {
    try {
      const remote = normalizeSwatches(await options.fetchRemote());
      if (remote.length > 0) {
        if (key) cacheSet(key, remote);
        return remote;
      }
    } catch {
      /* fall through to Web canvas sampling if available */
    }
  }

  if (
    uri &&
    typeof document !== 'undefined' &&
    typeof window !== 'undefined' &&
    typeof window.Image === 'function'
  ) {
    try {
      const colors = await sampleWebImage(uri);
      if (colors.length > 0) {
        if (key) cacheSet(key, colors);
        return colors;
      }
    } catch {
      /* cross-origin or unreadable image */
    }
  }

  return [];
}

function sampleWebImage(uri: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => reject(new Error('timeout')), 2500);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 32;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('no ctx'));
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const buckets = new Map<
          string,
          { r: number; g: number; b: number; n: number }
        >();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const k = `${r >> 3}-${g >> 3}-${b >> 3}`;
          const prev = buckets.get(k);
          if (prev) {
            prev.r += r;
            prev.g += g;
            prev.b += b;
            prev.n += 1;
          } else {
            buckets.set(k, { r, g, b, n: 1 });
          }
        }

        const sorted = Array.from(buckets.values())
          .map((b) => ({
            rgb: [b.r / b.n, b.g / b.n, b.b / b.n] as [number, number, number],
            n: b.n,
          }))
          .sort((a, b) => b.n - a.n);

        const picked: [number, number, number][] = [];
        for (const threshold of [52, 26, 12]) {
          for (const cand of sorted) {
            if (picked.every((p) => colorDist(p, cand.rgb) > threshold)) {
              picked.push(cand.rgb);
              if (picked.length === 5) break;
            }
          }
          if (picked.length === 5) break;
        }
        if (picked.length === 0 && sorted.length > 0) {
          picked.push(sorted[0].rgb);
        }

        // Sort dark -> light for editorial Leica swatch bar look
        picked.sort(
          (a, b) =>
            0.299 * a[0] +
            0.587 * a[1] +
            0.114 * a[2] -
            (0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2]),
        );
        resolve(normalizeSwatches(picked.map((rgb) => toHex(rgb[0], rgb[1], rgb[2]))));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = (e) => {
      clearTimeout(timer);
      reject(e);
    };
    img.src = uri;
  });
}
