"""Tweet metadata + media fetching.

Two sources are combined:

* the public syndication endpoint (``cdn.syndication.twimg.com``) gives tweet
  text, author, stats, photo list and video variants without authentication --
  this also covers text-only and image-only tweets that yt-dlp cannot handle;
* yt-dlp does the actual video download (with ffmpeg merging), as requested.
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import html as html_lib
import http.cookiejar
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from .config import COOKIES_PATH, MEDIA_DIR, USER_AGENT

TWEET_ID_RE = re.compile(
    r"https://(?:www\.)?(?:twitter\.com|x\.com)/[^/?#]+/status(?:es)?/(\d+)(?:[/?#].*)?$"
)
_EXTRACT_X_RE = re.compile(
    r"(?<![A-Za-z0-9._~/-])https?://(?:(?:www|mobile)\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com|fixupx\.com)/(?:i/web|([^/?#\s]+))/status(?:es)?/(\d+)(?:[/?#][^\s]*)?",
    re.IGNORECASE,
)
_EXTRACT_THREADS_RE = re.compile(
    r"(?<![A-Za-z0-9._~/-])https?://(?:www\.)?threads\.(?:net|com)/(?:@([A-Za-z0-9._]+)/post|(t|share))/([A-Za-z0-9_-]+)(?:/(?:media)?)?(?:[/?#][^\s]*)?",
    re.IGNORECASE,
)
_EXTRACT_XHS_NOTE_RE = re.compile(
    r"(?<![A-Za-z0-9._~/-])https?://(?:www\.)?xiaohongshu\.com/(?:explore|discovery/item|user/profile/[A-Za-z0-9]+)/([0-9a-f]{24})(?:\?[^\s,，。；;！!#\"'<>()（）【】\[\]]*)?",
    re.IGNORECASE,
)
_EXTRACT_XHS_SHORT_RE = re.compile(
    r"(?<![A-Za-z0-9._~/-])https?://(?:www\.)?xhslink\.com/((?:[A-Za-z0-9]+/)?([A-Za-z0-9_-]+))",
    re.IGNORECASE,
)
_NUMERIC_TWEET_ID_RE = re.compile(r"^\d{10,25}$")
THREADS_ID_PREFIX = "threads_"
THREADS_SHARE_PREFIX = "threads_share_"
THREADS_USER_POST_RE = re.compile(
    r"https://(?:www\.)?threads\.(?:net|com)/@([A-Za-z0-9._]+)/post/([A-Za-z0-9_-]+)(?:/(?:media)?)?(?:[/?#].*)?$",
    re.IGNORECASE,
)
THREADS_SHORT_POST_RE = re.compile(
    r"https://(?:www\.)?threads\.(?:net|com)/t/([A-Za-z0-9_-]+)(?:/(?:media)?)?(?:[/?#].*)?$",
    re.IGNORECASE,
)
THREADS_SHARE_POST_RE = re.compile(
    r"https://(?:www\.)?threads\.(?:net|com)/share/([A-Za-z0-9_-]+)(?:[/?#].*)?$",
    re.IGNORECASE,
)
THREADS_HOSTS = ("threads.com", "threads.net")
XHS_ID_PREFIX = "xhs_"
XHS_SHARE_PREFIX = "xhs_share_"
XHS_NOTE_RE = re.compile(
    r"https://(?:www\.)?xiaohongshu\.com/(?:explore|discovery/item|user/profile/[A-Za-z0-9]+)/([0-9a-f]{24})(?:[/?#].*)?$",
    re.IGNORECASE,
)
XHS_SHORT_RE = re.compile(
    r"https?://(?:www\.)?xhslink\.com/(?:[A-Za-z0-9]+/)?([A-Za-z0-9_-]+)(?:[/?#].*)?$",
    re.IGNORECASE,
)
XHS_HOSTS = ("xiaohongshu.com", "xhslink.com")
AVATAR_ALLOWED_HOSTS = (
    "twimg.com",
    "cdninstagram.com",
    "fbcdn.net",
    "xhscdn.com",
    "xiaohongshu.com",
)
MOBILE_SAFARI_USER_AGENT = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
)
XHS_INITIAL_STATE_RE = re.compile(
    r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\})\s*;?\s*</script>",
    re.DOTALL,
)
XHS_TOPIC_TAG_RE = re.compile(r"#([^#\[\]\n]+)\[话题\]#")
JSON_SCRIPT_RE = re.compile(
    r'<script\b[^>]*type=["\']application/json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
META_TAG_RE = re.compile(r"<meta\b[^>]*>", re.IGNORECASE)
META_ATTR_RE = re.compile(r'([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')')
ISO_DURATION_RE = re.compile(
    r"PT(?:(?P<h>\d+(?:\.\d+)?)H)?(?:(?P<m>\d+(?:\.\d+)?)M)?(?:(?P<s>\d+(?:\.\d+)?)S)?",
    re.IGNORECASE,
)
DASH_DURATION_RE = re.compile(r'mediaPresentationDuration="([^"]+)"')
GOOGLEBOT_USER_AGENT = (
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
)
FXTWITTER_URL = "https://api.fxtwitter.com/i/status/{tid}"
VXTWITTER_URL = "https://api.vxtwitter.com/i/status/{tid}"
SYNDICATION_URL = "https://cdn.syndication.twimg.com/tweet-result?id={tid}&token=a"
API_USER_AGENT = "Keptra/1.0"
VIDEO_DIM_RE = re.compile(r"/(\d+)x(\d+)/")

# X Premium "Note" (long-form) tweets are truncated to ~280 chars on the
# syndication endpoint; the full body lives in ``note_tweet``. We fetch it via
# the anonymous GraphQL endpoint (guest token), same technique yt-dlp uses.
GRAPHQL_BEARER = (
    "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs"
    "%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA"
)
GRAPHQL_FEATURES = {
    "creator_subscriptions_tweet_preview_api_enabled": True,
    "tweetypie_unmention_optimization_enabled": True,
    "responsive_web_edit_tweet_api_enabled": True,
    "graphql_is_translatable_rweb_tweet_is_translatable_enabled": True,
    "view_counts_everywhere_api_enabled": True,
    "longform_notetweets_consumption_enabled": True,
    "responsive_web_twitter_article_tweet_consumption_enabled": False,
    "tweet_awards_web_tipping_enabled": False,
    "freedom_of_speech_not_reach_fetch_enabled": True,
    "standardized_nudges_misinfo": True,
    "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": True,
    "longform_notetweets_rich_text_read_enabled": True,
    "longform_notetweets_inline_media_enabled": True,
    "responsive_web_graphql_exclude_directive_enabled": True,
    "verified_phone_label_enabled": False,
    "responsive_web_media_download_video_enabled": False,
    "responsive_web_graphql_skip_user_profile_image_extensions_enabled": False,
    "responsive_web_graphql_timeline_navigation_enabled": True,
    "responsive_web_enhance_cards_enabled": False,
}

VIDEO_EXT_BY_MIME = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
}


class DownloadError(RuntimeError):
    pass


def _host_matches(host: str, allowed_domains: tuple[str, ...]) -> bool:
    host = host.lower()
    return any(host == d or host.endswith("." + d) for d in allowed_domains)


def download_avatar(url: str) -> Path:
    """Cache author avatars by URL; reject redirects outside trusted image CDNs."""
    def validate(value):
        parsed = urllib.parse.urlsplit(value)
        host = (parsed.hostname or "").lower()
        if (parsed.scheme != "https" or parsed.username or parsed.password
                or parsed.port not in (None, 443)
                or not _host_matches(host, AVATAR_ALLOWED_HOSTS)):
            raise DownloadError(
                "作者头像地址必须来自 HTTPS twimg.com / cdninstagram.com / fbcdn.net / xhscdn.com"
            )
    validate(url)
    class Redirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            validate(newurl)
            return super().redirect_request(req, fp, code, msg, headers, newurl)
    directory = MEDIA_DIR / "avatars"
    directory.mkdir(parents=True, exist_ok=True)
    stem = hashlib.sha256(url.encode()).hexdigest()
    for ext in (".jpg", ".png", ".webp", ".gif"):
        cached = directory / (stem + ext)
        if cached.is_file() and cached.stat().st_size:
            return cached
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.build_opener(Redirect()).open(req, timeout=30) as resp:
        mime = resp.headers.get_content_type()
        ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}.get(mime)
        data = resp.read(5 * 1024 * 1024 + 1)
        if not ext or not data or len(data) > 5 * 1024 * 1024:
            raise DownloadError("头像不是支持的图片，或超过 5 MB")
    import tempfile
    with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
        tmp.write(data)
        temporary = Path(tmp.name)
    target = directory / (stem + ext)
    temporary.replace(target)
    return target


def is_threads_post_id(post_id: str | None) -> bool:
    return bool(post_id and post_id.startswith(THREADS_ID_PREFIX) and len(post_id) > len(THREADS_ID_PREFIX))


def is_threads_share_id(post_id: str | None) -> bool:
    return bool(
        post_id
        and post_id.startswith(THREADS_SHARE_PREFIX)
        and len(post_id) > len(THREADS_SHARE_PREFIX)
    )


def threads_shortcode(post_id: str | None) -> str | None:
    if not is_threads_post_id(post_id) or is_threads_share_id(post_id):
        return None
    assert post_id is not None
    return post_id[len(THREADS_ID_PREFIX):]


def parse_threads_share_url(url: str) -> str | None:
    """Parse a Threads /share/<token> URL into its share token. HTTPS full-match only."""
    if not url:
        return None
    match = THREADS_SHARE_POST_RE.match(url.strip())
    return match.group(1) if match else None


def parse_threads_url(url: str) -> tuple[str, str | None] | None:
    """Parse a Threads post URL into (shortcode, handle_or_none). HTTPS full-match only."""
    if not url:
        return None
    cleaned = url.strip()
    match = THREADS_USER_POST_RE.match(cleaned)
    if match:
        return match.group(2), match.group(1)
    match = THREADS_SHORT_POST_RE.match(cleaned)
    if match:
        return match.group(1), None
    return None


def is_xhs_post_id(post_id: str | None) -> bool:
    return bool(post_id and post_id.startswith(XHS_ID_PREFIX) and len(post_id) > len(XHS_ID_PREFIX))


def is_xhs_share_id(post_id: str | None) -> bool:
    return bool(
        post_id
        and post_id.startswith(XHS_SHARE_PREFIX)
        and len(post_id) > len(XHS_SHARE_PREFIX)
    )


def xhs_note_id(post_id: str | None) -> str | None:
    if not is_xhs_post_id(post_id) or is_xhs_share_id(post_id):
        return None
    assert post_id is not None
    return post_id[len(XHS_ID_PREFIX):]


def parse_xhs_url(url: str) -> str | None:
    """Parse a Xiaohongshu note URL into its 24-char hex note ID. HTTPS full-match only."""
    if not url:
        return None
    match = XHS_NOTE_RE.match(url.strip())
    return match.group(1).lower() if match else None


def parse_xhs_share_url(url: str) -> tuple[str, str] | None:
    """Parse an xhslink.com short share URL into (token, https_url)."""
    if not url:
        return None
    cleaned = url.strip()
    match = XHS_SHORT_RE.match(cleaned)
    if not match:
        return None
    parsed = urllib.parse.urlsplit(cleaned)
    https_url = urllib.parse.urlunsplit(
        ("https", parsed.netloc, parsed.path, parsed.query, "")
    )
    return match.group(1), https_url


def canonical_post_url(post_id: str, url: str | None = None) -> str:
    """Return a canonical HTTPS URL for an X, Threads, or Xiaohongshu post."""
    if is_xhs_share_id(post_id):
        parsed_share = parse_xhs_share_url(url or "")
        if parsed_share:
            return parsed_share[1]
        assert post_id is not None
        token = post_id[len(XHS_SHARE_PREFIX):]
        return f"https://xhslink.com/o/{token}"
    if is_xhs_post_id(post_id):
        nid = xhs_note_id(post_id)
        return _xhs_canonical_note_url(nid or "", url)
    if is_threads_share_id(post_id):
        assert post_id is not None
        token = post_id[len(THREADS_SHARE_PREFIX):]
        return f"https://www.threads.com/share/{token}"
    if is_threads_post_id(post_id):
        code = threads_shortcode(post_id)
        parsed = parse_threads_url(url or "")
        handle = parsed[1] if parsed else None
        if handle:
            return f"https://www.threads.com/@{handle}/post/{code}"
        return f"https://www.threads.com/t/{code}"
    return f"https://x.com/i/status/{post_id}"


def parse_tweet_id(url: str) -> str | None:
    if not url:
        return None
    url = url.strip()
    if url.isdigit():
        return url
    # Full-match only: reject any URL that merely *contains* an allowed platform
    # path (prevents SSRF via crafted hostnames).
    match = TWEET_ID_RE.match(url)
    if match:
        return match.group(1)
    threads_match = parse_threads_url(url)
    if threads_match:
        return f"{THREADS_ID_PREFIX}{threads_match[0]}"
    share_token = parse_threads_share_url(url)
    if share_token:
        return f"{THREADS_SHARE_PREFIX}{share_token}"
    xhs_id = parse_xhs_url(url)
    if xhs_id:
        return f"{XHS_ID_PREFIX}{xhs_id}"
    xhs_share = parse_xhs_share_url(url)
    if xhs_share:
        return f"{XHS_SHARE_PREFIX}{xhs_share[0]}"
    return None


def extract_supported_urls(text: str) -> list[str]:
    """Extract canonical HTTPS X, Threads, and Xiaohongshu URLs from raw share text.

    Keeps SSRF protection strict: embedded URLs inside another URL path (e.g.
    ``https://127.0.0.1/https://x.com/u/status/1``) are rejected by lookbehind
    and every normalized candidate is re-validated via :func:`parse_tweet_id`.
    """
    if not text:
        return []
    raw = text.strip()
    if not raw:
        return []

    candidates: list[tuple[int, str]] = []
    for m in _EXTRACT_X_RE.finditer(raw):
        handle = m.group(1) or "i"
        tid = m.group(2)
        candidates.append((m.start(), f"https://x.com/{handle}/status/{tid}"))
    for m in _EXTRACT_THREADS_RE.finditer(raw):
        handle = m.group(1)
        short_kind = (m.group(2) or "").lower()
        code = m.group(3)
        if handle:
            candidates.append((m.start(), f"https://www.threads.com/@{handle}/post/{code}"))
        else:
            candidates.append((m.start(), f"https://www.threads.com/{short_kind or 't'}/{code}"))
    for m in _EXTRACT_XHS_NOTE_RE.finditer(raw):
        normalized = re.sub(
            r"^https?://(?:www\.)?xiaohongshu\.com/",
            "https://www.xiaohongshu.com/",
            m.group(0),
            flags=re.IGNORECASE,
        )
        candidates.append((m.start(), normalized))
    for m in _EXTRACT_XHS_SHORT_RE.finditer(raw):
        candidates.append((m.start(), f"https://xhslink.com/{m.group(1)}"))

    candidates.sort(key=lambda pair: pair[0])

    seen: set[str] = set()
    out: list[str] = []
    for _, url in candidates:
        pid = parse_tweet_id(url)
        if not pid or pid in seen:
            continue
        seen.add(pid)
        out.append(url)

    for token in raw.replace(",", "\n").splitlines():
        cleaned = token.strip()
        if not _NUMERIC_TWEET_ID_RE.match(cleaned):
            continue
        candidate = f"https://x.com/i/status/{cleaned}"
        pid = parse_tweet_id(candidate)
        if pid and pid not in seen:
            seen.add(pid)
            out.append(candidate)

    return out


def _http_get(url: str, timeout: int = 30, user_agent: str = USER_AGENT) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": user_agent,
            "Accept": "application/json,image/*,*/*",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _iso_from_timestamp(ts) -> str | None:
    if isinstance(ts, bool) or not isinstance(ts, (int, float)):
        return None
    try:
        return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (OSError, OverflowError, ValueError):
        return None


def _parse_fxtwitter_payload(tweet_id: str, data: dict) -> dict | None:
    tw = data.get("tweet") or {}
    if not tw or (not tw.get("text") and not tw.get("author") and not tw.get("media")):
        return None
    author = tw.get("author") or {}
    media_obj = tw.get("media") or {}
    raw_media = media_obj.get("all") or (
        (media_obj.get("photos") or []) + (media_obj.get("videos") or [])
    )

    details: list[dict] = []
    duration = None
    poster = None
    for item in raw_media:
        if not isinstance(item, dict):
            continue
        mtype = item.get("type")
        if mtype == "photo" and item.get("url"):
            details.append({
                "kind": "image",
                "url": item["url"],
                "width": item.get("width"),
                "height": item.get("height"),
            })
        elif mtype in ("video", "gif"):
            variants = item.get("variants") or []
            mp4s = [
                v for v in variants
                if isinstance(v, dict) and v.get("content_type") == "video/mp4" and v.get("url")
            ]
            best_url = (
                sorted(mp4s, key=lambda v: v.get("bitrate", 0))[-1]["url"]
                if mp4s
                else item.get("url")
            )
            thumb = item.get("thumbnail_url")
            dur = item.get("duration")
            if duration is None and isinstance(dur, (int, float)) and not isinstance(dur, bool):
                duration = round(dur, 2)
            if poster is None and thumb:
                poster = thumb
            if best_url:
                details.append({
                    "kind": "video",
                    "url": best_url,
                    "poster": thumb,
                    "duration_ms": int(dur * 1000) if isinstance(dur, (int, float)) and not isinstance(dur, bool) else None,
                    "width": item.get("width"),
                    "height": item.get("height"),
                    "variants": variants,
                })

    verification = author.get("verification") or {}
    return {
        "id": tweet_id,
        "url": f"https://x.com/i/status/{tweet_id}",
        "text": tw.get("text") or "",
        "lang": tw.get("lang"),
        "created_at": _iso_from_timestamp(tw.get("created_timestamp")) or tw.get("created_at"),
        "favorite_count": tw.get("likes") or 0,
        "reply_count": tw.get("replies") or 0,
        "author_name": author.get("name"),
        "author_handle": author.get("screen_name"),
        "author_avatar": author.get("avatar_url"),
        "author_verified": bool(verification.get("verified")),
        "duration": duration,
        "poster_url": poster,
        "media": details,
    }


def _parse_vxtwitter_payload(tweet_id: str, data: dict) -> dict | None:
    if not data or (
        not data.get("text")
        and not data.get("user_screen_name")
        and not data.get("media_extended")
    ):
        return None

    details: list[dict] = []
    duration = None
    poster = None
    for item in data.get("media_extended") or []:
        if not isinstance(item, dict):
            continue
        mtype = item.get("type")
        size = item.get("size") or {}
        if mtype == "image" and item.get("url"):
            details.append({
                "kind": "image",
                "url": item["url"],
                "width": size.get("width"),
                "height": size.get("height"),
            })
        elif mtype in ("video", "gif") and item.get("url"):
            dur_ms = item.get("duration_millis")
            thumb = item.get("thumbnail_url")
            if duration is None and isinstance(dur_ms, (int, float)) and not isinstance(dur_ms, bool):
                duration = round(dur_ms / 1000, 2)
            if poster is None and thumb:
                poster = thumb
            details.append({
                "kind": "video",
                "url": item["url"],
                "poster": thumb,
                "duration_ms": dur_ms,
                "width": size.get("width"),
                "height": size.get("height"),
            })

    return {
        "id": tweet_id,
        "url": f"https://x.com/i/status/{tweet_id}",
        "text": data.get("text") or "",
        "lang": data.get("lang"),
        "created_at": _iso_from_timestamp(data.get("date_epoch")) or data.get("date"),
        "favorite_count": data.get("likes") or 0,
        "reply_count": data.get("replies") or 0,
        "author_name": data.get("user_name"),
        "author_handle": data.get("user_screen_name"),
        "author_avatar": data.get("user_profile_image_url"),
        "author_verified": False,
        "duration": duration,
        "poster_url": poster,
        "media": details,
    }


def _fetch_fxtwitter_meta(tweet_id: str) -> dict | None:
    try:
        raw = _http_get(
            FXTWITTER_URL.format(tid=tweet_id), timeout=20, user_agent=API_USER_AGENT
        )
        if not raw:
            return None
        return _parse_fxtwitter_payload(tweet_id, json.loads(raw))
    except Exception:  # noqa: BLE001 - try next metadata source
        return None


def _fetch_vxtwitter_meta(tweet_id: str) -> dict | None:
    try:
        raw = _http_get(
            VXTWITTER_URL.format(tid=tweet_id), timeout=20, user_agent=API_USER_AGENT
        )
        if not raw:
            return None
        return _parse_vxtwitter_payload(tweet_id, json.loads(raw))
    except Exception:  # noqa: BLE001 - try next metadata source
        return None


def _fetch_note_full_text(tweet_id: str) -> str | None:
    """Fetch the full body of an X Premium long-form (Note) tweet.

    The syndication endpoint truncates Note tweets at ~280 chars and only
    exposes the note id. The anonymous GraphQL endpoint returns the complete
    text under ``note_tweet.note_tweet_results.result.text``. Returns None on
    any failure so callers can safely fall back to the truncated text.
    """
    try:
        # 1. anonymous guest token
        req = urllib.request.Request(
            "https://api.twitter.com/1.1/guest/activate.json",
            method="POST",
            headers={
                "User-Agent": USER_AGENT,
                "Authorization": f"Bearer {GRAPHQL_BEARER}",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            guest_token = json.loads(resp.read()).get("guest_token")
        if not guest_token:
            return None

        # 2. TweetResultByRestId query (same id yt-dlp uses)
        variables = {
            "tweetId": tweet_id,
            "withCommunity": False,
            "includePromotedContent": False,
            "withVoice": False,
        }
        params = urllib.parse.urlencode({
            "variables": json.dumps(variables, separators=(",", ":")),
            "features": json.dumps(GRAPHQL_FEATURES, separators=(",", ":")),
        })
        url = (
            "https://x.com/i/api/graphql/2ICDjqPd81tulZcYrtpTuQ"
            f"/TweetResultByRestId?{params}"
        )
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Authorization": f"Bearer {GRAPHQL_BEARER}",
                "x-guest-token": guest_token,
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read())

        result = (payload.get("data") or {}).get("tweetResult", {}).get("result") or {}
        note = result.get("note_tweet") or {}
        note_result = (note.get("note_tweet_results") or {}).get("result") or {}
        text = note_result.get("text")
        return text or None
    except Exception:  # noqa: BLE001 - fall back to truncated text
        return None


def _fetch_syndication_meta(tweet_id: str) -> dict | None:
    """Fetch tweet metadata from Twitter's legacy public syndication endpoint."""
    try:
        raw = _http_get(SYNDICATION_URL.format(tid=tweet_id))
    except Exception:  # noqa: BLE001 - fall back to next source / yt-dlp
        return None

    if not raw:
        return None
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None
    if not data or not data.get("text") and not data.get("user"):
        return None

    user = data.get("user") or {}
    video = data.get("video") or {}
    photos = data.get("photos") or []

    # mediaDetails is richer: it lists every attachment in order.
    details = []
    for item in data.get("mediaDetails") or []:
        if item.get("type") == "photo" and item.get("media_url_https"):
            details.append({
                "kind": "image",
                "url": item["media_url_https"],
                "width": item.get("original_info", {}).get("width"),
                "height": item.get("original_info", {}).get("height"),
            })
        elif item.get("type") in ("video", "animated_gif"):
            variants = ((item.get("video_info") or {}).get("variants") or [])
            mp4s = [v for v in variants if v.get("content_type") == "video/mp4"]
            if mp4s:
                best = sorted(mp4s, key=lambda v: v.get("bitrate", 0))[-1]
                details.append({
                    "kind": "video",
                    "url": best["url"],
                    "poster": item.get("media_url_https"),
                    "duration_ms": (item.get("video_info") or {}).get("duration_millis"),
                    "aspect": item.get("original_info"),
                })

    if not details:
        for photo in photos:
            if photo.get("url"):
                details.append({"kind": "image", "url": photo["url"]})
        if video:
            details.append({
                "kind": "video",
                "poster": video.get("poster"),
                "duration_ms": video.get("durationMs"),
                "variants": video.get("variants") or [],
            })

    duration = None
    if video.get("durationMs"):
        duration = round(video["durationMs"] / 1000, 2)
    poster = video.get("poster")

    text = data.get("text") or ""
    # Long-form (Note) tweets: syndication truncates the body; fetch full text.
    if data.get("note_tweet"):
        full = _fetch_note_full_text(tweet_id)
        if full:
            text = full

    return {
        "id": tweet_id,
        "url": f"https://x.com/i/status/{tweet_id}",
        "text": text,
        "lang": data.get("lang"),
        "created_at": data.get("created_at"),
        "favorite_count": data.get("favorite_count") or 0,
        "reply_count": data.get("conversation_count") or 0,
        "author_name": user.get("name"),
        "author_handle": user.get("screen_name"),
        "author_avatar": user.get("profile_image_url_https"),
        "author_verified": bool(user.get("is_blue_verified")),
        "duration": duration,
        "poster_url": poster,
        "media": details,
    }


def _normalize_lang(value: str | None) -> str | None:
    if not value or not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    base = re.split(r"[-_]", cleaned, maxsplit=1)[0].lower()
    return base or None


def _parse_iso_duration(value: str | None) -> float | None:
    if not value or not isinstance(value, str):
        return None
    match = ISO_DURATION_RE.search(value)
    if not match:
        return None
    hours = float(match.group("h") or 0)
    minutes = float(match.group("m") or 0)
    seconds = float(match.group("s") or 0)
    total = hours * 3600 + minutes * 60 + seconds
    return round(total, 2) if total > 0 else None


def _threads_dash_duration(manifest: str | None) -> float | None:
    if not manifest or not isinstance(manifest, str):
        return None
    match = DASH_DURATION_RE.search(manifest)
    if not match:
        return None
    return _parse_iso_duration(match.group(1))


def _best_threads_image(image_versions2: dict | None) -> dict | None:
    if not isinstance(image_versions2, dict):
        return None
    candidates = [
        c for c in (image_versions2.get("candidates") or [])
        if isinstance(c, dict) and c.get("url")
    ]
    if not candidates:
        return None
    best = max(
        candidates,
        key=lambda c: ((c.get("width") or 0) * (c.get("height") or 0), c.get("width") or 0),
    )
    return {
        "url": best["url"],
        "width": best.get("width"),
        "height": best.get("height"),
    }


def _extract_threads_media_item(
    item: dict,
    position: int,
) -> tuple[dict | None, str | None, float | None]:
    """Convert one Threads post or carousel item into Keptra's normalized media dict."""
    if not isinstance(item, dict):
        return None, None, None

    thumb_info = _best_threads_image(item.get("image_versions2"))
    thumb_url = thumb_info["url"] if thumb_info else None

    raw_videos = [
        v for v in (item.get("video_versions") or [])
        if isinstance(v, dict) and v.get("url")
    ]
    if raw_videos:
        variants = []
        seen_urls: set[str] = set()
        for v in raw_videos:
            vurl = v["url"]
            if vurl in seen_urls:
                continue
            seen_urls.add(vurl)
            w = v.get("width") or item.get("original_width")
            h = v.get("height") or item.get("original_height")
            variants.append({
                "content_type": "video/mp4",
                "url": vurl,
                "width": w,
                "height": h,
                "bitrate": (w or 0) * (h or 0),
            })
        best_v = max(
            variants,
            key=lambda v: ((v.get("width") or 0) * (v.get("height") or 0), v.get("height") or 0),
        )
        duration = _threads_dash_duration(item.get("video_dash_manifest"))
        if duration is None:
            raw_dur = item.get("video_duration")
            if isinstance(raw_dur, (int, float)) and not isinstance(raw_dur, bool) and raw_dur > 0:
                duration = round(float(raw_dur), 2)
        media_item = {
            "kind": "video",
            "url": best_v["url"],
            "poster": thumb_url,
            "duration": duration,
            "duration_ms": int(duration * 1000) if duration is not None else None,
            "width": best_v.get("width") or item.get("original_width"),
            "height": best_v.get("height") or item.get("original_height"),
            "variants": variants,
            "position": position,
        }
        return media_item, thumb_url, duration

    if thumb_info:
        media_item = {
            "kind": "image",
            "url": thumb_info["url"],
            "width": thumb_info.get("width") or item.get("original_width"),
            "height": thumb_info.get("height") or item.get("original_height"),
            "position": position,
        }
        return media_item, None, None

    giphy = item.get("giphy_media_info")
    if isinstance(giphy, dict):
        images = giphy.get("images") or {}
        for key in ("original", "fixed_height", "downsized"):
            cand = images.get(key)
            if isinstance(cand, dict) and (cand.get("webp") or cand.get("url")):
                media_item = {
                    "kind": "image",
                    "url": cand.get("url") or cand.get("webp"),
                    "width": int(cand["width"]) if str(cand.get("width", "")).isdigit() else None,
                    "height": int(cand["height"]) if str(cand.get("height", "")).isdigit() else None,
                    "position": position,
                }
                return media_item, None, None

    return None, None, None


def _threads_post_text(post: dict) -> str:
    caption = post.get("caption")
    if isinstance(caption, dict) and isinstance(caption.get("text"), str) and caption["text"]:
        return caption["text"]
    text_info = post.get("text_post_app_info") or {}
    fragments = (text_info.get("text_fragments") or {}).get("fragments") or []
    parts: list[str] = []
    for frag in fragments:
        if not isinstance(frag, dict):
            continue
        if isinstance(frag.get("plaintext"), str) and frag["plaintext"]:
            parts.append(frag["plaintext"])
        elif isinstance(frag.get("link_fragment"), dict):
            lf = frag["link_fragment"]
            val = lf.get("display_text") or lf.get("uri")
            if isinstance(val, str) and val:
                parts.append(val)
    return "".join(parts).strip()


def _parse_threads_post_payload(
    shortcode: str,
    post: dict,
    fallback_url: str | None = None,
) -> dict | None:
    if not isinstance(post, dict):
        return None
    user = post.get("user") if isinstance(post.get("user"), dict) else {}
    text = _threads_post_text(post)

    details: list[dict] = []
    poster: str | None = None
    duration: float | None = None

    carousel = post.get("carousel_media")
    if isinstance(carousel, list) and carousel:
        for idx, item in enumerate(carousel):
            media_item, item_poster, item_duration = _extract_threads_media_item(item, idx)
            if media_item:
                details.append(media_item)
            if poster is None and item_poster:
                poster = item_poster
            if duration is None and item_duration is not None:
                duration = item_duration
    else:
        media_item, item_poster, item_duration = _extract_threads_media_item(post, 0)
        if media_item:
            details.append(media_item)
        if item_poster:
            poster = item_poster
        if item_duration is not None:
            duration = item_duration

    if not text and not details and not user.get("username"):
        return None

    handle = user.get("username")
    if handle:
        canonical = f"https://www.threads.com/@{handle}/post/{shortcode}"
    else:
        canonical = fallback_url or f"https://www.threads.com/t/{shortcode}"

    text_info = post.get("text_post_app_info") or {}
    reply_count = text_info.get("direct_reply_count")
    if isinstance(reply_count, bool) or not isinstance(reply_count, int):
        reply_count = 0
    like_count = post.get("like_count")
    if isinstance(like_count, bool) or not isinstance(like_count, int):
        like_count = 0

    return {
        "id": f"{THREADS_ID_PREFIX}{shortcode}",
        "url": canonical,
        "text": text,
        "lang": _normalize_lang(
            post.get("detected_language") or post.get("original_lang_for_translations")
        ),
        "created_at": _iso_from_timestamp(post.get("taken_at")),
        "favorite_count": like_count,
        "reply_count": reply_count,
        "author_name": user.get("full_name") or handle,
        "author_handle": handle,
        "author_avatar": user.get("profile_pic_url"),
        "author_verified": bool(user.get("is_verified")),
        "duration": duration,
        "poster_url": poster,
        "media": details,
        "platform": "threads",
    }


def _score_threads_post_node(node: dict) -> int:
    score = 0
    if isinstance(node.get("user"), dict) and node["user"].get("username"):
        score += 4
    if node.get("carousel_media"):
        score += 5
    if node.get("video_versions"):
        score += 5
    if (node.get("image_versions2") or {}).get("candidates"):
        score += 4
    if (node.get("caption") or {}).get("text"):
        score += 3
    if node.get("text_post_app_info"):
        score += 2
    if node.get("taken_at") is not None:
        score += 2
    if node.get("video_dash_manifest"):
        score += 2
    return score


def _extract_threads_post_from_html(html: str, shortcode: str) -> dict | None:
    """Find the richest embedded JSON post object matching ``shortcode`` in Threads SSR HTML."""
    best_node: dict | None = None
    best_score = -1

    def walk(node) -> None:
        nonlocal best_node, best_score
        if isinstance(node, dict):
            if node.get("code") == shortcode and isinstance(node.get("user"), dict):
                score = _score_threads_post_node(node)
                if score > best_score:
                    best_score = score
                    best_node = node
            for value in node.values():
                if isinstance(value, (dict, list)):
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                if isinstance(item, (dict, list)):
                    walk(item)

    for match in JSON_SCRIPT_RE.finditer(html):
        raw = match.group(1)
        if shortcode not in raw:
            continue
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            continue
        walk(parsed)

    return best_node


def _parse_threads_og_fallback(
    shortcode: str,
    html: str,
    fallback_url: str | None = None,
) -> dict | None:
    """Fallback metadata parser using OpenGraph tags if embedded SSR JSON is absent."""
    og: dict[str, str] = {}
    for tag in META_TAG_RE.findall(html):
        attrs: dict[str, str] = {}
        for k, v1, v2 in META_ATTR_RE.findall(tag):
            attrs[k.lower()] = html_lib.unescape(v1 if v1 != "" else v2)
        prop = attrs.get("property") or attrs.get("name")
        content = attrs.get("content")
        if prop and content and prop.startswith("og:") and prop not in og:
            og[prop] = content

    title = og.get("og:title") or ""
    desc = og.get("og:description") or ""
    image = og.get("og:image")
    video = og.get("og:video") or og.get("og:video:secure_url")
    if not desc and not image and not video:
        return None

    handle = None
    author_name = None
    m_title = re.match(r"^(.*?)\s*\(@([A-Za-z0-9._]+)\)", title)
    if m_title:
        author_name = m_title.group(1).strip() or None
        handle = m_title.group(2)
    else:
        parsed_url = parse_threads_url(fallback_url or "")
        if parsed_url and parsed_url[1]:
            handle = parsed_url[1]

    media: list[dict] = []
    poster: str | None = None
    if video:
        media.append({"kind": "video", "url": video, "poster": image, "position": 0})
        poster = image
    elif image and not image.endswith("/static/images/"):
        media.append({"kind": "image", "url": image, "position": 0})

    canonical = (
        f"https://www.threads.com/@{handle}/post/{shortcode}"
        if handle
        else (fallback_url or f"https://www.threads.com/t/{shortcode}")
    )
    return {
        "id": f"{THREADS_ID_PREFIX}{shortcode}",
        "url": canonical,
        "text": desc,
        "lang": None,
        "created_at": None,
        "favorite_count": 0,
        "reply_count": 0,
        "author_name": author_name or handle,
        "author_handle": handle,
        "author_avatar": None,
        "author_verified": False,
        "duration": None,
        "poster_url": poster,
        "media": media,
        "platform": "threads",
    }


def _fetch_threads_html(
    url: str,
    *,
    use_cookies: bool = False,
    user_agent: str | None = None,
    timeout: int = 25,
) -> tuple[str | None, str]:
    """Fetch a Threads post HTML page while restricting redirects to threads.com/threads.net."""
    def validate(target: str) -> None:
        parsed = urllib.parse.urlsplit(target)
        host = (parsed.hostname or "").lower()
        if (parsed.scheme != "https" or parsed.username or parsed.password
                or parsed.port not in (None, 443)
                or not _host_matches(host, THREADS_HOSTS)):
            raise DownloadError("Threads 链接必须来自 HTTPS threads.com / threads.net")

    validate(url)

    class _SafeRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            resolved = urllib.parse.urljoin(req.full_url, newurl)
            validate(resolved)
            return super().redirect_request(req, fp, code, msg, headers, resolved)

    handlers: list[urllib.request.BaseHandler] = [_SafeRedirect()]
    if use_cookies and COOKIES_PATH.exists() and COOKIES_PATH.stat().st_size > 0:
        try:
            jar = http.cookiejar.MozillaCookieJar(str(COOKIES_PATH))
            jar.load(ignore_discard=True, ignore_expires=True)
            handlers.append(urllib.request.HTTPCookieProcessor(jar))
        except Exception:  # noqa: BLE001 - ignore malformed cookies and continue
            pass

    ua = user_agent or USER_AGENT
    headers = {
        "User-Agent": ua,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }
    if user_agent is None:
        headers.update({
            "Sec-Fetch-Dest": "document",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Site": "none",
            "Sec-Fetch-User": "?1",
            "Upgrade-Insecure-Requests": "1",
        })

    opener = urllib.request.build_opener(*handlers)
    req = urllib.request.Request(url, headers=headers)
    with opener.open(req, timeout=timeout) as resp:
        final_url = resp.geturl()
        body = resp.read().decode("utf-8", errors="replace")
    return body, final_url


def fetch_threads_meta(post_id: str, url: str | None = None) -> dict | None:
    """Fetch normalized metadata for a Threads post (threads.com / threads.net, including /share/)."""
    share_token: str | None = None
    shortcode = threads_shortcode(post_id)
    parsed_handle: str | None = None

    if is_threads_share_id(post_id):
        share_token = post_id[len(THREADS_SHARE_PREFIX):]
    elif shortcode:
        parsed = parse_threads_url(url or "")
        parsed_handle = parsed[1] if parsed else None
    else:
        share_token = parse_threads_share_url(url or post_id)
        if not share_token:
            parsed = parse_threads_url(url or post_id)
            if not parsed:
                return None
            shortcode, parsed_handle = parsed

    if share_token:
        target_url = f"https://www.threads.com/share/{share_token}"
    elif parsed_handle:
        target_url = f"https://www.threads.com/@{parsed_handle}/post/{shortcode}"
    else:
        target_url = f"https://www.threads.com/t/{shortcode}"

    attempts: list[tuple[bool, str | None]] = [(False, None)]
    if COOKIES_PATH.exists() and COOKIES_PATH.stat().st_size > 0:
        attempts.append((True, None))
    attempts.append((False, GOOGLEBOT_USER_AGENT))

    og_candidate: dict | None = None
    for use_cookies, ua in attempts:
        try:
            html, final_url = _fetch_threads_html(
                target_url, use_cookies=use_cookies, user_agent=ua
            )
        except Exception:  # noqa: BLE001 - try next strategy
            continue
        if not html:
            continue
        if "error=invalid_post" in final_url:
            return None

        resolved_code = shortcode
        resolved_parsed = parse_threads_url(final_url)
        if resolved_parsed:
            resolved_code = resolved_parsed[0]
        if not resolved_code:
            continue

        post_node = _extract_threads_post_from_html(html, resolved_code)
        if post_node:
            meta = _parse_threads_post_payload(resolved_code, post_node, fallback_url=final_url)
            if meta:
                return meta
        if og_candidate is None:
            og_candidate = _parse_threads_og_fallback(resolved_code, html, fallback_url=final_url)

    return og_candidate


def _ensure_https(url: str | None) -> str | None:
    if not url or not isinstance(url, str):
        return None
    cleaned = url.strip()
    if cleaned.startswith("//"):
        return "https:" + cleaned
    if cleaned.startswith("http://"):
        return "https://" + cleaned[len("http://"):]
    return cleaned if cleaned.startswith("https://") else None


def _parse_cn_count(value) -> int:
    if isinstance(value, bool) or value is None:
        return 0
    if isinstance(value, (int, float)):
        return max(0, int(value))
    text = str(value).strip().replace(",", "").replace("+", "")
    if not text:
        return 0
    mult = 1
    if text.endswith("万") or text.lower().endswith("w"):
        mult = 10_000
        text = text[:-1]
    elif text.endswith("千") or text.lower().endswith("k"):
        mult = 1_000
        text = text[:-1]
    try:
        return max(0, int(round(float(text) * mult)))
    except ValueError:
        return 0


def _xhs_canonical_note_url(note_id: str, source_url: str | None = None) -> str:
    base = f"https://www.xiaohongshu.com/explore/{note_id}"
    if not source_url:
        return base
    try:
        qs = urllib.parse.parse_qs(urllib.parse.urlsplit(source_url).query)
    except Exception:  # noqa: BLE001
        return base
    kept: dict[str, str] = {}
    for key in ("xsec_token", "xsec_source"):
        vals = qs.get(key)
        if vals and vals[0]:
            kept[key] = vals[0]
    if not kept:
        return base
    return f"{base}?{urllib.parse.urlencode(kept)}"


def _xhs_discovery_url(note_id: str, source_url: str | None = None) -> str:
    base = f"https://www.xiaohongshu.com/discovery/item/{note_id}"
    if not source_url:
        return base
    try:
        qs = urllib.parse.parse_qs(urllib.parse.urlsplit(source_url).query)
    except Exception:  # noqa: BLE001
        return base
    kept: dict[str, str] = {}
    for key in ("xsec_token", "xsec_source"):
        vals = qs.get(key)
        if vals and vals[0]:
            kept[key] = vals[0]
    if not kept:
        return base
    return f"{base}?{urllib.parse.urlencode(kept)}"


def _parse_js_object(raw: str) -> dict | None:
    cleaned = raw.strip().rstrip(";")
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    try:
        from yt_dlp.utils import js_to_json
        return json.loads(js_to_json(cleaned))
    except Exception:  # noqa: BLE001 - fall back to lightweight undefined replacement
        pass
    normalized = re.sub(r"(?<=[:\[,\s])undefined\b", "null", cleaned)
    try:
        return json.loads(normalized)
    except json.JSONDecodeError:
        return None


def _extract_xhs_note_from_html(html: str, note_id: str | None = None) -> dict | None:
    """Extract note dict from Xiaohongshu mobile or desktop window.__INITIAL_STATE__."""
    match = XHS_INITIAL_STATE_RE.search(html)
    if not match:
        return None
    state = _parse_js_object(match.group(1))
    if not isinstance(state, dict):
        return None

    # 1) Mobile H5 SSR payload: state.noteData.data.noteData
    mobile_note = ((state.get("noteData") or {}).get("data") or {}).get("noteData")
    if isinstance(mobile_note, dict) and (
        mobile_note.get("noteId")
        or mobile_note.get("imageList")
        or mobile_note.get("video")
        or mobile_note.get("title")
        or mobile_note.get("desc")
    ):
        return mobile_note

    # 2) Desktop SSR payload: state.note.noteDetailMap[note_id].note
    detail_map = (state.get("note") or {}).get("noteDetailMap")
    if isinstance(detail_map, dict):
        if note_id and isinstance(detail_map.get(note_id), dict):
            desktop_note = detail_map[note_id].get("note")
            if isinstance(desktop_note, dict) and desktop_note:
                return desktop_note
        for entry in detail_map.values():
            if isinstance(entry, dict) and isinstance(entry.get("note"), dict):
                cand = entry["note"]
                if cand.get("noteId") or cand.get("imageList") or cand.get("video"):
                    return cand

    return None


def _best_xhs_image_url(item: dict) -> str | None:
    if not isinstance(item, dict):
        return None
    for key in ("urlDefault", "url"):
        val = _ensure_https(item.get(key))
        if val:
            return val
    info_list = item.get("infoList") or []
    preferred_scenes = ("WB_DFT", "H5_DTL", "WB_PRV", "H5_PRV")
    by_scene = {
        entry.get("imageScene"): _ensure_https(entry.get("url"))
        for entry in info_list
        if isinstance(entry, dict) and entry.get("url")
    }
    for scene in preferred_scenes:
        if by_scene.get(scene):
            return by_scene[scene]
    for entry in info_list:
        if isinstance(entry, dict):
            val = _ensure_https(entry.get("url"))
            if val:
                return val
    return _ensure_https(item.get("urlPre"))


def _parse_xhs_note_payload(
    note: dict,
    *,
    fallback_note_id: str | None = None,
    source_url: str | None = None,
) -> dict | None:
    if not isinstance(note, dict):
        return None
    nid = str(note.get("noteId") or note.get("id") or fallback_note_id or "").strip().lower()
    if not nid:
        return None

    title = (note.get("title") or "").strip()
    raw_desc = (note.get("desc") or "").strip()
    desc = XHS_TOPIC_TAG_RE.sub(r"#\1", raw_desc).strip()
    if title and desc and title not in desc:
        text = f"{title}\n\n{desc}"
    else:
        text = desc or title

    user = note.get("user") if isinstance(note.get("user"), dict) else {}
    nickname = (user.get("nickname") or user.get("nickName") or "").strip() or None
    user_id = (user.get("userId") or "").strip() or None
    avatar = _ensure_https(user.get("avatar"))
    verified = bool(user.get("redOfficialVerifyType"))

    interact = note.get("interactInfo") if isinstance(note.get("interactInfo"), dict) else {}
    likes = _parse_cn_count(interact.get("likedCount") if "likedCount" in interact else note.get("likes"))
    replies = _parse_cn_count(interact.get("commentCount") if "commentCount" in interact else note.get("comments"))

    raw_time = note.get("time") or note.get("lastUpdateTime")
    created_at = None
    if isinstance(raw_time, (int, float)) and not isinstance(raw_time, bool) and raw_time > 0:
        ts = raw_time / 1000.0 if raw_time > 1e11 else float(raw_time)
        created_at = _iso_from_timestamp(ts)

    image_list = [i for i in (note.get("imageList") or []) if isinstance(i, dict)]
    poster_url = _best_xhs_image_url(image_list[0]) if image_list else None

    video_obj = note.get("video") if isinstance(note.get("video"), dict) else {}
    media_obj = video_obj.get("media") if isinstance(video_obj.get("media"), dict) else {}
    stream_map = media_obj.get("stream") if isinstance(media_obj.get("stream"), dict) else {}
    video_meta = media_obj.get("video") if isinstance(media_obj.get("video"), dict) else {}
    consumer = video_obj.get("consumer") if isinstance(video_obj.get("consumer"), dict) else {}
    # Mobile H5 payloads often put original video width/height inside JSON-encoded mediaV2.
    media_v2_video: dict = {}
    raw_media_v2 = video_obj.get("mediaV2")
    if isinstance(raw_media_v2, str) and raw_media_v2.strip().startswith("{"):
        try:
            parsed_v2 = json.loads(raw_media_v2)
            if isinstance(parsed_v2, dict) and isinstance(parsed_v2.get("video"), dict):
                media_v2_video = parsed_v2["video"]
        except json.JSONDecodeError:
            pass

    orig_w = video_meta.get("width") or media_v2_video.get("width")
    orig_h = video_meta.get("height") or media_v2_video.get("height")

    variants: list[dict] = []
    seen_vurls: set[str] = set()
    duration: float | None = None

    raw_vid_dur = video_meta.get("duration") or media_v2_video.get("duration")
    if isinstance(raw_vid_dur, (int, float)) and not isinstance(raw_vid_dur, bool) and raw_vid_dur > 0:
        duration = round(float(raw_vid_dur), 2)

    # Collect H.264 first (universal browser/mobile playback), then H.265 / AV1.
    for codec_rank, codec_key in ((2, "h264"), (1, "h265"), (0, "av1")):
        streams = stream_map.get(codec_key) or []
        if not isinstance(streams, list):
            continue
        for s in streams:
            if not isinstance(s, dict):
                continue
            dur_ms = s.get("duration") or s.get("videoDuration")
            if duration is None and isinstance(dur_ms, (int, float)) and not isinstance(dur_ms, bool) and dur_ms > 0:
                duration = round(float(dur_ms) / 1000.0, 2)
            w = s.get("width")
            h = s.get("height")
            br = s.get("avgBitrate") or s.get("videoBitrate") or ((w or 0) * (h or 0))
            urls = [s.get("masterUrl")] + list(s.get("backupUrls") or [])
            for raw_u in urls:
                vurl = _ensure_https(raw_u)
                if not vurl or vurl in seen_vurls:
                    continue
                seen_vurls.add(vurl)
                variants.append({
                    "content_type": "video/mp4",
                    "url": vurl,
                    "width": w,
                    "height": h,
                    "bitrate": int(br) if isinstance(br, (int, float)) else 0,
                    "codec_rank": codec_rank,
                })

    origin_key = consumer.get("originVideoKey")
    if isinstance(origin_key, str) and origin_key.strip():
        origin_url = f"https://sns-video-bd.xhscdn.com/{origin_key.lstrip('/')}"
        if origin_url not in seen_vurls:
            seen_vurls.add(origin_url)
            variants.append({
                "content_type": "video/mp4",
                "url": origin_url,
                "width": orig_w,
                "height": orig_h,
                "bitrate": 50_000_000,
                "codec_rank": 3,
            })

    media_items: list[dict] = []
    if variants:
        best_v = sorted(
            variants,
            key=lambda v: (v.get("codec_rank", 0), v.get("bitrate", 0)),
        )[-1]
        media_items.append({
            "kind": "video",
            "url": best_v["url"],
            "poster": poster_url,
            "duration": duration,
            "duration_ms": int(duration * 1000) if duration is not None else None,
            "width": best_v.get("width") or orig_w,
            "height": best_v.get("height") or orig_h,
            "variants": variants,
            "position": 0,
        })
    else:
        for idx, img in enumerate(image_list):
            img_url = _best_xhs_image_url(img)
            if img_url:
                media_items.append({
                    "kind": "image",
                    "url": img_url,
                    "width": img.get("width"),
                    "height": img.get("height"),
                    "position": idx,
                })

    if not text and not media_items:
        return None

    return {
        "id": f"{XHS_ID_PREFIX}{nid}",
        "url": _xhs_canonical_note_url(nid, source_url),
        "text": text,
        "lang": "zh",
        "created_at": created_at,
        "favorite_count": likes,
        "reply_count": replies,
        "author_name": nickname or user_id,
        "author_handle": nickname or user_id,
        "author_avatar": avatar,
        "author_verified": verified,
        "duration": duration,
        "poster_url": poster_url if variants else None,
        "media": media_items,
        "platform": "xiaohongshu",
    }


def _fetch_xhs_html(
    url: str,
    *,
    use_cookies: bool = False,
    user_agent: str = MOBILE_SAFARI_USER_AGENT,
    timeout: int = 25,
) -> tuple[str | None, str]:
    """Fetch a Xiaohongshu note page while restricting redirects to xhslink.com / xiaohongshu.com."""
    def validate(target: str) -> None:
        parsed = urllib.parse.urlsplit(target)
        host = (parsed.hostname or "").lower()
        if (parsed.scheme not in ("https", "http") or parsed.username or parsed.password
                or parsed.port not in (None, 80, 443)
                or not _host_matches(host, XHS_HOSTS)):
            raise DownloadError("小红书链接必须来自 xiaohongshu.com / xhslink.com")

    validate(url)

    class _SafeRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            resolved = urllib.parse.urljoin(req.full_url, newurl)
            validate(resolved)
            parsed = urllib.parse.urlsplit(resolved)
            if parsed.scheme == "http":
                resolved = urllib.parse.urlunsplit(
                    ("https", parsed.netloc, parsed.path, parsed.query, parsed.fragment)
                )
            return super().redirect_request(req, fp, code, msg, headers, resolved)

    handlers: list[urllib.request.BaseHandler] = [_SafeRedirect()]
    if use_cookies and COOKIES_PATH.exists() and COOKIES_PATH.stat().st_size > 0:
        try:
            jar = http.cookiejar.MozillaCookieJar(str(COOKIES_PATH))
            jar.load(ignore_discard=True, ignore_expires=True)
            handlers.append(urllib.request.HTTPCookieProcessor(jar))
        except Exception:  # noqa: BLE001
            pass

    headers = {
        "User-Agent": user_agent,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    opener = urllib.request.build_opener(*handlers)
    req = urllib.request.Request(url, headers=headers)
    with opener.open(req, timeout=timeout) as resp:
        final_url = resp.geturl()
        body = resp.read().decode("utf-8", errors="replace")
    return body, final_url


def fetch_xhs_meta(post_id: str, url: str | None = None) -> dict | None:
    """Fetch normalized metadata for a Xiaohongshu note (explore/discovery/xhslink.com)."""
    note_id = xhs_note_id(post_id)
    share_info = parse_xhs_share_url(url or "")
    if not note_id and not share_info:
        note_id = parse_xhs_url(url or post_id)
        if not note_id:
            share_info = parse_xhs_share_url(post_id)
            if not share_info and is_xhs_share_id(post_id):
                token = post_id[len(XHS_SHARE_PREFIX):]
                share_info = (token, f"https://xhslink.com/o/{token}")
    if not note_id and not share_info:
        return None

    targets: list[tuple[str, bool, str]] = []
    if share_info:
        targets.append((share_info[1], False, MOBILE_SAFARI_USER_AGENT))
        if COOKIES_PATH.exists() and COOKIES_PATH.stat().st_size > 0:
            targets.append((share_info[1], True, MOBILE_SAFARI_USER_AGENT))
    else:
        assert note_id is not None
        disc_url = _xhs_discovery_url(note_id, url)
        explore_url = _xhs_canonical_note_url(note_id, url)
        targets.append((disc_url, False, MOBILE_SAFARI_USER_AGENT))
        if COOKIES_PATH.exists() and COOKIES_PATH.stat().st_size > 0:
            targets.append((disc_url, True, MOBILE_SAFARI_USER_AGENT))
            targets.append((explore_url, True, USER_AGENT))
        targets.append((explore_url, False, USER_AGENT))

    for target_url, use_cookies, ua in targets:
        try:
            html, final_url = _fetch_xhs_html(
                target_url, use_cookies=use_cookies, user_agent=ua
            )
        except Exception:  # noqa: BLE001 - try next strategy
            continue
        if not html:
            continue

        # If redirected to /login?redirectPath=..., retry the unwrapped discovery URL on mobile UA.
        parsed_final = urllib.parse.urlsplit(final_url)
        if parsed_final.path.startswith("/login"):
            redir = (urllib.parse.parse_qs(parsed_final.query).get("redirectPath") or [None])[0]
            if redir:
                redir_https = _ensure_https(redir)
                redir_id = parse_xhs_url(redir_https or "")
                if redir_id:
                    try:
                        html, final_url = _fetch_xhs_html(
                            _xhs_discovery_url(redir_id, redir_https),
                            use_cookies=use_cookies,
                            user_agent=MOBILE_SAFARI_USER_AGENT,
                        )
                    except Exception:  # noqa: BLE001
                        continue

        resolved_id = parse_xhs_url(final_url) or note_id
        note_node = _extract_xhs_note_from_html(html or "", resolved_id)
        if note_node:
            meta = _parse_xhs_note_payload(
                note_node, fallback_note_id=resolved_id, source_url=final_url
            )
            if meta:
                return meta

    return None


def fetch_tweet_meta(tweet_id: str, url: str | None = None) -> dict | None:
    """Return normalised post metadata for X, Threads, or Xiaohongshu."""
    if is_xhs_post_id(tweet_id):
        return fetch_xhs_meta(tweet_id, url=url)
    if is_threads_post_id(tweet_id):
        return fetch_threads_meta(tweet_id, url=url)
    for fetcher in (_fetch_fxtwitter_meta, _fetch_vxtwitter_meta, _fetch_syndication_meta):
        meta = fetcher(tweet_id)
        if meta:
            return meta
    return None


def _pick_downloaded_file(info: dict, dest_dir: Path) -> Path | None:
    """从 yt-dlp 的返回值里挑出真正落盘的文件。

    `_filename` / `requested_downloads[].filepath` 可能为空或为旧版本遗留，
    而 `Path("")` 恰好是 `.`（cwd 存在，`.exists()` 为真），必须用 is_file 判定。
    """
    reported: list[str] = []
    for item in info.get("requested_downloads") or []:
        if isinstance(item, dict):
            filepath = item.get("filepath")
            if filepath:
                reported.append(str(filepath))
    if info.get("_filename"):
        reported.append(str(info["_filename"]))

    for value in reported:
        candidate = Path(value).expanduser()
        if candidate.is_file():
            return candidate.resolve()

    candidates = sorted(
        p for p in dest_dir.glob("video.*")
        if p.is_file() and p.suffix.lower() not in (".json", ".jpg", ".webp")
    )
    return candidates[0].resolve() if candidates else None


def _media_relative(path: Path) -> str:
    """媒体文件的库内相对路径（统一 POSIX 斜杠）；越界直接报错。"""
    try:
        return path.resolve().relative_to(MEDIA_DIR.resolve()).as_posix()
    except ValueError as exc:
        raise DownloadError(f"下载文件不在媒体目录内: {path}") from exc


def fetch_to_file(url: str, dest: Path, timeout: int = 90) -> int:
    """Stream a URL to disk; returns bytes written."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp, dest.open("wb") as fh:
        total = 0
        while True:
            chunk = resp.read(1 << 16)
            if not chunk:
                break
            fh.write(chunk)
            total += len(chunk)
    return total


def best_video_url(meta: dict) -> tuple[str | None, str | None]:
    """Pick the highest-bitrate mp4 plus a poster URL from syndication data."""
    poster = meta.get("poster_url")
    for item in meta.get("media") or []:
        if item.get("kind") == "video":
            if item.get("poster") and not poster:
                poster = item["poster"]
            if item.get("url"):
                return item["url"], poster
            variants = item.get("variants") or []
            mp4s = [v for v in variants if v.get("type") == "video/mp4"]
            if mp4s:
                return mp4s[-1]["src"], poster
    return None, poster


def image_urls(meta: dict) -> list[dict]:
    out = []
    for item in meta.get("media") or []:
        if item.get("kind") == "image" and item.get("url"):
            out.append(item)
    return out


def download_video(meta: dict, dest_dir: Path, settings: dict,
                   progress_cb=None) -> dict:
    """Download the tweet video with yt-dlp. Raises DownloadError on failure."""
    from yt_dlp import YoutubeDL

    dest_dir.mkdir(parents=True, exist_ok=True)
    url = meta["url"]
    raw_height = settings.get("max_height")
    max_height = 1080 if raw_height is None else max(0, int(raw_height))

    def hook(status: dict) -> None:
        if not progress_cb:
            return
        if status.get("status") == "downloading":
            total = status.get("total_bytes") or status.get("total_bytes_estimate")
            done = status.get("downloaded_bytes") or 0
            if total:
                progress_cb(min(done / total, 1.0), "下载视频")
            else:
                progress_cb(0.0, "下载视频")
        elif status.get("status") == "finished":
            progress_cb(1.0, "转码 / 合并")

    fmt = (
        "bestvideo+bestaudio/best"
        if max_height == 0
        else (
            f"bestvideo[height<=?{max_height}]+bestaudio/"
            f"best[height<=?{max_height}]/best"
        )
    )
    opts = {
        "outtmpl": str(dest_dir / "video.%(ext)s"),
        "format": fmt,
        "merge_output_format": "mp4",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "retries": 3,
        "fragment_retries": 3,
        "progress_hooks": [hook],
        "writethumbnail": False,
        "writeinfojson": bool(settings.get("keep_ytdlp_json")),
        "overwrites": True,
    }
    from .config import ytdlp_cookie_arg
    opts.update(ytdlp_cookie_arg())

    try:
        with YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
    except Exception as exc:  # noqa: BLE001
        raise DownloadError(f"yt-dlp 下载失败: {exc}") from exc

    if not info:
        raise DownloadError("yt-dlp 未返回任何媒体信息")

    path = _pick_downloaded_file(info, dest_dir)
    if path is None:
        raise DownloadError("下载完成但未找到媒体文件")

    return {
        "kind": "video",
        "path": _media_relative(path),
        "mime": "video/mp4" if path.suffix.lower() == ".mp4" else "video/*",
        "width": info.get("width"),
        "height": info.get("height"),
        "duration": info.get("duration") or meta.get("duration"),
        "filesize": path.stat().st_size,
        "ytdlp_id": info.get("id"),
        "extractor": info.get("extractor"),
    }


def _variant_effective_height(v: dict, vurl: str) -> int | None:
    raw_h = v.get("height")
    raw_w = v.get("width")
    if isinstance(raw_h, int) and raw_h > 0:
        if isinstance(raw_w, int) and raw_w > 0:
            # Use short side so portrait 720x1280 is treated as 720p (not rejected under 1080p cap),
            # while 2160x3840 is treated as 4K (2160p).
            return min(raw_w, raw_h)
        return raw_h
    dim = VIDEO_DIM_RE.search(vurl)
    if dim:
        w, h = int(dim.group(1)), int(dim.group(2))
        return min(w, h) if w > 0 and h > 0 else h
    return None


def _ordered_video_variants(video_item: dict | None, max_height: int) -> list[dict]:
    if not video_item:
        return []
    mp4s: list[tuple[int, int, int | None, dict]] = []
    for v in video_item.get("variants") or []:
        if not isinstance(v, dict):
            continue
        ctype = v.get("content_type") or v.get("type")
        vurl = v.get("url") or v.get("src")
        if ctype == "video/mp4" and vurl:
            eff_h = _variant_effective_height(v, vurl)
            codec_rank = int(v.get("codec_rank") or 0)
            bitrate = int(v.get("bitrate") or 0)
            mp4s.append((codec_rank, bitrate, eff_h, {**v, "url": vurl}))
    if not mp4s:
        return [{"url": video_item["url"], "width": video_item.get("width"), "height": video_item.get("height")}] if video_item.get("url") else []

    if max_height > 0:
        eligible = [c for c in mp4s if c[2] is None or c[2] <= max_height]
        over = [c for c in mp4s if c[2] is not None and c[2] > max_height]
    else:
        eligible = mp4s
        over = []

    ranked_eligible = sorted(eligible, key=lambda c: (c[0], c[1]), reverse=True)
    ranked_over = sorted(over, key=lambda c: (c[2] or 0, -c[0], -c[1]))
    ordered = [c[3] for c in ranked_eligible] + [c[3] for c in ranked_over]
    return ordered


def _select_video_variant(video_item: dict | None, max_height: int) -> str | None:
    ordered = _ordered_video_variants(video_item, max_height)
    return ordered[0]["url"] if ordered else None


def download_video_direct(meta: dict, dest_dir: Path, settings: dict,
                          progress_cb=None, *,
                          video_item: dict | None = None,
                          filename: str = "video.mp4") -> dict:
    """Direct MP4 download from known video metadata (X fallback, Threads & Xiaohongshu primary)."""
    raw_height = settings.get("max_height")
    max_height = 1080 if raw_height is None else max(0, int(raw_height))

    if video_item is None:
        video_item = next(
            (m for m in (meta.get("media") or []) if m.get("kind") == "video"),
            None,
        )
    candidates = _ordered_video_variants(video_item, max_height)
    if not candidates:
        fallback_url, _ = best_video_url(meta)
        if fallback_url:
            candidates = [{"url": fallback_url}]
    if not candidates:
        raise DownloadError("未找到可直链下载的视频地址")

    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / filename
    if progress_cb:
        progress_cb(0.0, "直链下载视频")
    size = 0
    chosen: dict | None = None
    last_exc: Exception | None = None
    for cand in candidates:
        try:
            size = fetch_to_file(cand["url"], dest)
            if size > 0:
                chosen = cand
                break
        except Exception as exc:  # noqa: BLE001 - try next stream/backup URL
            last_exc = exc
        if dest.exists():
            dest.unlink()

    if chosen is None or size <= 0:
        if last_exc is not None:
            raise DownloadError(f"直链下载视频失败: {last_exc}") from last_exc
        raise DownloadError("直链下载的视频文件为空")
    if progress_cb:
        progress_cb(1.0, "完成")

    item_duration = video_item.get("duration") if video_item else None
    if item_duration is None and video_item and video_item.get("duration_ms"):
        item_duration = round(video_item["duration_ms"] / 1000, 2)

    out = {
        "kind": "video",
        "path": _media_relative(dest),
        "mime": "video/mp4",
        "width": chosen.get("width") or (video_item.get("width") if video_item else None),
        "height": chosen.get("height") or (video_item.get("height") if video_item else None),
        "duration": item_duration if item_duration is not None else meta.get("duration"),
        "filesize": size,
        "ytdlp_id": meta.get("id"),
        "extractor": "direct",
    }
    if video_item and video_item.get("position") is not None:
        out["position"] = video_item["position"]
    return out


def download_videos_direct(
    meta: dict,
    dest_dir: Path,
    settings: dict,
    progress_cb=None,
    limit: int = 20,
) -> tuple[list[dict], list[str]]:
    """Download all direct MP4 video items in metadata (supports single & carousel videos)."""
    videos = [
        item for item in (meta.get("media") or [])
        if item.get("kind") == "video" and (item.get("url") or item.get("variants"))
    ][:limit]
    saved: list[dict] = []
    failed: list[str] = []
    total = len(videos)
    for idx, item in enumerate(videos):
        filename = "video.mp4" if total == 1 else f"video_{idx + 1}.mp4"
        if progress_cb:
            progress_cb(idx / max(total, 1), "下载视频")
        try:
            saved.append(
                download_video_direct(
                    meta, dest_dir, settings,
                    progress_cb=None,
                    video_item=item,
                    filename=filename,
                )
            )
        except DownloadError as exc:
            failed.append(f"第 {idx + 1} 个视频下载失败: {exc}")
    if progress_cb and saved:
        progress_cb(1.0, "完成")
    return saved, failed


def download_photos(meta: dict, dest_dir: Path, limit: int = 20) -> tuple[list[dict], list[str]]:
    dest_dir.mkdir(parents=True, exist_ok=True)
    saved: list[dict] = []
    failed: list[str] = []
    mime_by_ext = {
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
    }
    for idx, item in enumerate(image_urls(meta)[:limit]):
        src = item["url"]
        url_path = src.split("?")[0]
        ext = Path(url_path).suffix.lower()
        # pbs.twimg.com images can be requested at full size. PNG sources do not
        # respond to ?format=jpg (CDN returns 404), so keep their original format.
        if "pbs.twimg.com" in src:
            if ext == ".png":
                src = url_path + "?name=orig"
            else:
                src = url_path + "?format=jpg&name=orig"
                ext = ".jpg"
        if ext not in mime_by_ext:
            ext = ".jpg"
        dest = dest_dir / f"image_{idx + 1}{ext}"
        try:
            size = fetch_to_file(src, dest)
        except Exception:  # noqa: BLE001
            if dest.exists():
                dest.unlink()
            failed.append(f"第 {idx + 1} 张图片下载失败")
            continue
        saved.append({
            "kind": "image",
            "path": _media_relative(dest),
            "mime": mime_by_ext[ext],
            "width": item.get("width"),
            "height": item.get("height"),
            "filesize": size,
            "position": item.get("position", idx),
        })
    return saved, failed


def download_poster(meta: dict, dest_dir: Path) -> str | None:
    poster = meta.get("poster_url")
    if not poster:
        return None
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / "poster.jpg"
    try:
        fetch_to_file(poster, dest)
    except Exception:  # noqa: BLE001
        return None
    return _media_relative(dest)
