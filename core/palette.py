"""Server-side dominant color palette extraction for archived media."""
from __future__ import annotations

import json
import logging
import math
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from . import config as core_config, storage

logger = logging.getLogger("keptra.palette")

SAMPLE_SIZE = 48
MAX_SWATCHES = 5
DEFAULT_COLOR_THRESHOLD = 95.0
NEUTRAL_TARGET_SAT_MAX = 0.15
NEUTRAL_MATCH_SAT_MAX = 0.18
NEUTRAL_COLOR_THRESHOLD_MAX = 60.0
_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_RAW_HEX_RE = re.compile(r"^#?([0-9A-Fa-f]{6})$")

COLOR_FAMILIES: tuple[str, ...] = (
    "red",
    "orange",
    "yellow",
    "green",
    "teal",
    "blue",
    "purple",
    "pink",
    "brown",
    "black",
    "gray",
    "white",
)


def _to_hex(r: float, g: float, b: float) -> str:
    cr = max(0, min(255, round(r)))
    cg = max(0, min(255, round(g)))
    cb = max(0, min(255, round(b)))
    return f"#{cr:02X}{cg:02X}{cb:02X}"


def _perceptual_distance(
    a: tuple[float, float, float], b: tuple[float, float, float]
) -> float:
    """Redmean weighted RGB distance (closer to human perception than Euclidean RGB)."""
    rmean = 0.5 * (a[0] + b[0])
    dr = a[0] - b[0]
    dg = a[1] - b[1]
    db = a[2] - b[2]
    return math.sqrt(
        (2.0 + rmean / 256.0) * dr * dr
        + 4.0 * dg * dg
        + (2.0 + (255.0 - rmean) / 256.0) * db * db
    )


def _saturation(r: float, g: float, b: float) -> float:
    mx = max(r, g, b)
    if mx <= 0.0:
        return 0.0
    mn = min(r, g, b)
    return (mx - mn) / mx


def _hsl_saturation(r: float, g: float, b: float) -> float:
    """HSL saturation accurately separates pastel tints (e.g. #FCE7F3) from true grays."""
    rn, gn, bn = r / 255.0, g / 255.0, b / 255.0
    mx = max(rn, gn, bn)
    mn = min(rn, gn, bn)
    delta = mx - mn
    if delta <= 1e-6:
        return 0.0
    denom = 1.0 - abs(mx + mn - 1.0)
    return 0.0 if denom <= 1e-6 else delta / denom


def _luminance(rgb: tuple[float, float, float]) -> float:
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]


def normalize_hex_color(value: str | None) -> str | None:
    """Validate and normalize a 6-digit HEX color (with or without leading '#')."""
    if not value or not isinstance(value, str):
        return None
    m = _RAW_HEX_RE.match(value.strip())
    if not m:
        return None
    return f"#{m.group(1).upper()}"


def hex_to_rgb(hex_color: str) -> tuple[float, float, float]:
    norm = normalize_hex_color(hex_color)
    if norm is None:
        raise ValueError(f"Invalid HEX color: {hex_color!r}")
    return (
        float(int(norm[1:3], 16)),
        float(int(norm[3:5], 16)),
        float(int(norm[5:7], 16)),
    )


def rgb_to_hsl(r: float, g: float, b: float) -> tuple[float, float, float]:
    """Convert RGB (0-255) to HSL where H is in [0, 360) and S, L are in [0, 1]."""
    rn, gn, bn = r / 255.0, g / 255.0, b / 255.0
    mx = max(rn, gn, bn)
    mn = min(rn, gn, bn)
    delta = mx - mn
    lightness = 0.5 * (mx + mn)
    if delta <= 1e-6:
        return 0.0, 0.0, lightness
    denom = 1.0 - abs(2.0 * lightness - 1.0)
    saturation = 0.0 if denom <= 1e-6 else delta / denom
    if mx == rn:
        hue = 60.0 * (((gn - bn) / delta) % 6.0)
    elif mx == gn:
        hue = 60.0 * (((bn - rn) / delta) + 2.0)
    else:
        hue = 60.0 * (((rn - gn) / delta) + 4.0)
    return hue % 360.0, saturation, lightness


