"""BDD & unit tests for Keptra Read-Only MCP Server (docs/specs/readonly-mcp-server.md)."""
from __future__ import annotations

import asyncio
import base64
import io
import json
import os
import random
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from core import auth as core_auth, config as core_config, db, mcp as mcp_engine, palette, storage
from core.api import mcp as mcp_api
from core.ratelimit import SlidingWindowLimiter


async def _async_asgi_request(
    asgi_app,
    method: str,
    path: str,
    *,
    headers: dict[str, str] | None = None,
    body: bytes = b"",
) -> tuple[int, dict[str, str], bytes]:
    req_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": req_headers,
        "client": ("127.0.0.1", 12345),
        "server": ("127.0.0.1", 8765),
    }
    sent = False

    async def receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    status = 500
    resp_headers: dict[str, str] = {}
    chunks: list[bytes] = []

    async def send(event):
        nonlocal status
        if event["type"] == "http.response.start":
            status = int(event["status"])
            resp_headers.update(
                {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in event.get("headers", [])}
            )
        elif event["type"] == "http.response.body":
            chunks.append(event.get("body", b""))

    await asgi_app(scope, receive, send)
    return status, resp_headers, b"".join(chunks)


def _asgi_request(
    asgi_app,
    method: str,
    path: str,
    *,
    headers: dict[str, str] | None = None,
    body: bytes = b"",
) -> tuple[int, dict[str, str], bytes]:
    return asyncio.run(_async_asgi_request(asgi_app, method, path, headers=headers, body=body))


def _make_png(path: Path, size: tuple[int, int], color: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", size, color)
    img.save(path, format="PNG")


def _make_noisy_png(path: Path, size: tuple[int, int]) -> None:
    """Create a high-entropy PNG whose initial JPEG exceeds 400 KiB to test auto-downscale."""
    path.parent.mkdir(parents=True, exist_ok=True)
    rng = random.Random(42)
    raw = bytes(rng.getrandbits(8) for _ in range(size[0] * size[1] * 3))
    img = Image.frombytes("RGB", size, raw)
    img.save(path, format="PNG")


def _make_test_mp4(path: Path) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg,
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc=duration=2:size=320x240:rate=10",
        "-pix_fmt",
        "yuv420p",
        "-y",
        str(path),
    ]
    proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15, check=False)
    return proc.returncode == 0 and path.is_file() and path.stat().st_size > 0


class McpPureUnitTests(unittest.TestCase):
    def test_palette_color_family_aspect_and_exports(self):
        self.assertEqual(palette.classify_color_family("#111111"), "black")
        self.assertEqual(palette.classify_color_family("#888888"), "gray")
        self.assertEqual(palette.classify_color_family("#F7F7F7"), "white")
        self.assertEqual(palette.classify_color_family("#E11D48"), "red")
        self.assertEqual(palette.classify_color_family("#F97316"), "orange")
        self.assertEqual(palette.classify_color_family("#EAB308"), "yellow")
        self.assertEqual(palette.classify_color_family("#22C55E"), "green")
        self.assertEqual(palette.classify_color_family("#14B8A6"), "teal")
        self.assertEqual(palette.classify_color_family("#2563EB"), "blue")
        self.assertEqual(palette.classify_color_family("#8B5CF6"), "purple")
        self.assertEqual(palette.classify_color_family("#EC4899"), "pink")
        self.assertEqual(palette.classify_color_family("#6B3E26"), "brown")
        self.assertIsNone(palette.classify_color_family("not-a-color"))

        self.assertEqual(palette.classify_aspect(1920, 1080), "landscape")
        self.assertEqual(palette.classify_aspect(1000, 1000), "square")
        self.assertEqual(palette.classify_aspect(1080, 1920), "portrait")
        self.assertEqual(palette.classify_aspect(800, 2400), "tall")
        self.assertIsNone(palette.classify_aspect(0, 100))

        css = palette.format_swatches_css(["#102030", "#3B82F6"])
        self.assertIn("--palette-1: #102030;", css)
        self.assertIn("--palette-2: #3B82F6;", css)
        tw = palette.format_swatches_tailwind(["#102030", "#3B82F6"])
        self.assertIn("@theme {", tw)
        self.assertIn("--color-palette-1: #102030;", tw)

    def test_protocol_version_negotiation(self):
        self.assertEqual(mcp_engine.negotiate_protocol_version("2025-06-18"), "2025-06-18")
        self.assertEqual(mcp_engine.negotiate_protocol_version("2025-03-26"), "2025-03-26")
        self.assertEqual(mcp_engine.negotiate_protocol_version("2024-11-05"), "2024-11-05")
        self.assertEqual(mcp_engine.negotiate_protocol_version("2099-01-01"), "2025-03-26")
        self.assertEqual(mcp_engine.negotiate_protocol_version(None), "2025-03-26")


class McpBddEndToEndTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.media_dir = self.root / "media"
        self.static_dir = self.root / "static"
        self.media_dir.mkdir(parents=True, exist_ok=True)
        self.static_dir.mkdir(parents=True, exist_ok=True)
        # Create static/public.html so SPA 404 fallback is active (BDD Scenario 1).
        (self.static_dir / "public.html").write_text("<!doctype html><html><body>SPA</body></html>", "utf-8")

        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.addCleanup(self.conn.close)

        self.settings_path = self.root / "settings.json"
        self.mcp_token_path = self.root / "mcp_token.json"
        self.api_token_path = self.root / "api_token.json"
        self.secret_path = self.root / "secret.key"
        self.rules_path = self.root / "tag_rules.json"
        core_config.clear_settings_cache()
        self.addCleanup(core_config.clear_settings_cache)

        env_clean = {
            "KEPTRA_PASSWORD": "secret",
            "KEPTRA_API_TOKEN": "kt_admin_test_token",
        }
        # Ensure external env vars cannot leak into tests.
        self._old_mcp_enabled = os.environ.pop("KEPTRA_MCP_ENABLED", None)
        self._old_mcp_token = os.environ.pop("KEPTRA_MCP_TOKEN", None)
        self.addCleanup(self._restore_mcp_env)

        for p in [
            patch.object(db, "get_conn", return_value=self.conn),
            patch.object(core_config, "SETTINGS_PATH", self.settings_path),
            patch.object(core_config, "MEDIA_DIR", self.media_dir),
            patch.object(core_config, "STATIC_DIR", self.static_dir),
            patch.object(core_config, "TAG_RULES_PATH", self.rules_path),
            patch.object(core_auth, "MCP_TOKEN_FILE", self.mcp_token_path),
            patch.object(core_auth, "API_TOKEN_FILE", self.api_token_path),
            patch.object(core_auth, "SECRET_FILE", self.secret_path),
            patch.object(core_auth, "_api_token", None),
            patch.object(core_auth, "_mcp_token", None),
            patch.object(core_auth, "_SECRET", None),
            patch.object(mcp_api, "MCP_LIMITER", SlidingWindowLimiter()),
            patch.dict(os.environ, env_clean),
        ]:
            p.start()
            self.addCleanup(p.stop)

        db.init_db()
        from app import create_app

        self.app = create_app(init_runtime=False, mount_static=False)
        self.admin_cookie = f"{core_auth.COOKIE_NAME}={core_auth.create_token('admin')}"
        self.admin_cookie_hdr = {"Cookie": self.admin_cookie}
        self.admin_bearer_hdr = {"Authorization": "Bearer kt_admin_test_token"}

    def _restore_mcp_env(self):
        if self._old_mcp_enabled is not None:
            os.environ["KEPTRA_MCP_ENABLED"] = self._old_mcp_enabled
        else:
            os.environ.pop("KEPTRA_MCP_ENABLED", None)
        if self._old_mcp_token is not None:
            os.environ["KEPTRA_MCP_TOKEN"] = self._old_mcp_token
        else:
            os.environ.pop("KEPTRA_MCP_TOKEN", None)

    def _enable_mcp(self) -> str:
        st, _, _ = _asgi_request(
            self.app,
            "POST",
            "/api/settings",
            headers={**self.admin_cookie_hdr, "Content-Type": "application/json"},
            body=json.dumps({"mcp_enabled": True}).encode("utf-8"),
        )
        self.assertEqual(st, 200)
        st, _, raw = _asgi_request(self.app, "GET", "/api/mcp/token", headers=self.admin_cookie_hdr)
        self.assertEqual(st, 200)
        tok = json.loads(raw)["token"]
        self.assertTrue(tok.startswith("kt_mcp_"))
        return tok

    def _mcp_call(
        self,
        payload: dict | list | bytes,
        *,
        token: str | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Host": "127.0.0.1:8765",
        }
        if token is not None:
            headers["Authorization"] = f"Bearer {token}"
        if extra_headers:
            headers.update(extra_headers)
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        return _asgi_request(self.app, "POST", "/mcp", headers=headers, body=body)

    def _rpc_tool(self, token: str, name: str, arguments: dict | None = None, req_id=1):
        st, hdrs, raw = self._mcp_call(
            {
                "jsonrpc": "2.0",
                "id": req_id,
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments or {}},
            },
            token=token,
        )
        return st, hdrs, json.loads(raw)

    def _seed_design_library(self) -> dict[str, list[int]]:
        """Insert a rich design archive covering X, Xiaohongshu, Threads, video, text, and failed posts."""
        # P1: X dark-blue portrait UI post with 6 carousel images & stale error & note & VLM caption
        p1_imgs: list[dict] = []
        for idx in range(6):
            rel = f"p1/img_{idx}.png"
            if idx == 0:
                _make_noisy_png(self.media_dir / rel, (1600, 1200))
            else:
                _make_png(self.media_dir / rel, (1080, 1920), (16 + idx * 10, 32 + idx * 10, 120 + idx * 15))
            p1_imgs.append(
                {
                    "kind": "image",
                    "path": rel,
                    "mime": "image/png",
                    "width": 1080,
                    "height": 1920,
                    "filesize": (self.media_dir / rel).stat().st_size,
                    "position": idx,
                    "swatches": ["#102030", "#3B82F6"],
                }
            )
        db.upsert_post(
            {
                "id": "10001",
                "url": "https://x.com/DesignerA/status/10001",
                "author_name": "Designer A",
                "author_handle": "@DesignerA",
                "text": "New dark mode dashboard concept",
                "lang": "en",
                "created_at": "2026-12-20T09:00:00Z",
                "added_at": "2026-12-20T10:00:00",
                "media_kind": "image",
                "width": 1080,
                "height": 1920,
                "poster_path": "p1/img_0.png",
                "note": "喜欢线性渐变导航栏，卡片描边非常克制",
                "visual_caption": "dark glass ui dashboard with subtle blue highlights",
                "vlm_analyzed_at": "2026-12-20T10:05:00",
                "status": "ready",
                "error": "old stale retry error",
                "source": "syndication",
            }
        )
        db.replace_media("10001", p1_imgs)
        db.set_post_tags("10001", [("设计", 10.0), ("UI", 8.0), ("图片", 2.0)], source="manual", replace_all=True)

        # P2: Xiaohongshu light square post without note, older date, 5 warm images (for equal-weight test)
        p2_imgs: list[dict] = []
        for idx in range(5):
            rel = f"p2/warm_{idx}.png"
            _make_png(self.media_dir / rel, (1000, 1000), (245, 220, 180))
            p2_imgs.append(
                {
                    "kind": "image",
                    "path": rel,
                    "mime": "image/png",
                    "width": 1000,
                    "height": 1000,
                    "filesize": (self.media_dir / rel).stat().st_size,
                    "position": idx,
                    "swatches": ["#F59E0B", "#FEF3C7"],
                }
            )
        db.upsert_post(
            {
                "id": "xhs_20002",
                "url": "https://www.xiaohongshu.com/explore/20002",
                "author_name": "暖色插画师",
                "author_handle": "warm_artist",
                "text": "暖色调海报排版分享",
                "lang": "zh",
                "created_at": "2026-11-01T08:00:00Z",
                "added_at": "2026-11-01T10:00:00",
                "media_kind": "image",
                "width": 1000,
                "height": 1000,
                "poster_path": "p2/warm_0.png",
                "note": "",
                "status": "ready",
                "source": "xiaohongshu",
            }
        )
        db.replace_media("xhs_20002", p2_imgs)
        db.set_post_tags("xhs_20002", [("设计", 10.0)], source="manual", replace_all=True)

        # P3: Failed post with unique tag that MUST NEVER leak to MCP
        db.upsert_post(
            {
                "id": "99999",
                "url": "https://x.com/broken/status/99999",
                "author_handle": "broken",
                "text": "failed post",
                "status": "failed",
                "error": "network timeout",
                "source": "syndication",
            }
        )
        db.set_post_tags("99999", [("失败测试", 10.0)], source="manual", replace_all=True)

        # P4: Local video post (duration=None to test ffprobe/fallback) + poster
        p4_poster = self.media_dir / "p4" / "poster.png"
        _make_png(p4_poster, (640, 360), (40, 120, 90))
        p4_video = self.media_dir / "p4" / "demo.mp4"
        if not _make_test_mp4(p4_video):
            p4_video.parent.mkdir(parents=True, exist_ok=True)
            p4_video.write_bytes(b"not-a-real-mp4")
        db.upsert_post(
            {
                "id": "threads_30003",
                "url": "https://www.threads.com/@motion/post/30003",
                "author_name": "Motion Lab",
                "author_handle": "motion",
                "text": "Spring transition micro-interaction",
                "created_at": "2026-12-22T12:00:00Z",
                "added_at": "2026-12-22T12:30:00",
                "media_kind": "video",
                "duration": None,
                "width": 1920,
                "height": 1080,
                "poster_path": "p4/poster.png",
                "note": "展开动效很顺滑",
                "status": "ready",
                "source": "threads",
            }
        )
        db.replace_media(
            "threads_30003",
            [
                {
                    "kind": "video",
                    "path": "p4/demo.mp4",
                    "mime": "video/mp4",
                    "width": 1920,
                    "height": 1080,
                    "duration": None,
                    "filesize": p4_video.stat().st_size,
                    "position": 0,
                    "swatches": ["#14B8A6"],
                }
            ],
        )

        # P4_R2: Remote R2 50 MiB video with local poster (must NEVER download video object)
        p4_r2_poster = self.media_dir / "p4_r2" / "poster.png"
        _make_png(p4_r2_poster, (640, 360), (90, 60, 180))
        db.upsert_post(
            {
                "id": "40004",
                "url": "https://x.com/r2user/status/40004",
                "author_handle": "r2user",
                "text": "Large remote 4K motion reel",
                "added_at": "2026-12-23T12:00:00",
                "media_kind": "video",
                "width": 1920,
                "height": 1080,
                "poster_path": "p4_r2/poster.png",
                "status": "ready",
                "source": "x",
            }
        )
        db.replace_media(
            "40004",
            [
                {
                    "kind": "video",
                    "path": "r2://keptra/posts/40004/big.mp4",
                    "mime": "video/mp4",
                    "width": 1920,
                    "height": 1080,
                    "duration": 45.0,
                    "filesize": 50 * 1024 * 1024,
                    "position": 0,
                    "swatches": ["#8B5CF6"],
                }
            ],
        )

        # P5: Text-only post
        db.upsert_post(
            {
                "id": "50005",
                "url": "https://x.com/writer/status/50005",
                "author_handle": "writer",
                "text": "Typography notes without images",
                "added_at": "2026-12-24T08:00:00",
                "media_kind": "text",
                "status": "ready",
                "source": "x",
            }
        )

        # P6: Path traversal attack media row
        (self.root / "secret.txt").write_text("TOP_SECRET", "utf-8")
        db.upsert_post(
            {
                "id": "60006",
                "url": "https://x.com/evil/status/60006",
                "author_handle": "evil",
                "text": "traversal test",
                "added_at": "2026-12-25T08:00:00",
                "media_kind": "image",
                "status": "ready",
                "source": "x",
            }
        )
        db.replace_media(
            "60006",
            [
                {
                    "kind": "image",
                    "path": "../secret.txt",
                    "mime": "image/png",
                    "width": 100,
                    "height": 100,
                    "position": 0,
                }
            ],
        )

        return {
            "p1_media_ids": [int(m["id"]) for m in db.get_media("10001")],
            "p2_media_ids": [int(m["id"]) for m in db.get_media("xhs_20002")],
        }

    # ------------------------------------------------------------------
    # BDD Scenario 1: Default disabled (including SPA 404 guard) & env lock
    # ------------------------------------------------------------------
    def test_scenario_1_default_disabled_spa_404_and_env_override(self):
        # Even with static/public.html present, /mcp MUST return JSON 404, never 200 HTML.
        for method in ("POST", "GET", "DELETE"):
            st, hdrs, raw = _asgi_request(
                self.app,
                method,
                "/mcp",
                headers={"Authorization": f"Bearer {core_auth.get_mcp_token()}"},
                body=b"{}" if method == "POST" else b"",
            )
            self.assertEqual(st, 404, f"{method} /mcp should be 404 when disabled")
            self.assertIn("application/json", hdrs.get("content-type", ""))
            self.assertNotIn(b"<html>", raw.lower())

        # Sub-path /mcp/unknown also returns JSON 404, not SPA HTML.
        st, hdrs, _ = _asgi_request(self.app, "GET", "/mcp/subpath")
        self.assertEqual(st, 404)
        self.assertIn("application/json", hdrs.get("content-type", ""))

        # Enable via POST /api/settings -> unauthenticated POST /mcp returns 401.
        self._enable_mcp()
        st, _, _ = self._mcp_call({"jsonrpc": "2.0", "id": 1, "method": "ping"}, token=None)
        self.assertEqual(st, 401)

        # KEPTRA_MCP_ENABLED=false overrides saved settings and reports mcp_env_override=true.
        with patch.dict(os.environ, {"KEPTRA_MCP_ENABLED": "false"}):
            st, _, raw = _asgi_request(self.app, "GET", "/api/settings", headers=self.admin_cookie_hdr)
            self.assertEqual(st, 200)
            cfg = json.loads(raw)
            self.assertFalse(cfg["mcp_enabled"])
            self.assertTrue(cfg["mcp_env_override"])

            st, _, _ = self._mcp_call(
                {"jsonrpc": "2.0", "id": 1, "method": "ping"},
                token=core_auth.get_mcp_token(),
            )
            self.assertEqual(st, 404)

    # ------------------------------------------------------------------
    # BDD Scenario 2: Dedicated read-only MCP token isolation, rotation & env lock
    # ------------------------------------------------------------------
    def test_scenario_2_readonly_token_isolation_rotation_and_env_lock(self):
        mcp_tok = self._enable_mcp()

        # 1) Read-only MCP token succeeds on POST /mcp
        st, _, raw = self._mcp_call(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-03-26"},
            },
            token=mcp_tok,
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["result"]["serverInfo"]["name"], "keptra")

        # 2) Same read-only MCP token MUST be rejected on every /api/* endpoint
        mcp_bearer = {"Authorization": f"Bearer {mcp_tok}"}
        for method, path in (
            ("GET", "/api/posts"),
            ("DELETE", "/api/posts/10001"),
            ("POST", "/api/settings"),
            ("GET", "/api/mcp/token"),
            ("POST", "/api/mcp/token/rotate"),
        ):
            st, _, _ = _asgi_request(self.app, method, path, headers=mcp_bearer)
            self.assertEqual(st, 401, f"Read-only MCP token must be rejected on {method} {path}")

        # 3) Rotate read-only token: old fails, new succeeds, Admin API token unaffected
        st, _, raw = _asgi_request(self.app, "POST", "/api/mcp/token/rotate", headers=self.admin_cookie_hdr)
        self.assertEqual(st, 200)
        new_tok = json.loads(raw)["token"]
        self.assertTrue(new_tok.startswith("kt_mcp_"))
        self.assertNotEqual(new_tok, mcp_tok)

        st_old, _, _ = self._mcp_call({"jsonrpc": "2.0", "id": 2, "method": "ping"}, token=mcp_tok)
        self.assertEqual(st_old, 401)
        st_new, _, _ = self._mcp_call({"jsonrpc": "2.0", "id": 3, "method": "ping"}, token=new_tok)
        self.assertEqual(st_new, 200)

        # Admin API token still works on both /api/posts and /mcp
        st_adm_api, _, _ = _asgi_request(self.app, "GET", "/api/posts", headers=self.admin_bearer_hdr)
        self.assertEqual(st_adm_api, 200)
        st_adm_mcp, _, _ = self._mcp_call({"jsonrpc": "2.0", "id": 4, "method": "ping"}, token="kt_admin_test_token")
        self.assertEqual(st_adm_mcp, 200)

        # 4) Browser cookie alone MUST be rejected on /mcp (CSRF protection)
        st_cookie, _, _ = self._mcp_call(
            {"jsonrpc": "2.0", "id": 5, "method": "ping"},
            token=None,
            extra_headers=self.admin_cookie_hdr,
        )
        self.assertEqual(st_cookie, 401)

        # 5) KEPTRA_MCP_TOKEN env override locks rotation with 409 Conflict
        with patch.dict(os.environ, {"KEPTRA_MCP_TOKEN": "kt_mcp_env_fixed"}):
            st, _, raw = _asgi_request(self.app, "GET", "/api/mcp/token", headers=self.admin_cookie_hdr)
            self.assertEqual(st, 200)
            info = json.loads(raw)
            self.assertEqual(info["token"], "kt_mcp_env_fixed")
            self.assertTrue(info["env_override"])

            st_rot, _, _ = _asgi_request(self.app, "POST", "/api/mcp/token/rotate", headers=self.admin_cookie_hdr)
            self.assertEqual(st_rot, 409)

    # ------------------------------------------------------------------
    # BDD Scenario 3: Streamable HTTP handshake, headers & security errors
    # ------------------------------------------------------------------
    def test_scenario_3_protocol_handshake_and_security_edges(self):
        tok = self._enable_mcp()

        # initialize
        st, hdrs, raw = self._mcp_call(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-03-26"},
            },
            token=tok,
        )
        self.assertEqual(st, 200)
        self.assertEqual(hdrs.get("mcp-protocol-version"), "2025-03-26")
        init_res = json.loads(raw)["result"]
        self.assertEqual(init_res["protocolVersion"], "2025-03-26")
        self.assertIn("tools", init_res["capabilities"])
        self.assertIn("prompts", init_res["capabilities"])
        self.assertIn("untrusted reference data", init_res["instructions"])

        # notifications/initialized -> 202 empty body
        st, _, raw = self._mcp_call(
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            token=tok,
        )
        self.assertEqual(st, 202)
        self.assertEqual(raw, b"")

        # ping -> {}
        st, _, raw = self._mcp_call({"jsonrpc": "2.0", "id": 2, "method": "ping"}, token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["result"], {})

        # tools/list -> 6 read-only tools
        st, _, raw = self._mcp_call({"jsonrpc": "2.0", "id": 3, "method": "tools/list"}, token=tok)
        self.assertEqual(st, 200)
        tools = json.loads(raw)["result"]["tools"]
        self.assertEqual(
            {t["name"] for t in tools},
            {
                "search_posts",
                "get_post",
                "get_post_images",
                "list_tags",
                "get_library_stats",
                "analyze_palette_trends",
            },
        )
        for tool in tools:
            self.assertTrue(tool["annotations"]["readOnlyHint"])
            self.assertFalse(tool["annotations"]["destructiveHint"])

        # prompts/list -> 3 prompts
        st, _, raw = self._mcp_call({"jsonrpc": "2.0", "id": 4, "method": "prompts/list"}, token=tok)
        self.assertEqual(st, 200)
        prompts = json.loads(raw)["result"]["prompts"]
        self.assertEqual(
            {p["name"] for p in prompts},
            {"design_critique", "aesthetic_profile", "extract_design_tokens"},
        )

        # GET /mcp -> 405, DELETE /mcp -> 200
        st_get, hdrs_get, _ = _asgi_request(
            self.app, "GET", "/mcp", headers={"Authorization": f"Bearer {tok}"}
        )
        self.assertEqual(st_get, 405)
        self.assertIn("POST", hdrs_get.get("allow", ""))

        st_del, _, _ = _asgi_request(
            self.app, "DELETE", "/mcp", headers={"Authorization": f"Bearer {tok}"}
        )
        self.assertEqual(st_del, 200)

        # Invalid JSON -> 400 / -32700
        st, _, raw = self._mcp_call(b"{broken-json", token=tok)
        self.assertEqual(st, 400)
        self.assertEqual(json.loads(raw)["error"]["code"], -32700)

        # Batch array -> 400 / -32600
        st, _, raw = self._mcp_call([{"jsonrpc": "2.0", "id": 1, "method": "ping"}], token=tok)
        self.assertEqual(st, 400)
        self.assertEqual(json.loads(raw)["error"]["code"], -32600)

        # Unknown method -> 200 / -32601
        st, _, raw = self._mcp_call({"jsonrpc": "2.0", "id": 5, "method": "unknown/method"}, token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["error"]["code"], -32601)

        # Missing required param -> 200 / -32602
        st, _, raw = self._mcp_call(
            {"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "get_post", "arguments": {}}},
            token=tok,
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["error"]["code"], -32602)

        # Cross-origin DNS rebinding guard -> 403
        st, _, _ = self._mcp_call(
            {"jsonrpc": "2.0", "id": 7, "method": "ping"},
            token=tok,
            extra_headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(st, 403)

        # Same-host loopback origin -> 200
        st, _, _ = self._mcp_call(
            {"jsonrpc": "2.0", "id": 8, "method": "ping"},
            token=tok,
            extra_headers={"Origin": "http://localhost:5173"},
        )
        self.assertEqual(st, 200)

        # Pure SSE Accept without JSON -> 406
        st, _, _ = self._mcp_call(
            {"jsonrpc": "2.0", "id": 9, "method": "ping"},
            token=tok,
            extra_headers={"Accept": "text/event-stream"},
        )
        self.assertEqual(st, 406)

        # Body > 1 MiB -> 413
        oversized = b" " * (mcp_api.MAX_MCP_BODY_BYTES + 16)
        st, _, _ = self._mcp_call(oversized, token=tok)
        self.assertEqual(st, 413)

    # ------------------------------------------------------------------
    # BDD Scenario 4: search_posts & get_post (notes, filters, whitelist)
    # ------------------------------------------------------------------
    def test_scenario_4_search_posts_and_get_post(self):
        tok = self._enable_mcp()
        self._seed_design_library()

        # 1) Search by personal note text + has_note=true
        st, _, resp = self._rpc_tool(tok, "search_posts", {"q": "线性渐变导航栏", "has_note": True})
        self.assertEqual(st, 200)
        data = json.loads(resp["result"]["content"][0]["text"])
        self.assertEqual(data["total"], 1)
        self.assertEqual(data["items"][0]["id"], "10001")

        # 2) Combined color + aspect + case-insensitive/@-stripped author + added_after
        st, _, resp = self._rpc_tool(
            tok,
            "search_posts",
            {
                "color": "#2563EB",
                "aspect": "portrait",
                "author": "designera",
                "added_after": "2026-12-01",
            },
        )
        self.assertEqual(st, 200)
        data = json.loads(resp["result"]["content"][0]["text"])
        self.assertEqual(data["total"], 1)
        self.assertEqual(data["color_applied"], "#2563EB")
        self.assertEqual(data["items"][0]["id"], "10001")
        # Whitelist check: no stale error or local paths leaked
        self.assertNotIn("error", data["items"][0])
        self.assertNotIn("poster_path", data["items"][0])

        # 3) get_post with palette exports + strict whitelist
        st, _, resp = self._rpc_tool(
            tok,
            "get_post",
            {"post_id": "10001", "include_palette_exports": True},
        )
        self.assertEqual(st, 200)
        post = json.loads(resp["result"]["content"][0]["text"])
        self.assertEqual(post["id"], "10001")
        self.assertIn("线性渐变导航栏", post["note"])
        self.assertEqual(post["visual_caption"], "dark glass ui dashboard with subtle blue highlights")
        self.assertNotIn("error", post)
        self.assertNotIn("poster_path", post)
        self.assertEqual(len(post["media"]), 6)
        m0 = post["media"][0]
        self.assertEqual(m0["aspect"], "portrait")
        self.assertNotIn("path", m0)
        self.assertIn("--palette-1: #102030;", m0["palette_exports"]["css"])
        self.assertIn("--color-palette-1: #102030;", m0["palette_exports"]["tailwind"])

        # 4) Failed post -> isError=True
        st, _, resp = self._rpc_tool(tok, "get_post", {"post_id": "99999"})
        self.assertEqual(st, 200)
        self.assertTrue(resp["result"].get("isError"))

    # ------------------------------------------------------------------
    # BDD Scenario 5: get_post_images (carousel media_ids, video keyframes, R2 guard, traversal)
    # ------------------------------------------------------------------
    def test_scenario_5_get_post_images_and_guardrails(self):
        tok = self._enable_mcp()
        seeded = self._seed_design_library()

        # 1) High-entropy image + 2nd image via post_ids -> <= 640px & <= 400 KiB
        st, _, resp = self._rpc_tool(
            tok,
            "get_post_images",
            {"post_ids": ["10001"], "max_images_per_post": 2, "max_side": 640},
        )
        self.assertEqual(st, 200)
        blocks = resp["result"]["content"]
        img_blocks = [b for b in blocks if b["type"] == "image"]
        self.assertEqual(len(img_blocks), 2)
        for blk in img_blocks:
            self.assertEqual(blk["mimeType"], "image/jpeg")
            raw_jpg = base64.b64decode(blk["data"])
            self.assertLessEqual(len(raw_jpg), mcp_engine.MAX_IMAGE_BYTES)
            with Image.open(io.BytesIO(raw_jpg)) as im:
                self.assertEqual(im.format, "JPEG")
                self.assertLessEqual(max(im.size), 640)

        # 2) Specific carousel slide #6 via media_ids
        slide6_id = seeded["p1_media_ids"][5]
        st, _, resp = self._rpc_tool(
            tok,
            "get_post_images",
            {"media_ids": [slide6_id], "max_side": 512},
        )
        self.assertEqual(st, 200)
        blocks = resp["result"]["content"]
        self.assertEqual(len([b for b in blocks if b["type"] == "image"]), 1)
        self.assertIn(f"media_id={slide6_id}", blocks[0]["text"])
        self.assertIn("#5", blocks[0]["text"])

        # 3) Hard 8-image cap across multi-post request + path traversal blocked
        st, _, resp = self._rpc_tool(
            tok,
            "get_post_images",
            {
                "post_ids": ["10001", "xhs_20002", "threads_30003", "60006", "50005", "40004", "extra_7"],
                "max_images_per_post": 4,
                "max_side": 512,
            },
        )
        self.assertEqual(st, 200)
        blocks = resp["result"]["content"]
        img_blocks = [b for b in blocks if b["type"] == "image"]
        self.assertLessEqual(len(img_blocks), 8)
        self.assertEqual(len(img_blocks), 8)

        # Traversal post alone MUST NOT read ../secret.txt
        st, _, resp = self._rpc_tool(tok, "get_post_images", {"post_ids": ["60006"]})
        self.assertEqual(st, 200)
        self.assertTrue(resp["result"].get("isError"))
        self.assertNotIn("TOP_SECRET", json.dumps(resp))

        # 4) Local video keyframe grid (handles duration=None safely)
        st, _, resp = self._rpc_tool(
            tok,
            "get_post_images",
            {"post_ids": ["threads_30003"], "video_keyframes": 4, "max_side": 640},
        )
        self.assertEqual(st, 200)
        blocks = resp["result"]["content"]
        self.assertEqual(len([b for b in blocks if b["type"] == "image"]), 1)
        if shutil.which("ffmpeg"):
            self.assertIn("keyframes=", blocks[0]["text"])

        # 5) R2 50 MiB video MUST NOT call storage.download for video; falls back to poster
        with patch.object(storage, "download", side_effect=AssertionError("Must not download large R2 video")) as dl_mock:
            st, _, resp = self._rpc_tool(
                tok,
                "get_post_images",
                {"post_ids": ["40004"], "video_keyframes": 4, "max_side": 512},
            )
            self.assertEqual(st, 200)
            dl_mock.assert_not_called()
            blocks = resp["result"]["content"]
            self.assertEqual(len([b for b in blocks if b["type"] == "image"]), 1)
            self.assertIn("exceeds 25 MiB limit", blocks[0]["text"])

        # 6) Text-only post -> isError=True
        st, _, resp = self._rpc_tool(tok, "get_post_images", {"post_ids": ["50005"]})
        self.assertEqual(st, 200)
        self.assertTrue(resp["result"].get("isError"))

    # ------------------------------------------------------------------
    # BDD Scenario 6: list_tags (ready-only), stats & equal-weight palette trends
    # ------------------------------------------------------------------
    def test_scenario_6_tags_stats_and_equal_weight_palette_trends(self):
        tok = self._enable_mcp()
        self._seed_design_library()

        # list_tags excludes failed post tag ("失败测试")
        st, _, resp = self._rpc_tool(tok, "list_tags", {"include_empty": False})
        self.assertEqual(st, 200)
        tag_data = json.loads(resp["result"]["content"][0]["text"])
        names = [t["name"] for t in tag_data["items"]]
        self.assertIn("设计", names)
        self.assertIn("UI", names)
        self.assertNotIn("失败测试", names)

        # get_library_stats excludes disk_free & filters system tags like "图片"
        st, _, resp = self._rpc_tool(tok, "get_library_stats", {})
        self.assertEqual(st, 200)
        stats = json.loads(resp["result"]["content"][0]["text"])
        self.assertNotIn("disk_free", stats)
        self.assertEqual(stats["ready_posts"], 6)
        self.assertEqual(stats["platforms"]["xiaohongshu"], 1)
        self.assertEqual(stats["platforms"]["threads"], 1)
        self.assertEqual(stats["coverage"]["with_note"], 2)
        self.assertEqual(stats["coverage"]["with_visual_caption"], 1)
        top_tag_names = [t["name"] for t in stats["top_tags"]]
        self.assertNotIn("图片", top_tag_names)
        self.assertIn("设计", top_tag_names)

        # analyze_palette_trends: P1 (6 dark/mid cool images) vs P2 (5 light/mid warm images)
        # Per-post equal weight => both posts contribute 1.0 (50% / 50%), NOT 6:5.
        st, _, resp = self._rpc_tool(tok, "analyze_palette_trends", {"tag": "设计"})
        self.assertEqual(st, 200)
        trends = json.loads(resp["result"]["content"][0]["text"])
        self.assertEqual(trends["weight_mode"], "post")
        self.assertEqual(trends["analyzed_posts"], 2)
        self.assertEqual(trends["analyzed_media"], 11)
        light_sum = sum(v["ratio"] for v in trends["lightness_buckets"].values())
        sat_sum = sum(v["ratio"] for v in trends["saturation_buckets"].values())
        self.assertAlmostEqual(light_sum, 1.0, places=3)
        self.assertAlmostEqual(sat_sum, 1.0, places=3)
        # P1 (#102030 dark + #3B82F6 mid -> 0.5 dark, 0.5 mid); P2 (#F59E0B mid + #FEF3C7 light -> 0.5 mid, 0.5 light)
        # Equal post weights => dark=0.25, mid=0.50, light=0.25!
        self.assertAlmostEqual(trends["lightness_buckets"]["dark"]["ratio"], 0.25, places=3)
        self.assertAlmostEqual(trends["lightness_buckets"]["mid"]["ratio"], 0.50, places=3)
        self.assertAlmostEqual(trends["lightness_buckets"]["light"]["ratio"], 0.25, places=3)
        self.assertTrue(len(trends["dominant_colors"]) >= 2)
        self.assertTrue(all(len(c["example_post_ids"]) >= 1 for c in trends["dominant_colors"]))

    # ------------------------------------------------------------------
    # BDD Scenario 7: Prompts, media rate limiting with id echo & DB read-only invariance
    # ------------------------------------------------------------------
    def test_scenario_7_prompts_rate_limit_and_strict_readonly_invariance(self):
        tok = self._enable_mcp()
        self._seed_design_library()

        def db_snapshot():
            counts = {
                tbl: int(db.query_one(f"SELECT COUNT(*) AS c FROM {tbl}")["c"])
                for tbl in ("posts", "media", "tags", "post_tags", "jobs")
            }
            rows = [
                (r["id"], r["note"], r["visual_caption"], r["vlm_analyzed_at"], r["status"])
                for r in db.query("SELECT id, note, visual_caption, vlm_analyzed_at, status FROM posts ORDER BY id")
            ]
            return counts, rows

        before = db_snapshot()

        # Prompts
        for pname, pargs, needle in (
            ("design_critique", {"tag": "UI", "topic": "导航栏"}, "get_post_images"),
            ("aesthetic_profile", {"platform": "x"}, "analyze_palette_trends"),
            ("extract_design_tokens", {"color": "#1E3A8A"}, "include_palette_exports"),
        ):
            st, _, raw = self._mcp_call(
                {
                    "jsonrpc": "2.0",
                    "id": f"p-{pname}",
                    "method": "prompts/get",
                    "params": {"name": pname, "arguments": pargs},
                },
                token=tok,
            )
            self.assertEqual(st, 200)
            msgs = json.loads(raw)["result"]["messages"]
            self.assertTrue(msgs)
            self.assertIn(needle, msgs[0]["content"]["text"])

        # Exercise all 6 read-only tools
        self._rpc_tool(tok, "search_posts", {"q": "dark"})
        self._rpc_tool(tok, "get_post", {"post_id": "10001"})
        self._rpc_tool(tok, "get_post_images", {"post_ids": ["10001"], "max_side": 320})
        self._rpc_tool(tok, "list_tags", {})
        self._rpc_tool(tok, "get_library_stats", {})
        self._rpc_tool(tok, "analyze_palette_trends", {})

        # Strict read-only invariance: SQLite untouched!
        self.assertEqual(db_snapshot(), before)

        # Dual-bucket media rate limit returns HTTP 429 + Retry-After + echoed JSON-RPC id + code -32029
        with patch.object(mcp_api, "MCP_MEDIA_LIMIT", 1):
            with patch.object(mcp_api, "MCP_LIMITER", SlidingWindowLimiter()):
                st1, _, _ = self._rpc_tool(
                    tok,
                    "get_post_images",
                    {"post_ids": ["10001"], "max_side": 320},
                    req_id="req-98",
                )
                self.assertEqual(st1, 200)
                st2, hdrs2, resp2 = self._rpc_tool(
                    tok,
                    "get_post_images",
                    {"post_ids": ["10001"], "max_side": 320},
                    req_id="req-99",
                )
                self.assertEqual(st2, 429)
                self.assertIn("retry-after", hdrs2)
                self.assertEqual(resp2["id"], "req-99")
                self.assertEqual(resp2["error"]["code"], -32029)

    def test_validation_branches_r2_images_and_mocked_keyframes(self):
        tok = self._enable_mcp()
        self._seed_design_library()

        # Invalid color & invalid parameter types -> clean MCP/JSON-RPC errors
        _, _, bad_color = self._rpc_tool(tok, "search_posts", {"color": "nothex"})
        self.assertTrue(bad_color["result"].get("isError"))

        for bad_args in (
            {"limit": True},
            {"limit": 999},
            {"color_threshold": "wide"},
            {"color_threshold": 500},
            {"platform": "tiktok"},
            {"has_note": "yes"},
            {"q": 123},
        ):
            _, _, err_resp = self._rpc_tool(tok, "search_posts", bad_args)
            self.assertEqual(err_resp["error"]["code"], -32602)

        # Unknown tool -> isError=True; unknown prompt -> -32602
        _, _, unk_tool = self._rpc_tool(tok, "nonexistent_tool", {})
        self.assertTrue(unk_tool["result"].get("isError"))

        _, _, raw_p = self._mcp_call(
            {"jsonrpc": "2.0", "id": 21, "method": "prompts/get", "params": {"name": "no_such_prompt"}},
            token=tok,
        )
        self.assertEqual(json.loads(raw_p)["error"]["code"], -32602)

        # list_tags with include_empty=True includes rule presets
        _, _, tags_all = self._rpc_tool(tok, "list_tags", {"include_empty": True, "limit": 50})
        self.assertGreater(json.loads(tags_all["result"]["content"][0]["text"])["total"], 2)

        # get_post_images parameter validation errors
        for bad_img_args in (
            {},
            {"post_ids": "10001"},
            {"media_ids": "1"},
            {"post_ids": [123]},
            {"media_ids": [-1]},
        ):
            _, _, err_img = self._rpc_tool(tok, "get_post_images", bad_img_args)
            self.assertEqual(err_img["error"]["code"], -32602)

        # R2 image & lightweight R2 video (<= 25 MiB) mocked download + mocked ffmpeg contact sheet
        sample_png = self.root / "r2_sample.png"
        _make_png(sample_png, (640, 480), (60, 120, 210))
        db.upsert_post(
            {
                "id": "r2_img_post",
                "url": "https://x.com/u/status/r2_img_post",
                "author_handle": "r2img",
                "text": "r2 image post",
                "added_at": "2026-12-26T00:00:00",
                "media_kind": "mixed",
                "status": "ready",
                "source": "x",
            }
        )
        db.replace_media(
            "r2_img_post",
            [
                {
                    "kind": "image",
                    "path": "r2://keptra/posts/r2_img_post/a.png",
                    "width": 640,
                    "height": 480,
                    "filesize": 1024,
                    "position": 0,
                    "swatches": ["#3C78D2"],
                },
                {
                    "kind": "video",
                    "path": "r2://keptra/posts/r2_img_post/small.mp4",
                    "width": 640,
                    "height": 480,
                    "duration": 6.0,
                    "filesize": 1024 * 1024,
                    "position": 1,
                    "swatches": ["#3C78D2"],
                },
            ],
        )

        def fake_dl(ref: str, dest: Path):
            dest.write_bytes(sample_png.read_bytes())

        def fake_run(cmd, **kwargs):
            out = Path(cmd[-1])
            _make_png(out, (320, 240), (30, 140, 200))

            class Ok:
                returncode = 0
                stdout = b"6.0\n"

            return Ok()

        with patch.object(storage, "download", side_effect=fake_dl):
            with patch.object(mcp_engine.shutil, "which", return_value="/usr/bin/ffmpeg"):
                with patch.object(mcp_engine.subprocess, "run", side_effect=fake_run):
                    st, _, resp = self._rpc_tool(
                        tok,
                        "get_post_images",
                        {"post_ids": ["r2_img_post"], "max_images_per_post": 2, "video_keyframes": 4},
                    )
                    self.assertEqual(st, 200)
                    blocks = resp["result"]["content"]
                    imgs = [b for b in blocks if b["type"] == "image"]
                    self.assertEqual(len(imgs), 2)
                    self.assertTrue(any("keyframes=4" in b["text"] for b in blocks if b["type"] == "text"))

        # Empty trends case (no matches) returns clean zeroed ratios
        _, _, empty_tr = self._rpc_tool(tok, "analyze_palette_trends", {"tag": "__nonexistent__"})
        tr_data = json.loads(empty_tr["result"]["content"][0]["text"])
        self.assertEqual(tr_data["analyzed_posts"], 0)
        self.assertEqual(tr_data["lightness_buckets"]["dark"]["ratio"], 0.0)


if __name__ == "__main__":
    unittest.main()
