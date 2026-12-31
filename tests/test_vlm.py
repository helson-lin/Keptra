"""BDD tests for Phase 3-A: optional VLM visual understanding and semantic search."""
from __future__ import annotations

import asyncio
import io
import json
import os
import sqlite3
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from core import auth as core_auth, config as core_config, db, jobs, storage, vlm
from tests.test_architecture import _asgi_request


def _make_image(path: Path, size: tuple[int, int], color: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", size, color)
    img.save(path, format="PNG")


class VlmPureUnitTests(unittest.TestCase):
    def test_url_resolution_and_config_validation(self):
        # BDD Scenario 4: 4 URL forms + local Ollama without key vs public requires key
        self.assertEqual(
            vlm.resolve_chat_completions_url("http://127.0.0.1:11434"),
            "http://127.0.0.1:11434/v1/chat/completions",
        )
        self.assertEqual(
            vlm.resolve_chat_completions_url("https://api.openai.com/v1/"),
            "https://api.openai.com/v1/chat/completions",
        )
        self.assertEqual(
            vlm.resolve_chat_completions_url(
                "https://generativelanguage.googleapis.com/v1beta/openai"
            ),
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        )
        self.assertEqual(
            vlm.resolve_chat_completions_url("https://example.com/v1/chat/completions"),
            "https://example.com/v1/chat/completions",
        )
        with self.assertRaises(vlm.VlmConfigError):
            vlm.resolve_chat_completions_url("")
        with self.assertRaises(vlm.VlmConfigError):
            vlm.resolve_chat_completions_url("ftp://example.com")

        # Local Ollama allowed without API key; remote host requires API key
        self.assertTrue(
            vlm.is_vlm_configured(
                {"llm_base_url": "http://127.0.0.1:11434", "llm_model": "qwen2.5vl:7b", "llm_api_key": ""}
            )
        )
        self.assertFalse(
            vlm.is_vlm_configured(
                {"llm_base_url": "https://api.openai.com/v1", "llm_model": "gpt-4o-mini", "llm_api_key": ""}
            )
        )
        self.assertTrue(
            vlm.is_vlm_configured(
                {"llm_base_url": "https://api.openai.com/v1", "llm_model": "gpt-4o-mini", "llm_api_key": "sk-123"}
            )
        )
        self.assertEqual(
            vlm.sanitize_error_message("bad auth sk-secret-999 failed", "sk-secret-999"),
            "bad auth *** failed",
        )
        self.assertTrue(vlm.is_sparse_text("🔥 https://t.co/abc @alice"))
        self.assertFalse(vlm.is_sparse_text("这是一段非常完整的长正文介绍，包含很多有用的设计背景说明与细节。"))

    def test_single_and_collage_image_preprocessing(self):
        # BDD Scenario 3: single large image <= 768px & 5 images -> 1 768x768 2x2 collage
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            big = root / "big.png"
            _make_image(big, (2400, 1600), (20, 100, 220))
            single_jpeg = vlm.build_vlm_image_jpeg([big])
            self.assertIsNotNone(single_jpeg)
            with Image.open(io.BytesIO(single_jpeg)) as img:
                self.assertEqual(img.format, "JPEG")
                self.assertLessEqual(max(img.size), 768)
                self.assertEqual(img.size, (768, 512))

            multi_paths = []
            for idx, col in enumerate([(220, 30, 30), (30, 180, 70), (30, 80, 220), (230, 190, 20), (120, 30, 190)]):
                p = root / f"m{idx}.png"
                _make_image(p, (400, 300), col)
                multi_paths.append(p)
            collage_jpeg = vlm.build_vlm_image_jpeg(multi_paths)
            self.assertIsNotNone(collage_jpeg)
            with Image.open(io.BytesIO(collage_jpeg)) as img:
                self.assertEqual(img.format, "JPEG")
                self.assertEqual(img.size, (768, 768))

            self.assertIsNone(vlm.build_vlm_image_jpeg([root / "missing.png"]))

    def test_response_parsing_and_tag_guardrails(self):
        # Markdown fenced JSON
        fenced = '```json\n{"caption_zh":"深色仪表盘","caption_en":"dark dashboard","ocr":"$99","tags":["#设计","拼图","极简UI"]}\n```'
        parsed = vlm.parse_vlm_response(fenced)
        self.assertIn("深色仪表盘", parsed["visual_caption"])
        self.assertIn("dark dashboard", parsed["visual_caption"])
        self.assertIn("OCR: $99", parsed["visual_caption"])

        # Taxonomy-first guardrails
        vocab = ["设计", "AI", "科技"]
        self.assertEqual(
            vlm.filter_vlm_tags(parsed["tags"], tag_mode="existing_only", vocabulary=vocab),
            ["设计"],
        )
        self.assertEqual(
            vlm.filter_vlm_tags(parsed["tags"], tag_mode="allow_new", vocabulary=vocab),
            ["设计", "极简UI"],
        )
        self.assertEqual(
            vlm.filter_vlm_tags(parsed["tags"], tag_mode="off", vocabulary=vocab),
            [],
        )

        # Non-JSON plain text fallback retains caption without failing
        plain = vlm.parse_vlm_response("A minimalist dark UI with green accents.")
        self.assertEqual(plain["visual_caption"], "A minimalist dark UI with green accents.")
        self.assertEqual(plain["tags"], [])
        self.assertEqual(vlm.parse_vlm_response("")["visual_caption"], "")

    def test_vlm_http_transport_r2_video_and_auto_worker_branches(self):
        # _extract_choice_text list content & error path
        self.assertEqual(
            vlm._extract_choice_text({"choices": [{"message": {"content": [{"type": "text", "text": "ok"}]}}]}),
            "ok",
        )
        with self.assertRaises(vlm.VlmError):
            vlm._extract_choice_text({"choices": []})

        # _post_chat_completions success, HTTPError redaction, and generic error
        class FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return b'{"choices":[{"message":{"content":"ok"}}]}'

        with patch.object(vlm.urllib.request, "urlopen", return_value=FakeResp()):
            res = vlm._post_chat_completions(
                "https://api.example.com/v1/chat/completions",
                api_key="sk-key-1234",
                payload={"model": "m"},
                timeout=5,
            )
        self.assertEqual(res["choices"][0]["message"]["content"], "ok")

        http_err = vlm.urllib.error.HTTPError(
            "https://api.example.com/v1/chat/completions",
            401,
            "Unauthorized",
            {},
            io.BytesIO(b"invalid key sk-key-1234"),
        )
        with patch.object(vlm.urllib.request, "urlopen", side_effect=http_err):
            with self.assertRaises(vlm.VlmError) as ctx:
                vlm._post_chat_completions(
                    "https://api.example.com/v1/chat/completions",
                    api_key="sk-key-1234",
                    payload={"model": "m"},
                    timeout=5,
                )
        self.assertNotIn("sk-key-1234", str(ctx.exception))

        # R2 image materialization + local video poster/ffmpeg fallback
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "src.png"
            _make_image(src, (64, 64), (10, 150, 90))

            def fake_dl(_ref: str, dest: Path):
                dest.write_bytes(src.read_bytes())

            with patch.object(storage, "download", side_effect=fake_dl):
                jpeg, cnt = vlm.collect_post_visual_jpeg(
                    {"poster_path": None},
                    [{"kind": "image", "path": "r2://keptra/posts/1/h/a.png"}],
                    media_dir=root,
                )
            self.assertIsNotNone(jpeg)
            self.assertEqual(cnt, 1)

            # Video with poster
            poster = root / "v1" / "poster.png"
            _make_image(poster, (64, 64), (200, 100, 30))
            jpeg_v, cnt_v = vlm.collect_post_visual_jpeg(
                {"poster_path": "v1/poster.png"},
                [{"kind": "video", "path": "v1/video.mp4"}],
                media_dir=root,
            )
            self.assertIsNotNone(jpeg_v)
            self.assertEqual(cnt_v, 1)

            # Local video without poster invokes ffmpeg frame extraction
            vid = root / "v2" / "video.mp4"
            vid.parent.mkdir(parents=True, exist_ok=True)
            vid.write_bytes(b"fake")

            def fake_run(cmd, **kwargs):
                out_path = Path(cmd[-1])
                _make_image(out_path, (64, 64), (100, 100, 200))

                class OkProc:
                    returncode = 0

                return OkProc()

            with patch.object(vlm.shutil, "which", return_value="/usr/bin/ffmpeg"):
                with patch.object(vlm.subprocess, "run", side_effect=fake_run):
                    jpeg_f, cnt_f = vlm.collect_post_visual_jpeg(
                        {"poster_path": None},
                        [{"kind": "video", "path": "v2/video.mp4"}],
                        media_dir=root,
                    )
            self.assertIsNotNone(jpeg_f)
            self.assertEqual(cnt_f, 1)

        # test_vlm_connection validation failure branches
        self.assertFalse(vlm.test_vlm_connection({"llm_base_url": ""})["ok"])
        self.assertFalse(vlm.test_vlm_connection({"llm_base_url": "http://127.0.0.1:11434", "llm_model": ""})["ok"])
        self.assertFalse(
            vlm.test_vlm_connection(
                {"llm_base_url": "https://api.openai.com/v1", "llm_model": "gpt-4o-mini", "llm_api_key": ""}
            )["ok"]
        )


class VlmEndToEndBddTests(unittest.TestCase):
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
            patch.dict(os.environ, {"KEPTRA_PASSWORD": "secret", "KEPTRA_API_TOKEN": "xb_vlm_tok"}),
            patch.object(core_auth, "_api_token", None),
        ]:
            p.start()
            self.addCleanup(p.stop)

        self.auth_hdr = {"Authorization": "Bearer xb_vlm_tok"}

    def test_v3_migration_fts5_search_public_redaction_and_upsert_preservation(self):
        # BDD Scenarios 1 & 2: v3 -> v4 migration, FTS5 + short LIKE search, public redaction,
        # ZIP tweet.txt exclusion, and upsert_post preservation.
        self.conn.executescript(
            """
            CREATE TABLE posts (
                id TEXT PRIMARY KEY, url TEXT, author_name TEXT, author_handle TEXT,
                author_avatar TEXT, author_verified INTEGER DEFAULT 0, text TEXT DEFAULT '',
                lang TEXT, created_at TEXT, favorite_count INTEGER DEFAULT 0,
                reply_count INTEGER DEFAULT 0, media_kind TEXT DEFAULT 'image',
                duration REAL, width INTEGER, height INTEGER, poster_path TEXT,
                note TEXT DEFAULT '', status TEXT DEFAULT 'ready', error TEXT,
                source TEXT, tagged_at TEXT, added_at TEXT
            );
            CREATE TABLE media (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL,
                mime TEXT, width INTEGER, height INTEGER, duration REAL,
                filesize INTEGER, position INTEGER DEFAULT 0, swatches TEXT
            );
            CREATE TABLE tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL, color TEXT DEFAULT '#6b7280',
                kind TEXT DEFAULT 'auto', created_at TEXT
            );
            CREATE TABLE post_tags (
                post_id TEXT NOT NULL, tag_id INTEGER NOT NULL,
                source TEXT DEFAULT 'auto', score REAL DEFAULT 0,
                PRIMARY KEY (post_id, tag_id)
            );
            CREATE TABLE jobs (
                id TEXT PRIMARY KEY, url TEXT, post_id TEXT, status TEXT DEFAULT 'queued',
                stage TEXT, progress REAL DEFAULT 0, message TEXT, error TEXT,
                auto_tag INTEGER, created_at TEXT, started_at TEXT, finished_at TEXT
            );
            PRAGMA user_version = 3;
            """
        )
        self.conn.execute(
            "INSERT INTO posts (id, url, text, media_kind, status, added_at) "
            "VALUES ('post_a', 'https://x.com/i/status/post_a', '', 'image', 'ready', '2026-01-01T00:00:00Z')"
        )
        _make_image(self.root / "post_a" / "1.png", (64, 64), (30, 80, 180))
        self.conn.execute(
            "INSERT INTO media (post_id, kind, path, mime, position) "
            "VALUES ('post_a', 'image', 'post_a/1.png', 'image/png', 0)"
        )
        self.conn.commit()

        db.init_db()
        self.assertEqual(int(self.conn.execute("PRAGMA user_version").fetchone()[0]), db.SCHEMA_VERSION)
        self.assertTrue(db._has_column(self.conn, "posts", "visual_caption"))
        self.assertTrue(db._has_column(self.conn, "posts", "vlm_analyzed_at"))

        caption = "深色玻璃态仪表盘 UI\ndark glassmorphism dashboard\nOCR: Revenue 99K"
        db.update_post_visual_analysis("post_a", caption, "2026-12-30T00:00:00+00:00")

        import app as app_mod

        app_mod.PUBLIC_CACHE.clear()
        asgi = app_mod.create_app(init_runtime=False, mount_static=False)

        # Search hits Chinese, English, OCR, and 2-char short query (LIKE fallback)
        for q_val in ("仪表盘", "glassmorphism", "Revenue", "玻璃"):
            status, _, body = asyncio.run(
                _asgi_request(asgi, "GET", "/public/posts", query_string=f"q={urllib.parse.quote(q_val)}")
            )
            self.assertEqual(status, 200)
            data = json.loads(body)
            self.assertEqual([p["id"] for p in data["items"]], ["post_a"])
            # Public endpoints redact visual_caption & vlm_analyzed_at
            self.assertNotIn("visual_caption", data["items"][0])
            self.assertNotIn("vlm_analyzed_at", data["items"][0])

        status, _, pub_body = asyncio.run(_asgi_request(asgi, "GET", "/public/posts/post_a"))
        self.assertEqual(status, 200)
        pub_post = json.loads(pub_body)
        self.assertNotIn("visual_caption", pub_post)
        self.assertNotIn("vlm_analyzed_at", pub_post)

        # Authenticated /api/posts returns visual_caption & vlm_analyzed_at
        status, _, adm_body = asyncio.run(
            _asgi_request(asgi, "GET", "/api/posts/post_a", headers=self.auth_hdr)
        )
        self.assertEqual(status, 200)
        adm_post = json.loads(adm_body)
        self.assertEqual(adm_post["visual_caption"], caption)
        self.assertEqual(adm_post["vlm_analyzed_at"], "2026-12-30T00:00:00+00:00")

        # Export ZIP tweet.txt excludes visual_caption
        from core.services import posts as posts_service

        resp = posts_service.download_post("post_a", media_dir=self.root)
        try:
            with zipfile.ZipFile(resp.path, "r") as zf:
                tweet_txt = zf.read("tweet.txt").decode("utf-8")
            self.assertNotIn("glassmorphism", tweet_txt)
            self.assertNotIn("Revenue 99K", tweet_txt)
        finally:
            if resp.background:
                asyncio.run(resp.background())

        # BDD Scenario 2: upsert_post without visual fields preserves existing analysis
        db.upsert_post({
            "id": "post_a",
            "url": "https://x.com/i/status/post_a",
            "text": "updated caption",
            "media_kind": "image",
            "status": "ready",
        })
        after = db.get_post("post_a")
        self.assertEqual(after["visual_caption"], caption)
        self.assertEqual(after["vlm_analyzed_at"], "2026-12-30T00:00:00+00:00")

    def test_single_analysis_tag_modes_error_paths_and_probe(self):
        # BDD Scenarios 5, 6 & 8 (settings secret preservation)
        db.init_db()
        import app as app_mod

        app_mod.PUBLIC_CACHE.clear()
        asgi = app_mod.create_app(init_runtime=False, mount_static=False)

        _make_image(self.root / "post_b" / "1.png", (120, 120), (15, 120, 200))
        db.upsert_post({
            "id": "post_b",
            "url": "https://x.com/i/status/post_b",
            "text": "",
            "media_kind": "image",
            "status": "ready",
        })
        db.replace_media("post_b", [{"kind": "image", "path": "post_b/1.png", "mime": "image/png"}])
        db.set_post_tags("post_b", [("收藏", 1.0)], source="manual")

        db.upsert_post({
            "id": "post_text",
            "url": "https://x.com/i/status/post_text",
            "text": "pure text post",
            "media_kind": "text",
            "status": "ready",
        })

        # Unconfigured VLM returns 400; unknown post returns 404
        status, _, _ = asyncio.run(
            _asgi_request(asgi, "POST", "/api/posts/post_b/analyze-visual", headers=self.auth_hdr)
        )
        self.assertEqual(status, 400)

        # Save settings with secret key & verify "***" roundtrip preserves key
        status, _, body = asyncio.run(
            _asgi_request(
                asgi,
                "POST",
                "/api/settings",
                headers=self.auth_hdr,
                json_body={
                    "llm_base_url": "https://api.example.com/v1",
                    "llm_api_key": "sk-secret-123",
                    "llm_model": "vision-mini",
                    "vlm_auto_analyze": True,
                    "vlm_tag_mode": "existing_only",
                },
            )
        )
        self.assertEqual(status, 200)
        s_data = json.loads(body)
        self.assertEqual(s_data["llm_api_key"], "***")
        self.assertTrue(s_data["vlm_configured"])

        status, _, _ = asyncio.run(
            _asgi_request(
                asgi,
                "POST",
                "/api/settings",
                headers=self.auth_hdr,
                json_body={"llm_api_key": "***", "vlm_only_sparse_text": True},
            )
        )
        self.assertEqual(status, 200)
        self.assertEqual(core_config.load_settings()["llm_api_key"], "sk-secret-123")

        # Missing post -> 404; text-only post -> 400
        status, _, _ = asyncio.run(
            _asgi_request(asgi, "POST", "/api/posts/missing_id/analyze-visual", headers=self.auth_hdr)
        )
        self.assertEqual(status, 404)
        status, _, _ = asyncio.run(
            _asgi_request(asgi, "POST", "/api/posts/post_text/analyze-visual", headers=self.auth_hdr)
        )
        self.assertEqual(status, 400)

        mock_resp = {
            "choices": [
                {
                    "message": {
                        "content": '```json\n{"caption_zh":"极简蓝色卡片设计","caption_en":"minimal blue card UI","ocr":"HELLO","tags":["设计","赛博朋克暗黑卡片","新短词","拼图"]}\n```'
                    }
                }
            ]
        }

        # 1. existing_only mode: keeps manual "收藏", adds existing "设计", rejects new/noise tags
        with patch.object(vlm, "_post_chat_completions", return_value=mock_resp):
            status, _, body = asyncio.run(
                _asgi_request(asgi, "POST", "/api/posts/post_b/analyze-visual", headers=self.auth_hdr)
            )
        self.assertEqual(status, 200)
        updated = json.loads(body)
        self.assertIn("极简蓝色卡片设计", updated["visual_caption"])
        self.assertIn("设计", updated["tags"])
        self.assertIn("收藏", updated["tags"])
        self.assertNotIn("新短词", updated["tags"])
        self.assertNotIn("赛博朋克暗黑卡片", updated["tags"])
        self.assertNotIn("拼图", updated["tags"])

        # 2. allow_new mode: allows short new tag "新短词" (<=10 chars), still blocks "拼图" & manual preserved
        core_config.save_settings({"vlm_tag_mode": "allow_new"})
        with patch.object(vlm, "_post_chat_completions", return_value=mock_resp):
            status, _, body = asyncio.run(
                _asgi_request(asgi, "POST", "/api/posts/post_b/analyze-visual", headers=self.auth_hdr)
            )
        self.assertEqual(status, 200)
        updated2 = json.loads(body)
        self.assertIn("新短词", updated2["tags"])
        self.assertIn("收藏", updated2["tags"])
        self.assertNotIn("拼图", updated2["tags"])

        # 3. off mode: removes vlm tags and cleans up orphaned kind='vlm' tag "新短词"
        core_config.save_settings({"vlm_tag_mode": "off"})
        with patch.object(vlm, "_post_chat_completions", return_value=mock_resp):
            status, _, body = asyncio.run(
                _asgi_request(asgi, "POST", "/api/posts/post_b/analyze-visual", headers=self.auth_hdr)
            )
        self.assertEqual(status, 200)
        updated3 = json.loads(body)
        self.assertEqual(updated3["tags"], ["收藏"])
        all_tag_names = [t["name"] for t in db.tag_counts()]
        self.assertNotIn("新短词", all_tag_names)

        # Upstream error returns 502 without leaking API key
        with patch.object(
            vlm,
            "_post_chat_completions",
            side_effect=vlm.VlmError(vlm.sanitize_error_message("HTTP 500 sk-secret-123", "sk-secret-123")),
        ):
            status, _, err_body = asyncio.run(
                _asgi_request(asgi, "POST", "/api/posts/post_b/analyze-visual", headers=self.auth_hdr)
            )
        self.assertEqual(status, 502)
        self.assertNotIn("sk-secret-123", err_body.decode("utf-8"))

        # Multimodal test-llm probe verifies image_url payload & redacts failures
        seen_payloads = []

        def fake_post(endpoint, *, api_key, payload, timeout):
            seen_payloads.append((endpoint, api_key, payload))
            return {"choices": [{"message": {"content": "blue"}}]}

        with patch.object(vlm, "_post_chat_completions", side_effect=fake_post):
            status, _, body = asyncio.run(
                _asgi_request(
                    asgi,
                    "POST",
                    "/api/settings/test-llm",
                    headers=self.auth_hdr,
                    json_body={"llm_api_key": "***"},
                )
            )
        self.assertEqual(status, 200)
        probe_res = json.loads(body)
        self.assertTrue(probe_res["ok"])
        self.assertEqual(seen_payloads[0][1], "sk-secret-123")
        content_blocks = seen_payloads[0][2]["messages"][0]["content"]
        self.assertTrue(any(b.get("type") == "image_url" for b in content_blocks))

        with patch.object(vlm, "_post_chat_completions", side_effect=vlm.VlmError("vision unsupported")):
            status, _, body = asyncio.run(
                _asgi_request(asgi, "POST", "/api/settings/test-llm", headers=self.auth_hdr, json_body={})
            )
        self.assertEqual(status, 200)
        self.assertFalse(json.loads(body)["ok"])

    def test_async_batch_non_reentrant_stop_and_auto_enqueue(self):
        # BDD Scenarios 7 & 8: async batch, re-entry guard, stop, skip already analyzed,
        # corrupt media tolerance, and non-blocking JobRunner auto-enqueue.
        db.init_db()
        core_config.save_settings({
            "llm_base_url": "http://127.0.0.1:11434",
            "llm_model": "qwen2.5vl:7b",
            "llm_api_key": "",
            "vlm_auto_analyze": True,
            "vlm_only_sparse_text": False,
        })

        for pid, analyzed in [("p1", True), ("p2", False), ("p3", False), ("p4_broken", False)]:
            db.upsert_post({
                "id": pid,
                "url": f"https://x.com/i/status/{pid}",
                "text": "",
                "media_kind": "image",
                "status": "ready",
                "vlm_analyzed_at": "2026-01-01T00:00:00Z" if analyzed else None,
            })
            img_path = self.root / pid / "1.png"
            if pid == "p4_broken":
                img_path.parent.mkdir(parents=True, exist_ok=True)
                img_path.write_bytes(b"corrupt")
            else:
                _make_image(img_path, (64, 64), (80, 140, 200))
            db.replace_media(pid, [{"kind": "image", "path": f"{pid}/1.png", "mime": "image/png"}])

        import app as app_mod

        asgi = app_mod.create_app(init_runtime=False, mount_static=False)
        mgr = vlm.VlmManager()
        gate = threading.Event()
        entered = threading.Event()

        def slow_vlm(jpeg_bytes, **kwargs):
            entered.set()
            gate.wait(timeout=2.0)
            return {"visual_caption": "mocked caption", "tags": []}

        with (
            patch.object(vlm, "manager", mgr),
            patch.object(vlm, "call_vlm_vision", side_effect=slow_vlm),
        ):
            # 1. Start returns immediately with started=True (only 3 unanalyzed posts)
            status, _, body = asyncio.run(
                _asgi_request(
                    asgi,
                    "POST",
                    "/api/posts/analyze-visual-batch",
                    headers=self.auth_hdr,
                    json_body={"limit": 10, "force": False},
                )
            )
            self.assertEqual(status, 200)
            started_res = json.loads(body)
            self.assertTrue(started_res["started"])
            self.assertEqual(started_res["total"], 3)

            self.assertTrue(entered.wait(timeout=2.0))

            # 2. Re-entry while running is blocked (started=False)
            status2, _, body2 = asyncio.run(
                _asgi_request(
                    asgi,
                    "POST",
                    "/api/posts/analyze-visual-batch",
                    headers=self.auth_hdr,
                    json_body={"limit": 10},
                )
            )
            self.assertEqual(status2, 200)
            self.assertFalse(json.loads(body2)["started"])

            gate.set()
            # Wait for background batch thread to complete
            for _ in range(40):
                st = mgr.status()
                if not st["running"]:
                    break
                time.sleep(0.05)

            status3, _, body3 = asyncio.run(
                _asgi_request(asgi, "GET", "/api/posts/analyze-visual-batch/status", headers=self.auth_hdr)
            )
            self.assertEqual(status3, 200)
            final_st = json.loads(body3)
            self.assertFalse(final_st["running"])
            self.assertEqual(final_st["updated"], 2)
            self.assertEqual(final_st["skipped"], 1)  # p4_broken skipped cleanly

            # Stop endpoint works cleanly
            status_stop, _, _ = asyncio.run(
                _asgi_request(asgi, "POST", "/api/posts/analyze-visual-batch/stop", headers=self.auth_hdr)
            )
            self.assertEqual(status_stop, 200)

        # Auto-enqueue respects vlm_only_sparse_text and never blocks JobRunner
        core_config.save_settings({"vlm_only_sparse_text": True})
        db.upsert_post({
            "id": "p_long",
            "url": "https://x.com/i/status/p_long",
            "text": "这是一条超过三十个字的非常详细的推文正文，不需要自动消耗视觉大模型额度去分析画面。",
            "media_kind": "image",
            "status": "ready",
        })
        self.assertFalse(mgr.enqueue_auto("p_long"))

        # JobRunner succeeds even if auto VLM enqueue raises
        fake_meta = {
            "id": "555666777",
            "url": "https://x.com/i/status/555666777",
            "text": "hi",
            "lang": "en",
            "created_at": "2026-01-01T00:00:00Z",
            "favorite_count": 0,
            "reply_count": 0,
            "author_name": "Demo",
            "author_handle": "demo",
            "author_avatar": None,
            "author_verified": False,
            "duration": None,
            "poster_url": None,
            "media": [{"kind": "image", "url": "https://pbs.twimg.com/media/x.png"}],
        }

        def fake_dl(_meta, dest_dir: Path):
            p = dest_dir / "image_1.png"
            _make_image(p, (40, 40), (10, 20, 30))
            return [{
                "kind": "image",
                "path": f"{dest_dir.name}/image_1.png",
                "mime": "image/png",
                "width": 40,
                "height": 40,
                "filesize": p.stat().st_size,
                "position": 0,
            }], []

        runner = jobs.JobRunner()
        db.create_job("j_vlm", fake_meta["url"], fake_meta["id"], auto_tag=False)
        with (
            patch.object(jobs, "MEDIA_DIR", self.root),
            patch.object(jobs.downloader, "fetch_tweet_meta", return_value=fake_meta),
            patch.object(jobs.downloader, "download_photos", side_effect=fake_dl),
            patch.object(jobs.downloader, "download_poster", return_value=None),
            patch.object(storage, "enabled", return_value=False),
            patch.object(vlm.manager, "enqueue_auto", side_effect=RuntimeError("queue error")) as enq_mock,
        ):
            runner._run("j_vlm", fake_meta["url"], auto_tag=False)

        enq_mock.assert_called_once()
        self.assertEqual(db.get_job("j_vlm")["status"], "done")
        self.assertEqual(db.get_post("555666777")["status"], "ready")


import urllib.parse  # noqa: E402

if __name__ == "__main__":
    unittest.main()