def classify_color_family(hex_color: str) -> str | None:
    """Classify a HEX color into one of Keptra's 12 authoritative color families."""
    norm = normalize_hex_color(hex_color)
    if norm is None:
        return None
    r, g, b = hex_to_rgb(norm)
    hue, sat, light = rgb_to_hsl(r, g, b)
    if sat < NEUTRAL_TARGET_SAT_MAX or light < 0.08 or light > 0.95:
        if light < 0.22:
            return "black"
        if light > 0.82:
            return "white"
        return "gray"
    # Warm low-lightness oranges/reds/yellows perceive as brown / earth tones.
    if 12.0 <= hue < 50.0 and light < 0.38:
        return "brown"
    if hue < 15.0 or hue >= 345.0:
        return "pink" if light > 0.68 else "red"
    if hue < 42.0:
        return "orange"
    if hue < 68.0:
        return "yellow"
    if hue < 160.0:
        return "green"
    if hue < 198.0:
        return "teal"
    if hue < 258.0:
        return "blue"
    if hue < 305.0:
        return "purple"
    return "pink"


def classify_aspect(width: int | None, height: int | None) -> str | None:
    """Classify media dimensions using the exact integer thresholds from core/db.py."""
    if not width or not height or width <= 0 or height <= 0:
        return None
    w100 = width * 100
    if w100 > height * 118:
        return "landscape"
    if w100 >= height * 85:
        return "square"
    if w100 >= height * 45:
        return "portrait"
    return "tall"


def format_swatches_css(swatches: list[str]) -> str:
    """Format HEX swatches as standard CSS custom properties."""
    lines = [":root {"]
    for idx, code in enumerate(swatches, start=1):
        lines.append(f"  --palette-{idx}: {code};")
    lines.append("}")
    return "\n".join(lines)


def format_swatches_tailwind(swatches: list[str]) -> str:
    """Format HEX swatches as a Tailwind v4 @theme block."""
    lines = ["@theme {"]
    for idx, code in enumerate(swatches, start=1):
        lines.append(f"  --color-palette-{idx}: {code};")
    lines.append("}")
    return "\n".join(lines)


def min_color_distance(
    target_hex: str,
    swatches: list[str] | None,
    *,
    threshold: float = DEFAULT_COLOR_THRESHOLD,
) -> float | None:
    """Return the closest perceptual distance from ``target_hex`` to ``swatches`` if within threshold.

    Applies a low-saturation guard when ``target_hex`` is achromatic (black/white/gray)
    so dark blues or pastel tints are not spuriously matched as charcoal or ivory.
    """
    norm_target = normalize_hex_color(target_hex)
    if norm_target is None or not swatches:
        return None

    target_rgb = hex_to_rgb(norm_target)
    target_sat = _hsl_saturation(*target_rgb)
    is_neutral_target = target_sat < NEUTRAL_TARGET_SAT_MAX
    effective_threshold = (
        min(float(threshold), NEUTRAL_COLOR_THRESHOLD_MAX)
        if is_neutral_target
        else float(threshold)
    )

    best: float | None = None
    for code in swatches:
        norm_code = normalize_hex_color(code)
        if norm_code is None:
            continue
        rgb = hex_to_rgb(norm_code)
        if is_neutral_target and _hsl_saturation(*rgb) >= NEUTRAL_MATCH_SAT_MAX:
            continue
        dist = _perceptual_distance(target_rgb, rgb)
        if best is None or dist < best:
            best = dist

    if best is None or best > effective_threshold:
        return None
    return best


