"""BDD acceptance tests for Phase 1-3: platform/aspect filters and palette maintenance."""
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

from PIL import Image

from core import auth as core_auth, config as core_config, db, palette
from core.services import posts as posts_service
from tests.test_architecture import _asgi_request


def _make_solid_image(path: Path, rgb: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (32, 32), rgb)
    img.save(path)


class PlatformAspectAndPaletteMaintTests(unittest.TestCase):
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
            patch.dict(
                os.environ,
                {"KEPTRA_PASSWORD": "secret", "KEPTRA_API_TOKEN": "xb_f13_tok"},
            ),
            patch.object(core_auth, "_api_token", None),
        ]:
            p.start()
            self.addCleanup(p.stop)

        db.init_db()
        import app as app_mod

        self.app_mod = app_mod
        self.app_mod.PUBLIC_CACHE.clear()
        self.asgi = self.app_mod.create_app(init_runtime=False, mount_static=False)
        self.auth_hdr = {"Authorization": "Bearer xb_f13_tok"}

    def _insert_post(
        self,
        post_id: str,
        *,
        url: str | None = None,
        source: str | None = "syndication",
        status: str = "ready",
        media_kind: str = "image",
        width: int | None = None,
        height: int | None = None,
        media: list[dict] | None = None,
    ) -> None:
        db.upsert_post(
            {
                "id": post_id,
                "url": url or f"https://x.com/i/status/{post_id}",
                "author_handle": "tester",
                "author_name": "Tester",
                "text": f"post {post_id}",
                "media_kind": media_kind,
                "width": width,
                "height": height,
                "status": status,
                "source": source,
                "created_at": "2026-01-01T00:00:00Z",
                "added_at": "2026-01-01T00:00:00Z",
            }
        )
        if media is not None:
            db.replace_media(post_id, media)

    def test_bdd_scenario_1_platform_filter_isolation(self):
        self._insert_post("101", source="syndication")
        self._insert_post("102", source="ytdlp")
        self._insert_post("103", source=None)
        self._insert_post("104", source="")
        self._insert_post(
            "threads_abc",
            url="https://www.threads.net/@u/post/abc",
            source="threads",
        )
        self._insert_post(
            "xhs_def",
            url="https://www.xiaohongshu.com/explore/def",
            source="xiaohongshu",
        )
        self._insert_post(
            "local_1",
            url="local://upload/1",
            source="local",
        )
        self._insert_post(
            "unknown_1",
            url="https://example.com/item/1",
            source="",
        )

        # Public & authenticated endpoints must match identically
        for path, hdrs in [
            ("/public/posts", {}),
            ("/api/posts", self.auth_hdr),
        ]:
            st, _, body = asyncio.run(
                _asgi_request(self.asgi, "GET", path, query_string="platform=x", headers=hdrs)
            )
            self.assertEqual(st, 200)
            data = json.loads(body)
            ids = {p["id"] for p in data["items"]}
            self.assertEqual(ids, {"101", "102", "103", "104"})
            self.assertEqual(data["total"], 4)

            st, _, body = asyncio.run(
                _asgi_request(
                    self.asgi, "GET", path, query_string="platform=threads", headers=hdrs
                )
            )
            self.assertEqual(st, 200)
            self.assertEqual([p["id"] for p in json.loads(body)["items"]], ["threads_abc"])

            st, _, body = asyncio.run(
                _asgi_request(
                    self.asgi, "GET", path, query_string="platform=xiaohongshu", headers=hdrs
                )
            )
            self.assertEqual(st, 200)
            self.assertEqual([p["id"] for p in json.loads(body)["items"]], ["xhs_def"])

            st, _, _ = asyncio.run(
                _asgi_request(
                    self.asgi, "GET", path, query_string="platform=invalid", headers=hdrs
                )
            )
            self.assertEqual(st, 422)

    def test_bdd_scenario_2_aspect_filter_and_edge_cases(self):
        self._insert_post(
            "P_LAND",
            media=[{"kind": "image", "path": "a/1.png", "width": 1920, "height": 1080}],
        )
        self._insert_post(
            "P_SQ",
            media=[{"kind": "image", "path": "a/2.png", "width": 1000, "height": 1000}],
        )
        self._insert_post(
            "P_PORT_34",
            media=[{"kind": "image", "path": "a/3.png", "width": 900, "height": 1200}],
        )
        self._insert_post(
            "P_PORT_916",
            media=[{"kind": "image", "path": "a/4.png", "width": 1080, "height": 1920}],
        )
        self._insert_post(
            "P_PORT_916_CROP",
            media=[{"kind": "image", "path": "a/5.png", "width": 1072, "height": 1920}],
        )
        self._insert_post(
            "P_PORT_PHONE",
            media=[{"kind": "image", "path": "a/6.png", "width": 1170, "height": 2532}],
        )
        self._insert_post(
            "P_TALL",
            media=[{"kind": "image", "path": "a/7.png", "width": 800, "height": 2200}],
        )
        self._insert_post(
            "P_MIX",
            media=[
                {"kind": "image", "path": "a/8a.png", "width": 1920, "height": 1080},
                {"kind": "image", "path": "a/8b.png", "width": 800, "height": 2200},
            ],
        )
        self._insert_post(
            "P_OLD_VID",
            media_kind="video",
            width=1920,
            height=1080,
            media=[{"kind": "video", "path": "a/9.mp4", "width": None, "height": None}],
        )
        self._insert_post(
            "P_ZERO",
            width=0,
            height=0,
            media=[{"kind": "image", "path": "a/10.png", "width": 0, "height": 0}],
        )
        self._insert_post("P_TEXT", media_kind="text", width=1920, height=1080, media=[])

        expected = {
            "landscape": {"P_LAND", "P_MIX", "P_OLD_VID"},
            "square": {"P_SQ"},
            "portrait": {"P_PORT_34", "P_PORT_916", "P_PORT_916_CROP", "P_PORT_PHONE"},
            "tall": {"P_TALL", "P_MIX"},
        }
        for aspect_key, want_ids in expected.items():
            st, _, body = asyncio.run(
                _asgi_request(
                    self.asgi,
                    "GET",
                    "/public/posts",
                    query_string=f"aspect={aspect_key}",
                )
            )
            self.assertEqual(st, 200)
            got_ids = {p["id"] for p in json.loads(body)["items"]}
            self.assertEqual(got_ids, want_ids, f"aspect={aspect_key}")

        st, _, _ = asyncio.run(
            _asgi_request(self.asgi, "GET", "/public/posts", query_string="aspect=wide")
        )
        self.assertEqual(st, 422)

    def test_bdd_scenario_3_multi_filter_and_public_cache_isolation(self):
        self._insert_post(
            "201",
            source="syndication",
            media=[
                {
                    "kind": "image",
                    "path": "x/1.png",
                    "width": 1920,
                    "height": 1080,
                    "swatches": ["#2563EB", "#1E3A8A"],
                }
            ],
        )
        self._insert_post(
            "202",
            source="syndication",
            media=[
                {
                    "kind": "image",
                    "path": "x/2.png",
                    "width": 1920,
                    "height": 1080,
                    "swatches": ["#2563EB"],
                }
            ],
        )
        self._insert_post(
            "threads_1",
            source="threads",
            media=[
                {
                    "kind": "image",
                    "path": "t/1.png",
                    "width": 800,
                    "height": 2200,
                    "swatches": ["#2563EB"],
                }
            ],
        )

        # Warm cache with unfiltered, platform=x, platform=threads
        for qs in ["", "platform=x", "platform=threads"]:
            st, _, _ = asyncio.run(
                _asgi_request(self.asgi, "GET", "/public/posts", query_string=qs)
            )
            self.assertEqual(st, 200)

        # Unfiltered key format stays backwards compatible
        self.assertIsNotNone(
            self.app_mod.PUBLIC_CACHE.get("list:None:None:None:None:new:60:0")
        )

        # Combined query with pagination
        st, _, body = asyncio.run(
            _asgi_request(
                self.asgi,
                "GET",
                "/public/posts",
                query_string="platform=x&aspect=landscape&color=%232563EB&limit=1&offset=0",
            )
        )
        self.assertEqual(st, 200)
        combo = json.loads(body)
        self.assertEqual(combo["total"], 2)
        self.assertEqual(len(combo["items"]), 1)
        self.assertIn(combo["items"][0]["id"], {"201", "202"})

        # Separate aspect query must not collide with cached entries
        st, _, body = asyncio.run(
            _asgi_request(
                self.asgi, "GET", "/public/posts", query_string="aspect=tall"
            )
        )
        self.assertEqual(st, 200)
        tall = json.loads(body)
        self.assertEqual([p["id"] for p in tall["items"]], ["threads_1"])

    def test_bdd_scenario_4_palette_stats_conservation_and_single_flight_background(self):
        img_path = self.root / "m3" / "pic.png"
        _make_solid_image(img_path, (30, 120, 220))

        self._insert_post(
            "m1",
            media=[
                {
                    "kind": "image",
                    "path": "m1/pic.png",
                    "width": 800,
                    "height": 600,
                    "swatches": ["#112233", "#445566"],
                }
            ],
        )
        self._insert_post(
            "m2",
            media=[
                {
                    "kind": "image",
                    "path": "m2/pic.png",
                    "width": 800,
                    "height": 600,
                    "swatches": [],
                }
            ],
        )
        self._insert_post(
            "m3",
            media=[
                {
                    "kind": "image",
                    "path": "m3/pic.png",
                    "width": 800,
                    "height": 600,
                    "swatches": None,
                }
            ],
        )
        self._insert_post(
            "m4",
            status="downloading",
            media=[
                {
                    "kind": "image",
                    "path": "m4/pic.png",
                    "width": 800,
                    "height": 600,
                    "swatches": None,
                }
            ],
        )

        # 1. Initial stats: strict conservation & excludes non-ready m4
        st, _, body = asyncio.run(
            _asgi_request(
                self.asgi, "GET", "/api/posts/palette-stats", headers=self.auth_hdr
            )
        )
        self.assertEqual(st, 200)
        stats = json.loads(body)
        self.assertEqual(stats["total_media"], 3)
        self.assertEqual(stats["with_swatches"], 1)
        self.assertEqual(stats["empty_swatches"], 1)
        self.assertEqual(stats["missing_swatches"], 1)
        self.assertEqual(
            stats["with_swatches"] + stats["empty_swatches"] + stats["missing_swatches"],
            stats["total_media"],
        )
        self.assertFalse(stats["running"])

        # 2. Single-flight background recompute: block first run briefly so second call collides
        entered = threading.Event()
        release = threading.Event()
        real_extract = palette.extract_swatches_for_ref

        def slow_extract(*args, **kwargs):
            entered.set()
            release.wait(timeout=2.0)
            return real_extract(*args, **kwargs)

        with patch.object(palette, "extract_swatches_for_ref", side_effect=slow_extract):
            st1, _, body1 = asyncio.run(
                _asgi_request(
                    self.asgi,
                    "POST",
                    "/api/posts/recompute-palettes",
                    query_string="background=true",
                    headers=self.auth_hdr,
                )
            )
            self.assertEqual(st1, 200)
            first = json.loads(body1)
            self.assertTrue(first["started"])
            self.assertTrue(first["running"])

            self.assertTrue(entered.wait(timeout=2.0))

            # Concurrent call while running must be rejected cleanly with started=False
            st2, _, body2 = asyncio.run(
                _asgi_request(
                    self.asgi,
                    "POST",
                    "/api/posts/recompute-palettes",
                    query_string="background=true",
                    headers=self.auth_hdr,
                )
            )
            self.assertEqual(st2, 200)
            second = json.loads(body2)
            self.assertFalse(second["started"])
            self.assertTrue(second["running"])

            release.set()

            # Wait for background worker to finish
            deadline = time.monotonic() + 3.0
            final_stats = None
            while time.monotonic() < deadline:
                st3, _, body3 = asyncio.run(
                    _asgi_request(
                        self.asgi,
                        "GET",
                        "/api/posts/palette-stats",
                        headers=self.auth_hdr,
                    )
                )
                self.assertEqual(st3, 200)
                final_stats = json.loads(body3)
                if not final_stats["running"]:
                    break
                time.sleep(0.02)

        self.assertIsNotNone(final_stats)
        self.assertFalse(final_stats["running"])
        self.assertEqual(final_stats["missing_swatches"], 0)
        self.assertEqual(final_stats["with_swatches"], 2)
        self.assertEqual(final_stats["empty_swatches"], 1)
        self.assertEqual(final_stats["total_media"], 3)
        self.assertEqual(final_stats["updated"], 1)

        # Direct helper coverage for unknown platform/aspect returns None safely
        self.assertIsNone(db._platform_filter_sql("unknown"))
        self.assertIsNone(db._aspect_ratio_sql("m", "unknown"))
        # Clean up manager thread reference
        if posts_service.palette_manager._thread is not None:
            posts_service.palette_manager._thread.join(timeout=1.0)


if __name__ == "__main__":
    unittest.main()
