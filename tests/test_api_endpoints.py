"""Comprehensive ASGI integration tests covering all FastAPI routers and auth middleware."""
from __future__ import annotations

import asyncio
import io
import json
import os
import sqlite3
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from core import auth as core_auth, config as core_config, db, events, jobs, tagger, tunnel
from core.api import deps, events as events_router


async def asgi_request(
    asgi_app,
    method: str,
    path: str,
    *,
    query_string: str = "",
    headers: dict[str, str] | None = None,
    json_body: dict | None = None,
    client_host: str = "127.0.0.1",
    scheme: str = "http",
) -> tuple[int, list[tuple[str, str]], bytes]:
    raw_body = json.dumps(json_body).encode("utf-8") if json_body is not None else b""
    req_headers: list[tuple[bytes, bytes]] = []
    if json_body is not None:
        req_headers.append((b"content-type", b"application/json"))
    for k, v in (headers or {}).items():
        req_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": scheme,
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": query_string.encode("ascii"),
        "headers": req_headers,
        "client": (client_host, 12345),
        "server": ("127.0.0.1", 8765),
    }

    sent_body = False
    done = asyncio.Event()

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": raw_body, "more_body": False}
        await done.wait()
        return {"type": "http.disconnect"}

    status = 500
    resp_headers: list[tuple[str, str]] = []
    chunks: list[bytes] = []

    async def send(message):
        nonlocal status
        if message["type"] == "http.response.start":
            status = int(message["status"])
            for k, v in message.get("headers", []):
                resp_headers.append((k.decode("latin-1").lower(), v.decode("latin-1")))
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))
            if not message.get("more_body", False):
                done.set()

    await asgi_app(scope, receive, send)
    return status, resp_headers, b"".join(chunks)


def _header_map(headers: list[tuple[str, str]]) -> dict[str, str]:
    return {k: v for k, v in headers}


def _extract_session_cookie(headers: list[tuple[str, str]]) -> str:
    for k, v in headers:
        if k == "set-cookie" and v.startswith(f"{core_auth.COOKIE_NAME}="):
            return v.split(";", 1)[0]
    return ""


class ApiEndpointsIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.addCleanup(self.conn.close)
        self.settings_path = self.root / "settings.json"
        self.rules_path = self.root / "tag_rules.json"
        self.auth_file = self.root / "auth.json"
        self.secret_file = self.root / "secret.key"
        self.token_file = self.root / "api_token.json"
        self.media_dir = self.root / "media"
        self.media_dir.mkdir(parents=True, exist_ok=True)

        core_config.clear_settings_cache()
        self.addCleanup(core_config.clear_settings_cache)
        deps.PUBLIC_CACHE.clear()
        deps.PUBLIC_LIMITER._hits.clear()
        core_auth.limiter._failures.clear()
        core_auth.limiter._blocked_until.clear()

        orig_api_env = os.environ.pop("KEPTRA_API_TOKEN", None)
        if orig_api_env is not None:
            self.addCleanup(os.environ.__setitem__, "KEPTRA_API_TOKEN", orig_api_env)

        for p in [
            patch.object(db, "get_conn", return_value=self.conn),
            patch.object(core_config, "SETTINGS_PATH", self.settings_path),
            patch.object(core_config, "MEDIA_DIR", self.media_dir),
            patch.object(core_config, "STATIC_DIR", self.root),
            patch.object(tagger, "TAG_RULES_PATH", self.rules_path),
            patch.object(core_auth, "AUTH_FILE", self.auth_file),
            patch.object(core_auth, "SECRET_FILE", self.secret_file),
            patch.object(core_auth, "API_TOKEN_FILE", self.token_file),
            patch.object(core_auth, "_SECRET", None),
            patch.object(core_auth, "_api_token", None),
            patch.object(core_auth, "_generated_api_token", None),
            patch.dict(
                os.environ,
                {"KEPTRA_USERNAME": "admin", "KEPTRA_PASSWORD": "correct-password"},
                clear=False,
            ),
        ]:
            p.start()
            self.addCleanup(p.stop)

        db.init_db()
        core_auth.auth.configure()
        self.api_token = core_auth.get_api_token()
        self.bearer = {"Authorization": f"Bearer {self.api_token}"}

        import app as app_mod
        self.app_mod = app_mod
        self.asgi = app_mod.create_app(init_runtime=False, mount_static=False)

    def _seed_post(
        self,
        post_id: str = "1001",
        *,
        status: str = "ready",
        text: str = "FastAPI architecture testing",
        author: str = "alice",
        media_kind: str = "image",
        with_file: bool = True,
    ) -> None:
        db.upsert_post({
            "id": post_id,
            "url": f"https://x.com/{author}/status/{post_id}",
            "author_name": author.title(),
            "author_handle": author,
            "text": text,
            "lang": "en",
            "created_at": "2026-06-01T10:00:00Z",
            "favorite_count": 42,
            "reply_count": 5,
            "media_kind": media_kind,
            "duration": 12.5 if media_kind == "video" else None,
            "status": status,
            "note": "private-note",
            "added_at": "2026-06-01T10:05:00Z",
        })
        if with_file:
            pdir = self.media_dir / post_id
            pdir.mkdir(parents=True, exist_ok=True)
            img = pdir / "image_1.jpg"
            img.write_bytes(b"\xff\xd8\xffdemo-jpeg")
            db.replace_media(post_id, [{
                "kind": "image",
                "path": f"{post_id}/image_1.jpg",
                "mime": "image/jpeg",
                "width": 800,
                "height": 600,
                "filesize": img.stat().st_size,
                "position": 0,
            }])

    # ------------------------------------------------------------ auth & middleware

    def test_auth_login_lockout_cookie_token_rotation_and_plugin_zip(self):
        # Wrong password triggers 401 and eventually 429 lockout
        for _ in range(core_auth.limiter.max_attempts):
            st, _, _ = asyncio.run(
                asgi_request(
                    self.asgi,
                    "POST",
                    "/api/auth/login",
                    json_body={"username": "admin", "password": "wrong"},
                )
            )
            self.assertEqual(st, 401)

        st, hdrs, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/auth/login",
                json_body={"username": "admin", "password": "correct-password"},
            )
        )
        self.assertEqual(st, 429)
        self.assertIn("retry-after", _header_map(hdrs))

        # Clear limiter and log in cleanly over HTTPS proxy header
        core_auth.limiter.clear("ip:127.0.0.1")
        core_auth.limiter.clear("user:admin")
        st, hdrs, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/auth/login",
                headers={"X-Forwarded-Proto": "https"},
                json_body={"username": "admin", "password": "correct-password"},
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["username"], "admin")
        cookie = _extract_session_cookie(hdrs)
        self.assertTrue(cookie.startswith(f"{core_auth.COOKIE_NAME}="))
        self.assertTrue(any("secure" in v.lower() for k, v in hdrs if k == "set-cookie"))

        # /api/auth/me works for cookie & bearer, fails for anon
        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/api/auth/me"))
        self.assertEqual(st, 401)
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/auth/me", headers={"Cookie": cookie})
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"authenticated": True, "username": "admin"})
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/auth/me", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"authenticated": True, "username": "api"})

        # View & rotate token require browser session cookie (not Bearer)
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/auth/token", headers=self.bearer)
        )
        self.assertEqual(st, 401)
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/auth/token", headers={"Cookie": cookie})
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["token"], self.api_token)

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/auth/token/rotate", headers={"Cookie": cookie})
        )
        self.assertEqual(st, 200)
        rotated = json.loads(body)["token"]
        self.assertNotEqual(rotated, self.api_token)
        self.assertTrue(rotated.startswith(core_auth.API_TOKEN_PREFIX))

        # Old token is now rejected, new token accepted
        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/api/stats", headers=self.bearer))
        self.assertEqual(st, 401)
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/stats", headers={"Authorization": f"Bearer {rotated}"})
        )
        self.assertEqual(st, 200)

        # Logout clears cookie
        st, hdrs, body = asyncio.run(asgi_request(self.asgi, "POST", "/api/auth/logout"))
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"ok": True})

        # Extension zip download
        st, hdrs, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/plugin/download",
                headers={"Authorization": f"Bearer {rotated}"},
            )
        )
        self.assertEqual(st, 200)
        with zipfile.ZipFile(io.BytesIO(body)) as zf:
            names = zf.namelist()
            self.assertTrue(any(n.endswith("manifest.json") for n in names))

        # OPTIONS preflight passes without auth
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "OPTIONS",
                "/api/download",
                headers={
                    "Origin": "https://x.com",
                    "Access-Control-Request-Method": "POST",
                },
            )
        )
        self.assertEqual(st, 200)

    def test_client_ip_and_public_rate_limit_and_404_json(self):
        # Unknown API route returns JSON 404
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/does-not-exist", headers=self.bearer)
        )
        self.assertEqual(st, 404)
        self.assertIn("detail", json.loads(body))

        # Public rate limiting respects CF-Connecting-IP
        with patch.object(self.app_mod, "public_rate_limit", return_value=("public", 1, 60.0)):
            st1, hdrs1, _ = asyncio.run(
                asgi_request(
                    self.asgi,
                    "GET",
                    "/public/tags",
                    headers={"CF-Connecting-IP": "198.51.100.2"},
                )
            )
            self.assertEqual(st1, 200)
            self.assertEqual(_header_map(hdrs1).get("cache-control"), "public, max-age=15")

            st2, hdrs2, _ = asyncio.run(
                asgi_request(
                    self.asgi,
                    "GET",
                    "/public/tags",
                    headers={"CF-Connecting-IP": "198.51.100.2"},
                )
            )
            self.assertEqual(st2, 429)
            self.assertIn("retry-after", _header_map(hdrs2))

        # Untrusted direct peer cannot spoof X-Forwarded-For; local proxy can
        class _FakeReq:
            def __init__(self, host, headers):
                self.client = type("C", (), {"host": host})()
                self.headers = headers

        self.assertEqual(
            deps.client_ip(_FakeReq("203.0.113.5", {"x-forwarded-for": "1.2.3.4"})),
            "203.0.113.5",
        )
        self.assertEqual(
            deps.client_ip(_FakeReq("127.0.0.1", {"x-forwarded-for": "198.51.100.9, 10.0.0.1"})),
            "198.51.100.9",
        )

    # ------------------------------------------------------------ jobs

    def test_download_list_and_retry_jobs(self):
        # Empty submission -> 400
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/download", headers=self.bearer, json_body={"urls": ""})
        )
        self.assertEqual(st, 400)

        # Mixed valid & invalid URLs
        with patch.object(jobs.runner, "submit", return_value="job-abc") as mock_submit:
            st, _, body = asyncio.run(
                asgi_request(
                    self.asgi,
                    "POST",
                    "/api/download",
                    headers=self.bearer,
                    json_body={
                        "urls": "https://x.com/u/status/12345, not-a-url",
                        "auto_tag": False,
                    },
                )
            )
            self.assertEqual(st, 200)
            data = json.loads(body)
            self.assertEqual(data["queued"], 1)
            self.assertEqual(data["job_ids"], ["job-abc"])
            self.assertEqual(data["rejected"], ["not-a-url"])
            mock_submit.assert_called_once_with("https://x.com/u/status/12345", auto_tag=False)

        # Seed a real job row, list and retry it
        db.create_job("j-retry", "https://x.com/u/status/555", "555", auto_tag=False)
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/jobs", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertEqual(len(json.loads(body)["items"]), 1)

        with patch.object(jobs.runner, "submit", return_value="j-retry-2") as mock_retry:
            st, _, body = asyncio.run(
                asgi_request(self.asgi, "POST", "/api/jobs/j-retry/retry", headers=self.bearer)
            )
            self.assertEqual(st, 200)
            self.assertEqual(json.loads(body)["job_id"], "j-retry-2")
            mock_retry.assert_called_once_with("https://x.com/u/status/555", auto_tag=False)

        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/jobs/missing/retry", headers=self.bearer)
        )
        self.assertEqual(st, 404)

        # Shortcut raw share text submission (payload.text) & extraction fallback (payload.url)
        with patch.object(jobs.runner, "submit", return_value="job-xhs") as mock_text:
            st, _, body = asyncio.run(
                asgi_request(
                    self.asgi,
                    "POST",
                    "/api/download",
                    headers=self.bearer,
                    json_body={
                        "text": "75 标题，超好看！http://xhslink.com/o/97LvNxmEgAw，复制本条信息",
                        "auto_tag": True,
                    },
                )
            )
            self.assertEqual(st, 200)
            data = json.loads(body)
            self.assertEqual(data["queued"], 1)
            self.assertEqual(data["job_ids"], ["job-xhs"])
            self.assertEqual(data["rejected"], [])
            mock_text.assert_called_once_with("https://xhslink.com/o/97LvNxmEgAw", auto_tag=True)

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/download",
                headers=self.bearer,
                json_body={"text": "no links here"},
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["queued"], 0)
        self.assertEqual(json.loads(body)["rejected"], ["no links here"])

        with patch.object(jobs.runner, "submit", return_value="job-url-extract") as mock_url:
            st, _, body = asyncio.run(
                asgi_request(
                    self.asgi,
                    "POST",
                    "/api/download",
                    headers=self.bearer,
                    json_body={"url": "分享 http://xhslink.com/o/97LvNxmEgAw"},
                )
            )
            self.assertEqual(st, 200)
            self.assertEqual(json.loads(body)["queued"], 1)
            mock_url.assert_called_once_with("https://xhslink.com/o/97LvNxmEgAw", auto_tag=None)

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/download",
                headers=self.bearer,
                json_body={"text": "https://127.0.0.1/https://x.com/u/status/1"},
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["queued"], 0)

    # ------------------------------------------------------------ posts, public & tags

    def test_posts_crud_bulk_authors_export_and_public_surface(self):
        self._seed_post("1001", text="OpenAI GPT-5 demo", author="alice", media_kind="image")
        self._seed_post("1002", status="failed", text="broken post", author="bob", with_file=False)

        # List with filters & sorts
        for qs in (
            "tag=__untagged__",
            "q=OpenAI",
            "kind=image&author=alice&sort=size",
            "sort=old",
            "sort=added",
            "sort=duration",
        ):
            st, _, body = asyncio.run(
                asgi_request(self.asgi, "GET", "/api/posts", query_string=qs, headers=self.bearer)
            )
            self.assertEqual(st, 200)
            self.assertIn("items", json.loads(body))

        # Single post get / 404
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/posts/1001", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["note"], "private-note")
        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/api/posts/nope", headers=self.bearer))
        self.assertEqual(st, 404)

        # Public single post hides private note and rejects failed posts
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/1001"))
        self.assertEqual(st, 200)
        self.assertNotIn("note", json.loads(body))
        # Second call hits TTL cache
        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/1001"))
        self.assertEqual(st, 200)
        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/1002"))
        self.assertEqual(st, 404)

        # Patch note & tags
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "PATCH",
                "/api/posts/1001",
                headers=self.bearer,
                json_body={"note": "updated-note", "tags": ["AI", "设计"]},
            )
        )
        self.assertEqual(st, 200)
        patched = json.loads(body)
        self.assertEqual(patched["note"], "updated-note")
        self.assertEqual(set(patched["tags"]), {"AI", "设计"})

        # Filter by specific tag
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts", query_string="tag=AI", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["total"], 1)

        # Download ZIP bundle (both private and public)
        st, hdrs, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts/1001/download", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        with zipfile.ZipFile(io.BytesIO(body)) as zf:
            self.assertIn("image_1.jpg", zf.namelist())
            self.assertIn("OpenAI GPT-5 demo", zf.read("tweet.txt").decode("utf-8"))

        st, hdrs, _ = asyncio.run(
            asgi_request(self.asgi, "GET", "/public/posts/1001/download")
        )
        self.assertEqual(st, 200)
        self.assertEqual(_header_map(hdrs).get("cache-control"), "no-store")

        # Missing media -> 404
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts/1002/download", headers=self.bearer)
        )
        self.assertEqual(st, 404)

        # Authors, tags, retag, retag-all, bulk
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/authors", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(json.loads(body)["items"]), 2)

        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/tags", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertIn("untagged", json.loads(body))

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/posts/1001/retag", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertIn("AI", json.loads(body)["tags"])

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/posts/retag-all", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["retagged"], 2)

        # Bulk add_tags, retag, invalid action, empty ids, delete
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/posts/bulk", headers=self.bearer, json_body={"ids": []})
        )
        self.assertEqual(st, 400)
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/bulk",
                headers=self.bearer,
                json_body={"ids": ["1001"], "action": "unknown"},
            )
        )
        self.assertEqual(st, 400)
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/bulk",
                headers=self.bearer,
                json_body={"ids": ["1001"], "action": "add_tags", "tags": ["精选"]},
            )
        )
        self.assertEqual(st, 200)
        self.assertIn("精选", db.post_tag_names("1001"))

        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/bulk",
                headers=self.bearer,
                json_body={"ids": ["1001"], "action": "retag"},
            )
        )
        self.assertEqual(st, 200)

        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/bulk",
                headers=self.bearer,
                json_body={"ids": ["1002"], "action": "delete", "permanent": True},
            )
        )
        self.assertEqual(st, 200)
        self.assertIsNone(db.get_post("1002"))

        # Default DELETE is soft delete (preserves files); permanent=true removes row & files
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "DELETE", "/api/posts/1001", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"deleted": True, "soft": True, "id": "1001"})
        self.assertTrue((self.media_dir / "1001").exists())

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "DELETE",
                "/api/posts/1001",
                query_string="permanent=true",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"deleted": True, "soft": False, "id": "1001"})
        self.assertFalse((self.media_dir / "1001").exists())

        # Tag validation edge cases
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/tags", headers=self.bearer, json_body={"name": "  "})
        )
        self.assertEqual(st, 400)
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/tags/rename",
                headers=self.bearer,
                json_body={"old": "", "new": "x"},
            )
        )
        self.assertEqual(st, 400)
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/tags/rename",
                headers=self.bearer,
                json_body={"old": "nonexistent", "new": "x", "color": "#112233"},
            )
        )
        self.assertEqual(st, 404)

    # ------------------------------------------------------------ settings, rules, stats & tunnel

    def test_settings_rules_stats_and_tunnel_endpoints(self):
        # Save LLM secret, verify GET masks it, and saving '***' preserves it
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/settings",
                headers=self.bearer,
                json_body={"llm_api_key": "sk-real-secret", "concurrent_downloads": 4},
            )
        )
        self.assertEqual(st, 200)
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/settings", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["llm_api_key"], "***")

        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/settings",
                headers=self.bearer,
                json_body={"llm_api_key": "***", "max_height": 720},
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(core_config.load_settings()["llm_api_key"], "sk-real-secret")

        # Rules GET / POST validation
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/rules", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertIn("categories", json.loads(body))

        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/rules", headers=self.bearer, json_body={"rules": {}})
        )
        self.assertEqual(st, 400)

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/rules",
                headers=self.bearer,
                json_body={"rules": {"version": 1, "categories": {"Custom": {"keywords": ["foo"]}}}},
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["categories"], 1)

        # Stats
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/api/stats", headers=self.bearer))
        self.assertEqual(st, 200)
        self.assertIn("disk_free", json.loads(body))

        # Tunnel endpoints (mocked manager so no real binary runs)
        fake_status = {"status": "stopped", "public_url": ""}
        with (
            patch.object(tunnel.manager, "status", return_value=fake_status),
            patch.object(tunnel, "save_tunnel_config") as mock_save_cfg,
            patch.object(tunnel.manager, "start", return_value={"status": "starting"}),
            patch.object(tunnel.manager, "stop", return_value=fake_status),
            patch.object(tunnel.manager, "install", return_value={"ok": True, "provider": "cloudflared"}),
        ):
            st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/api/tunnel/status", headers=self.bearer))
            self.assertEqual(st, 200)
            st, _, _ = asyncio.run(
                asgi_request(self.asgi, "POST", "/api/tunnel/config", headers=self.bearer, json_body={"auto_start": True})
            )
            self.assertEqual(st, 200)
            mock_save_cfg.assert_called_once()
            st, _, _ = asyncio.run(
                asgi_request(self.asgi, "POST", "/api/tunnel/start", headers=self.bearer, json_body={})
            )
            self.assertEqual(st, 200)
            st, _, _ = asyncio.run(asgi_request(self.asgi, "POST", "/api/tunnel/stop", headers=self.bearer))
            self.assertEqual(st, 200)
            st, _, _ = asyncio.run(
                asgi_request(
                    self.asgi,
                    "POST",
                    "/api/tunnel/install",
                    headers=self.bearer,
                    json_body={"provider": "cloudflared"},
                )
            )
            self.assertEqual(st, 200)

        # Tunnel error mappings
        with patch.object(tunnel.manager, "start", side_effect=FileNotFoundError("no bin")):
            st, _, _ = asyncio.run(asgi_request(self.asgi, "POST", "/api/tunnel/start", headers=self.bearer))
            self.assertEqual(st, 400)
        with patch.object(tunnel.manager, "start", side_effect=ValueError("bad cfg")):
            st, _, _ = asyncio.run(asgi_request(self.asgi, "POST", "/api/tunnel/start", headers=self.bearer))
            self.assertEqual(st, 400)
        with patch.object(tunnel.manager, "start", side_effect=RuntimeError("crash")):
            st, _, _ = asyncio.run(asgi_request(self.asgi, "POST", "/api/tunnel/start", headers=self.bearer))
            self.assertEqual(st, 500)
        with patch.object(tunnel.manager, "install", side_effect=ValueError("bad provider")):
            st, _, _ = asyncio.run(
                asgi_request(self.asgi, "POST", "/api/tunnel/install", headers=self.bearer, json_body={"provider": "x"})
            )
            self.assertEqual(st, 400)
        with patch.object(tunnel.manager, "install", side_effect=OSError("net err")):
            st, _, _ = asyncio.run(
                asgi_request(self.asgi, "POST", "/api/tunnel/install", headers=self.bearer, json_body={"provider": "frpc"})
            )
            self.assertEqual(st, 500)

    # ------------------------------------------------------------ SSE stream

    def test_sse_events_endpoint_streams_frames_and_cleans_up(self):
        async def run_sse():
            scope = {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/api/events",
                "raw_path": b"/api/events",
                "query_string": b"",
                "headers": [(b"authorization", f"Bearer {self.api_token}".encode("ascii"))],
                "client": ("127.0.0.1", 12345),
                "server": ("127.0.0.1", 8765),
            }
            frames: list[bytes] = []
            disconnected = asyncio.Event()

            async def receive():
                await disconnected.wait()
                return {"type": "http.disconnect"}

            async def send(msg):
                if msg["type"] == "http.response.body":
                    chunk = msg.get("body", b"")
                    if chunk:
                        frames.append(chunk)
                        if len(frames) == 1:
                            # After receiving "connected", publish a live event
                            events.bus.publish("job", {"id": "j-sse", "status": "running"})
                        elif len(frames) >= 2:
                            disconnected.set()

            await asyncio.wait_for(self.asgi(scope, receive, send), timeout=3.0)
            return b"".join(frames).decode("utf-8")

        with patch.object(events_router, "HEARTBEAT_SECONDS", 0.05):
            output = asyncio.run(run_sse())
        self.assertIn("event: connected", output)
        self.assertIn("event: job", output)
        self.assertIn('"id": "j-sse"', output)
        self.assertEqual(events.bus.subscriber_count(), 0)


if __name__ == "__main__":
    unittest.main()