def parse_swatches(raw: Any) -> list[str] | None:
    """Parse persisted swatches (JSON string or list) into validated #RRGGBB hexes.

    Returns ``None`` when uncomputed (``raw is None``), or a list (possibly empty)
    when already computed.
    """
    if raw is None:
        return None
    data: Any = raw
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return None
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            return None
    if not isinstance(data, list):
        return None
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in data:
        if isinstance(item, str) and _HEX_RE.match(item):
            upper = item.upper()
            if upper not in seen:
                seen.add(upper)
                cleaned.append(upper)
    return cleaned


def serialize_swatches(swatches: list[str] | str | None) -> str | None:
    """Serialize validated swatches for SQLite persistence."""
    parsed = parse_swatches(swatches)
    if parsed is None:
        return None
    return json.dumps(parsed, separators=(",", ":"))


def extract_swatches_from_rgba(
    rgba: bytes | bytearray | memoryview,
    max_colors: int = MAX_SWATCHES,
) -> list[str]:
    """Extract up to ``max_colors`` distinct dominant HEX colors from packed RGBA bytes."""
    if not rgba or max_colors <= 0:
        return []
    view = memoryview(rgba)
    n_bytes = len(view) - (len(view) % 4)
    if n_bytes < 4:
        return []

    # 5-bit per channel quantization (32x32x32 buckets) preserves nuanced tones
    # while remaining fast in pure Python on 48x48 downsampled images.
    buckets: dict[int, list[int]] = {}
    for i in range(0, n_bytes, 4):
        if view[i + 3] < 128:
            continue
        r = view[i]
        g = view[i + 1]
        b = view[i + 2]
        key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
        entry = buckets.get(key)
        if entry is None:
            buckets[key] = [r, g, b, 1]
        else:
            entry[0] += r
            entry[1] += g
            entry[2] += b
            entry[3] += 1

    if not buckets:
        return []

    candidates: list[tuple[float, tuple[float, float, float]]] = []
    for r_sum, g_sum, b_sum, count in buckets.values():
        rgb = (r_sum / count, g_sum / count, b_sum / count)
        sat = _saturation(*rgb)
        # Keep dominant backdrop colors while giving vibrant accents fair visibility.
        score = count * (1.0 + 0.75 * sat)
        candidates.append((score, rgb))
    candidates.sort(key=lambda item: item[0], reverse=True)

    picked: list[tuple[float, float, float]] = []
    for threshold in (115.0, 62.0, 26.0):
        for _score, rgb in candidates:
            if all(_perceptual_distance(p, rgb) > threshold for p in picked):
                picked.append(rgb)
                if len(picked) >= max_colors:
                    break
        if len(picked) >= max_colors:
            break

    if not picked:
        picked.append(candidates[0][1])

    picked.sort(key=_luminance)
    hexes: list[str] = []
    for rgb in picked:
        code = _to_hex(*rgb)
        if code not in hexes:
            hexes.append(code)
    return hexes


def _sample_rgba_pillow(path: Path) -> bytes | None:
    try:
        from PIL import Image
    except ImportError:
        return None
    try:
        with Image.open(path) as img:
            try:
                img.seek(0)
            except EOFError:
                pass
            rgba_img = img.convert("RGBA").resize(
                (SAMPLE_SIZE, SAMPLE_SIZE),
                Image.Resampling.BILINEAR,
            )
            return rgba_img.tobytes()
    except Exception as exc:  # noqa: BLE001 - corrupt or unsupported image
        logger.debug("Pillow failed to sample %s: %s", path, exc)
        return None


def _sample_rgba_ffmpeg(path: Path, seek_seconds: float | None = None) -> bytes | None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return None
    cmd = [ffmpeg, "-v", "error"]
    if seek_seconds is not None and seek_seconds > 0:
        cmd += ["-ss", f"{seek_seconds:.2f}"]
    cmd += [
        "-i", str(path),
        "-frames:v", "1",
        "-vf", f"scale={SAMPLE_SIZE}:{SAMPLE_SIZE}:flags=area",
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "pipe:1",
    ]
    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=15,
            check=False,
        )
    except Exception as exc:  # noqa: BLE001
        logger.debug("ffmpeg failed to sample %s: %s", path, exc)
        return None
    expected = SAMPLE_SIZE * SAMPLE_SIZE * 4
    if proc.returncode != 0 or len(proc.stdout) < expected:
        return None
    return proc.stdout[:expected]


