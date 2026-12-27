"""Tests for architecture optimizations: settings cache, FTS5, transactions, SSE, media signing and ASGI API."""
from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from core import auth as core_auth, config as core_config, db, events, jobs


async def _asgi_request(
    asgi_app,
    method: str,
    path: str,
    *,
    query_string: str = "",
    headers: dict[str, str] | None = None,
    json_body: dict | None = None,
) -> tuple[int, dict[str, str], bytes]:
    raw_body = json.dumps(json_body).encode("utf-8") if json_body is not None else b""
    req_headers = []
    if json_body is not None:
        req_headers.append((b"content-type", b"application/json"))
    for k, v in (headers or {}).items():
        req_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": query_string.encode("ascii"),
        "headers": req_headers,
        "client": ("127.0.0.1", 12345),
        "server": ("127.0.0.1", 8765),
    }

    sent_body = False

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": raw_body, "more_body": False}
        return {"type": "http.disconnect"}

    status = 500
    resp_headers: dict[str, str] = {}
    chunks: list[bytes] = []

    async def send(message):
        nonlocal status
        if message["type"] == "http.response.start":
            status = int(message["status"])
            for k, v in message.get("headers", []):
                resp_headers[k.decode("latin-1").lower()] = v.decode("latin-1")
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    await asgi_app(scope, receive, send)
    return status, resp_headers, b"".join(chunks)


class SettingsCacheTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.settings_path = Path(self.temp.name) / "settings.json"
        core_config.clear_settings_cache()

    def tearDown(self):
        core_config.clear_settings_cache()
        self.temp.cleanup()

    def test_load_settings_caches_by_stat_and_invalidates_on_save(self):
        self.settings_path.write_text(
            json.dumps({"concurrent_downloads": 3, "public_require_auth": False}),
            "utf-8",
        )
        orig_read_text = Path.read_text
        calls = {"count": 0}

        def counting_read(path_self, *args, **kwargs):
            if path_self == self.settings_path:
                calls["count"] += 1
            return orig_read_text(path_self, *args, **kwargs)

        with patch.object(core_config, "SETTINGS_PATH", self.settings_path):
            with patch.object(Path, "read_text", counting_read):
                first = core_config.load_settings()
                first["concurrent_downloads"] = 99  # caller mutation must not poison cache
                second = core_config.load_settings()
                self.assertEqual(second["concurrent_downloads"], 3)
                self.assertEqual(calls["count"], 1)

            core_config.save_settings({"public_require_auth": True})
            updated = core_config.load_settings()
            self.assertTrue(updated["public_require_auth"])
            self.assertEqual(updated["concurrent_downloads"], 3)


class DatabaseOptimizationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp.name) / "test.db"
        self.local = threading.local()
        self.patches = [
            patch.object(db, "DB_PATH", self.db_path),
            patch.object(db, "_local", self.local),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        conn = getattr(self.local, "conn", None)
        if conn is not None:
            conn.close()
        for p in reversed(self.patches):
            p.stop()
        self.temp.cleanup()

    def test_legacy_migration_backfills_fts5_and_auto_tag_column(self):
        # Create a legacy schema without jobs.auto_tag and without posts_fts.
        conn = db.get_conn()
        conn.executescript(
            """
            CREATE TABLE posts (
                id TEXT PRIMARY KEY, url TEXT, author_name TEXT, author_handle TEXT,
                author_avatar TEXT, author_verified INTEGER DEFAULT 0, text TEXT DEFAULT '',
                lang TEXT, created_at TEXT, favorite_count INTEGER DEFAULT 0,
                reply_count INTEGER DEFAULT 0, media_kind TEXT DEFAULT 'text',
                duration REAL, width INTEGER, height INTEGER, poster_path TEXT,
                note TEXT DEFAULT '', status TEXT DEFAULT 'ready', error TEXT,
                source TEXT, tagged_at TEXT, added_at TEXT
            );
            CREATE TABLE jobs (
                id TEXT PRIMARY KEY, url TEXT, post_id TEXT, status TEXT DEFAULT 'queued',
                stage TEXT, progress REAL DEFAULT 0, message TEXT, error TEXT,
                created_at TEXT, started_at TEXT, finished_at TEXT
            );
            """
        )
        conn.execute(
            "INSERT INTO posts (id, text, author_handle, author_name, status, added_at) "
            "VALUES ('100', '深度学习与人工智能架构优化', 'alice', 'Alice Chen', 'ready', '2026-01-01T00:00:00Z')"
        )
        conn.commit()

        db.init_db()
        self.assertTrue(db._has_column(conn, "jobs", "auto_tag"))
        self.assertTrue(db._has_fts(conn))

        # CJK >= 3 chars hits FTS5 trigram index
        total, rows, _, _ = db.query_posts_rows(q="人工智能")
        self.assertEqual(total, 1)
        self.assertEqual(rows[0]["id"], "100")

        # Short query (< 3 chars) falls back to LIKE
        total_short, rows_short, _, _ = db.query_posts_rows(q="深度")
        self.assertEqual(total_short, 1)
        self.assertEqual(rows_short[0]["id"], "100")

        # Insert + update + delete keep FTS5 synchronized
        db.upsert_post({
            "id": "200",
            "text": "FastAPI modular architecture",
            "author_handle": "bob",
            "author_name": "Bob",
            "status": "ready",
        })
        total_en, rows_en, _, _ = db.query_posts_rows(q="modular")
        self.assertEqual(total_en, 1)
        self.assertEqual(rows_en[0]["id"], "200")

        db.delete_post_records("200")
        total_after, _, _, _ = db.query_posts_rows(q="modular")
        self.assertEqual(total_after, 0)

    def test_job_auto_tag_is_persisted_for_recovery(self):
        db.init_db()
        db.create_job("j1", "https://x.com/u/status/1", "1", auto_tag=False)
        db.create_job("j2", "https://x.com/u/status/2", "2", auto_tag=True)
        db.create_job("j3", "https://x.com/u/status/3", "3", auto_tag=None)
        queued = {row["id"]: row["auto_tag"] for row in db.list_queued_jobs()}
        self.assertEqual(queued["j1"], 0)
        self.assertEqual(queued["j2"], 1)
        self.assertIsNone(queued["j3"])

    def test_transaction_rolls_back_on_error(self):
        db.init_db()
        db.ensure_tag("keep-me", "manual")
        with self.assertRaises(RuntimeError):
            with db.transaction() as conn:
                conn.execute("DELETE FROM tags WHERE name='keep-me'")
                raise RuntimeError("boom")
        names = [t["name"] for t in db.tag_counts()]
        self.assertIn("keep-me", names)


class SignedMediaAndEventBusTests(unittest.TestCase):
    def test_signed_media_token_binds_path_and_expiry(self):
        sig = core_auth.sign_media_token("123/photo.jpg", ttl=120)
        self.assertTrue(core_auth.verify_media_token(sig, "/media/123/photo.jpg"))
        self.assertTrue(core_auth.verify_media_token(sig, "123/photo.jpg"))
        self.assertFalse(core_auth.verify_media_token(sig, "/media/123/other.jpg"))
        self.assertFalse(core_auth.verify_media_token("invalid", "/media/123/photo.jpg"))

        with patch.object(core_auth.time, "time", return_value=time.time() + 500):
            self.assertFalse(core_auth.verify_media_token(sig, "/media/123/photo.jpg"))

    def test_event_bus_cross_thread_delivery(self):
        bus = events.EventBus()
        received: list[str] = []

        async def run():
            async with bus.subscribe() as queue:
                self.assertEqual(bus.subscriber_count(), 1)
                worker = threading.Thread(
                    target=lambda: bus.publish("job", {"id": "j1", "progress": 0.5})
                )
                worker.start()
                frame = await asyncio.wait_for(queue.get(), timeout=2.0)
                worker.join(timeout=2.0)
                received.append(frame)
            self.assertEqual(bus.subscriber_count(), 0)

        asyncio.run(run())
        self.assertEqual(len(received), 1)
        self.assertIn("event: job", received[0])
        self.assertIn('"progress": 0.5', received[0])


class AsgiIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.addCleanup(self.conn.close)
        self.settings_path = self.root / "settings.json"
        core_config.clear_settings_cache()
        self.addCleanup(core_config.clear_settings_cache)

        for p in [
            patch.object(db, "get_conn", return_value=self.conn),
            patch.object(core_config, "SETTINGS_PATH", self.settings_path),
            patch.object(core_config, "MEDIA_DIR", self.root),
            patch.object(core_config, "STATIC_DIR", self.root),
            patch.dict(os.environ, {"XBOARD_PASSWORD": "secret", "XBOARD_API_TOKEN": "xb_test_tok"}),
            patch.object(core_auth, "_api_token", None),
        ]:
            p.start()
            self.addCleanup(p.stop)

        db.init_db()
        core_auth.auth.configure()

        import app as app_mod
        self.app_mod = app_mod
        self.app_mod.PUBLIC_CACHE.clear()
        self.asgi = app_mod.create_app(init_runtime=False, mount_static=False)

    def test_auth_tags_posts_and_signed_media_middleware(self):
        # 1. Health check is public
        status, _, body = asyncio.run(_asgi_request(self.asgi, "GET", "/healthz"))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"ok": True})

        # 2. Protected API rejects anonymous, accepts Bearer token
        status, _, _ = asyncio.run(_asgi_request(self.asgi, "GET", "/api/posts"))
        self.assertEqual(status, 401)

        auth_hdr = {"Authorization": "Bearer xb_test_tok"}
        status, _, body = asyncio.run(_asgi_request(self.asgi, "GET", "/api/posts", headers=auth_hdr))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["total"], 0)

        # 3. Create, rename and delete tags via Pydantic endpoints
        status, _, body = asyncio.run(
            _asgi_request(self.asgi, "POST", "/api/tags", headers=auth_hdr, json_body={"name": "架构"})
        )
        self.assertEqual(status, 200)
        tag_id = json.loads(body)["id"]

        status, _, _ = asyncio.run(
            _asgi_request(
                self.asgi,
                "POST",
                "/api/tags/rename",
                headers=auth_hdr,
                json_body={"old": "架构", "new": "系统架构"},
            )
        )
        self.assertEqual(status, 200)

        status, _, _ = asyncio.run(
            _asgi_request(self.asgi, "DELETE", f"/api/tags/{tag_id}", headers=auth_hdr)
        )
        self.assertEqual(status, 200)

        # 4. Signed media URL works when public_require_auth is enabled
        core_config.save_settings({"public_require_auth": True})
        status, _, body = asyncio.run(
            _asgi_request(
                self.asgi,
                "POST",
                "/api/media/sign",
                headers=auth_hdr,
                json_body={"paths": ["123/photo.jpg"], "ttl": 300},
            )
        )
        self.assertEqual(status, 200)
        signed_url = json.loads(body)["items"]["123/photo.jpg"]
        path_part, qs_part = signed_url.split("?", 1)

        # Anonymous /media/123/photo.jpg without sig -> 401
        status, _, _ = asyncio.run(_asgi_request(self.asgi, "GET", path_part))
        self.assertEqual(status, 401)

        # Signed URL passes auth middleware (returns 404 only because mount_static=False)
        status, _, _ = asyncio.run(_asgi_request(self.asgi, "GET", path_part, query_string=qs_part))
        self.assertNotEqual(status, 401)

        # Reusing the same signature on a different path -> 401
        status, _, _ = asyncio.run(
            _asgi_request(self.asgi, "GET", "/media/999/other.jpg", query_string=qs_part)
        )
        self.assertEqual(status, 401)


class GeneratedTypesSyncTests(unittest.TestCase):
    def test_generated_ts_types_are_up_to_date(self):
        import importlib.util

        script = Path(__file__).resolve().parent.parent / "scripts" / "gen_ts_types.py"
        spec = importlib.util.spec_from_file_location("gen_ts_types", script)
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.assertEqual(mod.main(["--check"]), 0)


if __name__ == "__main__":
    unittest.main()