def extract_swatches_from_path(
    path: Path,
    kind: str = "image",
    *,
    poster_path: Path | None = None,
    max_colors: int = MAX_SWATCHES,
) -> list[str]:
    """Extract real swatches from a local media file (image or video)."""
    rgba: bytes | None = None
    is_video = kind == "video"

    if not is_video and path.is_file():
        rgba = _sample_rgba_pillow(path)
        if rgba is None:
            rgba = _sample_rgba_ffmpeg(path)
    elif is_video:
        if path.is_file():
            # Try 0.5s in to skip common fade-in black frames, then fall back to frame 0.
            rgba = _sample_rgba_ffmpeg(path, seek_seconds=0.5)
            if rgba is None:
                rgba = _sample_rgba_ffmpeg(path)
        if rgba is None and poster_path is not None and poster_path.is_file():
            rgba = _sample_rgba_pillow(poster_path)
            if rgba is None:
                rgba = _sample_rgba_ffmpeg(poster_path)

    if rgba is None:
        return []
    return extract_swatches_from_rgba(rgba, max_colors=max_colors)


def _resolve_local_file(ref: str | None, media_dir: Path | None) -> Path | None:
    if not ref or storage.is_r2(ref) or ref.startswith(("http://", "https://")):
        return None
    rel = ref[len("/media/"):] if ref.startswith("/media/") else ref
    base = (media_dir if media_dir is not None else core_config.MEDIA_DIR).resolve()
    try:
        candidate = (base / rel).resolve()
        candidate.relative_to(base)
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


def extract_swatches_for_ref(
    ref: str | None,
    kind: str = "image",
    *,
    poster_ref: str | None = None,
    media_dir: Path | None = None,
    max_colors: int = MAX_SWATCHES,
) -> list[str] | None:
    """Extract swatches for a persisted media ref (local path or ``r2://`` object).

    Returns:
        - ``list[str]`` (possibly empty) when extraction succeeded or asset is missing/unreadable;
        - ``None`` when a transient remote storage error occurred (caller should retry later).
    """
    if not ref:
        return []

    is_video = kind == "video"
    if not storage.is_r2(ref):
        local_media = _resolve_local_file(ref, media_dir)
        local_poster = _resolve_local_file(poster_ref, media_dir)
        if local_media is None and local_poster is None:
            return []
        target = local_media if local_media is not None else local_poster
        assert target is not None
        return extract_swatches_from_path(
            target,
            kind=kind if local_media is not None else "image",
            poster_path=local_poster,
            max_colors=max_colors,
        )

    # Remote R2 object: for videos prefer the lightweight poster image to avoid
    # downloading large MP4 objects just to sample one frame.
    remote_target = poster_ref if (is_video and poster_ref) else ref
    target_kind = "image" if (is_video and poster_ref) else kind
    if is_video and not poster_ref:
        return []

    if not storage.is_r2(remote_target):
        local_poster = _resolve_local_file(remote_target, media_dir)
        if local_poster is None:
            return []
        return extract_swatches_from_path(local_poster, kind="image", max_colors=max_colors)

    suffix = Path(storage.object_key(remote_target)).suffix or ".bin"
    with tempfile.TemporaryDirectory(prefix="keptra-palette-") as tmp:
        dest = Path(tmp) / f"asset{suffix}"
        try:
            storage.download(remote_target, dest)
        except Exception as exc:  # noqa: BLE001 - transient R2 / network failure
            logger.warning("R2 download failed while extracting palette for %s: %s", remote_target, exc)
            return None
        return extract_swatches_from_path(dest, kind=target_kind, max_colors=max_colors)
