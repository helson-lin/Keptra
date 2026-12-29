"""Tests for server-side media palette extraction, DB migration, backfill and endpoints."""
from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from core import auth as core_auth, config as core_config, db, jobs, palette, storage
from core.services import posts as posts_service
from tests.test_architecture import _asgi_request


def _make_striped_image(path: Path, colors: list[tuple[int, int, int]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    w = max(20, len(colors) * 20)
    h = 40
    img = Image.new("RGB", (w, h))
    px = img.load()
    band = w // len(colors)
    for x in range(w):
        color = colors[min(len(colors) - 1, x // band)]
        for y in range(h):
            px[x, y] = color
    img.save(path)


class PaletteAlgorithmTests(unittest.TestCase):
    def test_parse_and_serialize_swatches(self):
        self.assertIsNone(palette.parse_swatches(None))
        self.assertIsNone(palette.parse_swatches(""))
        self.assertIsNone(palette.parse_swatches("not-json"))
        self.assertIsNone(palette.parse_swatches({"a": 1}))
        self.assertEqual(palette.parse_swatches("[]"), [])
        self.assertEqual(
            palette.parse_swatches('["#aabbcc", "#AABBCC", "bad", "#112233"]'),
            ["#AABBCC", "#112233"],
        )
        self.assertIsNone(palette.serialize_swatches(None))
        self.assertEqual(
            palette.serialize_swatches(["#ff00aa", "#ff00aa", "nope"]),
            '["#FF00AA"]',
        )

    def test_extract_swatches_from_rgba_distinct_and_sorted_dark_to_light(self):
        # 5 distinct bands + transparent pixels that must be ignored
        colors = [
            (240, 235, 220, 255),  # warm white
            (20, 24, 34, 255),     # deep navy
            (220, 40, 50, 255),    # vivid red
            (30, 140, 210, 255),   # sky blue
            (40, 175, 85, 255),    # green
            (255, 0, 255, 0),      # fully transparent (ignored)
        ]
        buf = bytearray()
        for rgba in colors:
            buf.extend(bytes(rgba) * 40)

        swatches = palette.extract_swatches_from_rgba(buf)
        self.assertEqual(len(swatches), 5)
        # Verify strictly sorted dark -> light by luminance
        lums = [
            0.299 * int(h[1:3], 16) + 0.587 * int(h[3:5], 16) + 0.114 * int(h[5:7], 16)
            for h in swatches
        ]
        self.assertEqual(lums, sorted(lums))
        # Darkest should be near navy, lightest near warm white
        self.assertLess(lums[0], 40)
        self.assertGreater(lums[-1], 220)

    def test_monochrome_and_empty_rgba_do_not_fabricate_fake_colors(self):
        self.assertEqual(palette.extract_swatches_from_rgba(b""), [])
        self.assertEqual(palette.extract_swatches_from_rgba(b"\x01\x02"), [])
        self.assertEqual(palette.extract_swatches_from_rgba(b"\x00\x00\x00\x00" * 16), [])
        # Pure black covers saturation mx == 0 branch
        pure_black = bytes((0, 0, 0, 255)) * 16
        self.assertEqual(palette.extract_swatches_from_rgba(pure_black), ["#000000"])
        solid_red = bytes((210, 30, 40, 255)) * 100
        swatches = palette.extract_swatches_from_rgba(solid_red)
        self.assertEqual(len(swatches), 1)
        self.assertEqual(swatches[0], "#D21E28")

    def test_extract_from_local_images_and_video_poster_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            red_img = root / "p1" / "image_1.png"
            blue_img = root / "p1" / "image_2.png"
            poster_img = root / "p1" / "poster.jpg"
            corrupt_img = root / "p1" / "broken.png"

            _make_striped_image(red_img, [(180, 20, 20), (240, 180, 120)])
            _make_striped_image(blue_img, [(15, 45, 160), (140, 210, 245)])
            _make_striped_image(poster_img, [(25, 110, 45), (200, 230, 140)])
            corrupt_img.write_bytes(b"not an image")

            red_swatches = palette.extract_swatches_for_ref(
                "p1/image_1.png", "image", media_dir=root
            )
            blue_swatches = palette.extract_swatches_for_ref(
                "p1/image_2.png", "image", media_dir=root
            )
            self.assertIsNotNone(red_swatches)
            self.assertIsNotNone(blue_swatches)
            self.assertNotEqual(red_swatches, blue_swatches)
            # Red image must actually be red-dominant (R >> B), blue image blue-dominant (B >> R)
            self.assertGreater(int(red_swatches[0][1:3], 16), int(red_swatches[0][5:7], 16) + 80)
            self.assertGreater(int(blue_swatches[0][5:7], 16), int(blue_swatches[0][1:3], 16) + 80)

            # Corrupt or missing local file -> empty list (not None)
            self.assertEqual(
                palette.extract_swatches_for_ref("p1/broken.png", "image", media_dir=root),
                [],
            )
            self.assertEqual(
                palette.extract_swatches_for_ref("p1/missing.png", "image", media_dir=root),
                [],
            )
            # Path traversal rejected
            self.assertEqual(
                palette.extract_swatches_for_ref("../outside.png", "image", media_dir=root),
                [],
            )

            # Video falls back to poster when ffmpeg is unavailable
            video_file = root / "p1" / "video.mp4"
            video_file.write_bytes(b"fake mp4")
            with patch.object(palette.shutil, "which", return_value=None):
                vid_swatches = palette.extract_swatches_for_ref(
                    "p1/video.mp4",
                    "video",
                    poster_ref="p1/poster.jpg",
                    media_dir=root,
                )
            self.assertTrue(vid_swatches and len(vid_swatches) >= 2)

            # Video uses ffmpeg frame extraction when available
            fake_rgba = bytes((12, 180, 90, 255)) * (palette.SAMPLE_SIZE * palette.SAMPLE_SIZE)

            class FakeProc:
                returncode = 0
                stdout = fake_rgba

            with patch.object(palette.shutil, "which", return_value="/usr/bin/ffmpeg"):
                with patch.object(palette.subprocess, "run", return_value=FakeProc()):
                    ffmpeg_swatches = palette.extract_swatches_from_path(video_file, "video")
            self.assertEqual(ffmpeg_swatches, ["#0CB45A"])

            # ffmpeg subprocess error & empty stdout fall back cleanly
            with patch.object(palette.shutil, "which", return_value="/usr/bin/ffmpeg"):
                with patch.object(palette.subprocess, "run", side_effect=OSError("boom")):
                    self.assertEqual(
                        palette.extract_swatches_from_path(video_file, "video"),
                        [],
                    )
                class EmptyProc:
                    returncode = 1
                    stdout = b""
                with patch.object(palette.subprocess, "run", return_value=EmptyProc()):
                    self.assertEqual(
                        palette.extract_swatches_from_path(video_file, "video"),
                        [],
                    )

            # Empty ref returns []
            self.assertEqual(palette.extract_swatches_for_ref(None, "image", media_dir=root), [])

            # R2 video with local poster_ref falls back to local poster
            local_poster_res = palette.extract_swatches_for_ref(
                "r2://keptra/posts/1/abc/video.mp4",
                "video",
                poster_ref="p1/poster.jpg",
                media_dir=root,
            )
            self.assertTrue(local_poster_res and len(local_poster_res) >= 2)
            self.assertEqual(
                palette.extract_swatches_for_ref(
                    "r2://keptra/posts/1/abc/video.mp4",
                    "video",
                    poster_ref="p1/missing_poster.jpg",
                    media_dir=root,
                ),
                [],
            )

    def test_extract_for_r2_image_video_poster_and_transient_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src_img = root / "src.png"
            _make_striped_image(src_img, [(10, 90, 200), (235, 220, 60)])

            def fake_download(_ref: str, dest: Path) -> None:
                dest.write_bytes(src_img.read_bytes())

            # R2 image downloads to temp file and extracts real colors
            with patch.object(storage, "download", side_effect=fake_download) as dl_mock:
                res = palette.extract_swatches_for_ref(
                    "r2://keptra/posts/1/abc/image_1.png", "image", media_dir=root
                )
            self.assertTrue(res and len(res) >= 2)
            dl_mock.assert_called_once()

            # R2 video prefers lightweight poster_ref instead of downloading the video
            with patch.object(storage, "download", side_effect=fake_download) as dl_mock:
                res_vid = palette.extract_swatches_for_ref(
                    "r2://keptra/posts/1/abc/video.mp4",
                    "video",
                    poster_ref="r2://keptra/posts/1/abc/poster.jpg",
                    media_dir=root,
                )
            self.assertTrue(res_vid and len(res_vid) >= 2)
            self.assertEqual(
                dl_mock.call_args.args[0],
                "r2://keptra/posts/1/abc/poster.jpg",
            )

            # R2 video without poster returns [] without downloading large video
            with patch.object(storage, "download", side_effect=fake_download) as dl_mock:
                self.assertEqual(
                    palette.extract_swatches_for_ref(
                        "r2://keptra/posts/1/abc/video.mp4", "video", media_dir=root
                    ),
                    [],
                )
            dl_mock.assert_not_called()

            # Transient R2 failure returns None so caller retries later
            with patch.object(storage, "download", side_effect=RuntimeError("network down")):
                self.assertIsNone(
                    palette.extract_swatches_for_ref(
                        "r2://keptra/posts/1/abc/image_1.png", "image", media_dir=root
                    )
                )


class PaletteDbAndApiTests(unittest.TestCase):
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
            patch.dict(os.environ, {"KEPTRA_PASSWORD": "secret", "KEPTRA_API_TOKEN": "xb_pal_tok"}),
            patch.object(core_auth, "_api_token", None),
        ]:
            p.start()
            self.addCleanup(p.stop)

    def test_migration_adds_swatches_column_and_api_backfills_per_media(self):
        # Seed legacy v2 schema without media.swatches
        conn = db.get_conn()
        conn.executescript(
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
                filesize INTEGER, position INTEGER DEFAULT 0
            );
            CREATE TABLE jobs (
                id TEXT PRIMARY KEY, url TEXT, post_id TEXT, status TEXT DEFAULT 'queued',
                stage TEXT, progress REAL DEFAULT 0, message TEXT, error TEXT,
                auto_tag INTEGER, created_at TEXT, started_at TEXT, finished_at TEXT
            );
            PRAGMA user_version = 2;
            """
        )
        conn.execute(
            "INSERT INTO posts (id, url, media_kind, status, added_at) "
            "VALUES ('p1', 'https://x.com/i/status/p1', 'image', 'ready', '2026-01-01T00:00:00Z')"
        )
        conn.execute(
            "INSERT INTO media (post_id, kind, path, mime, position) "
            "VALUES ('p1', 'image', 'p1/img1.png', 'image/png', 0)"
        )
        conn.execute(
            "INSERT INTO media (post_id, kind, path, mime, position) "
            "VALUES ('p1', 'image', 'p1/img2.png', 'image/png', 1)"
        )
        conn.commit()

        _make_striped_image(self.root / "p1" / "img1.png", [(200, 30, 30), (245, 220, 200)])
        _make_striped_image(self.root / "p1" / "img2.png", [(20, 60, 210), (190, 235, 250)])

        db.init_db()
        self.assertTrue(db._has_column(conn, "media", "swatches"))

        import app as app_mod

        app_mod.PUBLIC_CACHE.clear()
        asgi = app_mod.create_app(init_runtime=False, mount_static=False)

        # Before backfill, swatches on media items are None
        status, _, body = asyncio.run(_asgi_request(asgi, "GET", "/public/posts/p1"))
        self.assertEqual(status, 200)
        post_data = json.loads(body)
        m1_id = post_data["media"][0]["id"]
        m2_id = post_data["media"][1]["id"]
        self.assertIsNone(post_data["media"][0]["swatches"])

        # On-demand endpoint computes & persists swatches for media 1
        status, _, body = asyncio.run(
            _asgi_request(asgi, "GET", f"/public/media/{m1_id}/swatches")
        )
        self.assertEqual(status, 200)
        sw1 = json.loads(body)["swatches"]
        self.assertTrue(len(sw1) >= 2)

        # Missing media id returns 404
        status, _, _ = asyncio.run(_asgi_request(asgi, "GET", "/public/media/999999/swatches"))
        self.assertEqual(status, 404)

        # Backfill endpoint fills remaining media (media 2)
        auth_hdr = {"Authorization": "Bearer xb_pal_tok"}
        status, _, body = asyncio.run(
            _asgi_request(asgi, "POST", "/api/posts/recompute-palettes", headers=auth_hdr)
        )
        self.assertEqual(status, 200)
        summary = json.loads(body)
        self.assertEqual(summary["processed"], 1)
        self.assertEqual(summary["updated"], 1)

        # Now /public/posts/p1 returns distinct real swatches for each image in the post
        status, _, body = asyncio.run(_asgi_request(asgi, "GET", "/public/posts/p1"))
        self.assertEqual(status, 200)
        refreshed = json.loads(body)
        sw_a = refreshed["media"][0]["swatches"]
        sw_b = refreshed["media"][1]["swatches"]
        self.assertEqual(sw_a, sw1)
        self.assertTrue(sw_b and len(sw_b) >= 2)
        self.assertNotEqual(sw_a, sw_b)

        # Force recompute re-processes both media rows
        status, _, body = asyncio.run(
            _asgi_request(
                asgi,
                "POST",
                "/api/posts/recompute-palettes",
                query_string="force=true",
                headers=auth_hdr,
            )
        )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["updated"], 2)

        # Calling on-demand again serves persisted swatches for media 2 without recomputing
        with patch.object(palette, "extract_swatches_for_ref") as extract_mock:
            status, _, body = asyncio.run(
                _asgi_request(asgi, "GET", f"/public/media/{m2_id}/swatches")
            )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["swatches"], sw_b)
        extract_mock.assert_not_called()

        # Non-ready post hides media on public endpoint
        db.upsert_post({
            "id": "p_pending",
            "url": "https://x.com/i/status/p_pending",
            "media_kind": "image",
            "status": "downloading",
        })
        db.replace_media("p_pending", [{"kind": "image", "path": "p1/img1.png", "mime": "image/png"}])
        pending_mid = int(db.get_media("p_pending")[0]["id"])
        status, _, _ = asyncio.run(
            _asgi_request(asgi, "GET", f"/public/media/{pending_mid}/swatches")
        )
        self.assertEqual(status, 404)

        # Transient error during on-demand or backfill leaves swatches NULL
        db.execute("UPDATE media SET swatches=NULL WHERE id=?", (m2_id,))
        with patch.object(palette, "extract_swatches_for_ref", return_value=None):
            self.assertEqual(posts_service.ensure_media_swatches(m2_id), [])
            summary_fail = posts_service.backfill_swatches(max_items=1)
            self.assertEqual(summary_fail["failed"], 1)
            self.assertEqual(summary_fail["updated"], 0)

        # stop_event halts backfill cleanly
        stop = threading.Event()
        stop.set()
        self.assertEqual(
            posts_service.backfill_swatches(stop_event=stop),
            {"processed": 0, "updated": 0, "failed": 0},
        )

        # Lifespan runs background palette backfill and stops cleanly
        async def _run_lifespan():
            with (
                patch.object(app_mod.tunnel.manager, "auto_start_if_enabled"),
                patch.object(app_mod.tunnel.manager, "stop"),
            ):
                async with app_mod._lifespan(asgi):
                    await asyncio.sleep(0.05)

        asyncio.run(_run_lifespan())
        self.assertIsNotNone(db.get_media_by_id(m2_id)["swatches"])

    def test_job_runner_extracts_swatches_before_persist(self):
        db.init_db()

        def fake_download_photos(_meta, dest_dir: Path):
            img1 = dest_dir / "image_1.png"
            img2 = dest_dir / "image_2.png"
            _make_striped_image(img1, [(220, 40, 40), (250, 210, 170)])
            _make_striped_image(img2, [(20, 160, 120), (190, 240, 220)])
            return [
                {
                    "kind": "image",
                    "path": f"{dest_dir.name}/image_1.png",
                    "mime": "image/png",
                    "width": 40,
                    "height": 40,
                    "filesize": img1.stat().st_size,
                    "position": 0,
                },
                {
                    "kind": "image",
                    "path": f"{dest_dir.name}/image_2.png",
                    "mime": "image/png",
                    "width": 40,
                    "height": 40,
                    "filesize": img2.stat().st_size,
                    "position": 1,
                },
            ], []

        fake_meta = {
            "id": "987654321",
            "url": "https://x.com/i/status/987654321",
            "text": "two photos",
            "lang": "en",
            "created_at": "2026-01-01T00:00:00Z",
            "favorite_count": 1,
            "reply_count": 0,
            "author_name": "Artist",
            "author_handle": "artist",
            "author_avatar": None,
            "author_verified": False,
            "duration": None,
            "poster_url": None,
            "media": [
                {"kind": "image", "url": "https://pbs.twimg.com/media/a.png"},
                {"kind": "image", "url": "https://pbs.twimg.com/media/b.png"},
            ],
        }

        runner = jobs.JobRunner()
        db.create_job("j_pal", fake_meta["url"], fake_meta["id"], auto_tag=False)
        with (
            patch.object(jobs, "MEDIA_DIR", self.root),
            patch.object(jobs.downloader, "fetch_tweet_meta", return_value=fake_meta),
            patch.object(jobs.downloader, "download_photos", side_effect=fake_download_photos),
            patch.object(jobs.downloader, "download_poster", return_value=None),
            patch.object(storage, "enabled", return_value=False),
        ):
            runner._run("j_pal", fake_meta["url"], auto_tag=False)

        payload = posts_service.post_payload(db.get_post("987654321"))
        self.assertEqual(len(payload["media"]), 2)
        self.assertTrue(payload["media"][0]["swatches"])
        self.assertTrue(payload["media"][1]["swatches"])
        self.assertNotEqual(payload["media"][0]["swatches"], payload["media"][1]["swatches"])

    def test_color_search_bdd_scenarios(self):
        """BDD Scenarios 1-5: similarity ranking, multi-image match, neutral guard,
        combined pagination/sort override, invalid params, cache isolation & auth."""
        db.init_db()
        import app as app_mod

        app_mod.PUBLIC_CACHE.clear()
        asgi = app_mod.create_app(init_runtime=False, mount_static=False)
        auth_hdr = {"Authorization": "Bearer xb_pal_tok"}

        def seed(post_id, created_at, media_list, tags=None, media_kind="image"):
            db.upsert_post({
                "id": post_id,
                "url": f"https://x.com/i/status/{post_id}",
                "media_kind": media_kind,
                "status": "ready",
                "created_at": created_at,
                "added_at": created_at,
            })
            if media_list:
                db.replace_media(post_id, media_list)
            if tags:
                db.set_post_tags(post_id, [(tg, 1.0) for tg in tags], source="manual")

        # Scenario 1: crimson vs dark-red vs blue
        seed("post_a", "2026-01-01T00:00:00Z", [
            {"kind": "image", "path": "a/1.png", "swatches": ["#DC2626", "#F5D0C5"]},
        ])
        seed("post_b", "2026-01-05T00:00:00Z", [
            {"kind": "image", "path": "b/1.png", "swatches": ["#B91C1C", "#222222"]},
        ])
        seed("post_c", "2026-01-06T00:00:00Z", [
            {"kind": "image", "path": "c/1.png", "swatches": ["#1D4ED8", "#DBEAFE"]},
        ], tags=["摄影"])
        # Scenario 2: multi-image where only 2nd image is emerald green
        seed("post_d", "2026-01-07T00:00:00Z", [
            {"kind": "image", "path": "d/1.png", "swatches": ["#202020", "#EAEAEA"]},
            {"kind": "image", "path": "d/2.png", "swatches": ["#16A34A", "#DCFCE7"]},
        ])
        # Scenario 3: neutral guard + text-only + uncomputed swatches
        seed("post_text", "2026-01-08T00:00:00Z", [], media_kind="text")
        seed("post_uncomputed", "2026-01-09T00:00:00Z", [
            {"kind": "image", "path": "u/1.png", "swatches": None},
        ])
        seed("post_pastel_pink", "2026-01-10T00:00:00Z", [
            {"kind": "image", "path": "pp/1.png", "swatches": ["#FCE7F3", "#F472B6"]},
        ])
        seed("post_ivory", "2026-01-11T00:00:00Z", [
            {"kind": "image", "path": "iv/1.png", "swatches": ["#F4F4F5", "#A1A1AA"]},
        ])
        seed("post_deep_blue", "2026-01-12T00:00:00Z", [
            {"kind": "image", "path": "db/1.png", "swatches": ["#102040", "#1E3A8A"]},
        ])
        seed("post_charcoal", "2026-01-13T00:00:00Z", [
            {"kind": "image", "path": "ch/1.png", "swatches": ["#18181B", "#3F3F46"]},
        ])
        # Scenario 4: blue UI posts (ui_exact is older & closer; ui_newer is newer & farther)
        seed("post_ui_exact", "2026-01-02T00:00:00Z", [
            {"kind": "image", "path": "u1/1.png", "swatches": ["#2563EB"]},
        ], tags=["UI"])
        seed("post_ui_newer", "2026-01-15T00:00:00Z", [
            {"kind": "image", "path": "u2/1.png", "swatches": ["#3B82F6"]},
        ], tags=["UI"])

        # Prime PUBLIC_CACHE with unfiltered list first (Scenario 5 cache isolation)
        status, _, body = asyncio.run(_asgi_request(asgi, "GET", "/public/posts"))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["total"], 12)

        # Scenario 1: /public/posts and /api/posts both filter and rank closest first
        for endpoint, qs, hdrs in [
            ("/public/posts", "color=%23DC2626", None),
            ("/api/posts", "color=DC2626", auth_hdr),
        ]:
            status, _, body = asyncio.run(
                _asgi_request(asgi, "GET", endpoint, query_string=qs, headers=hdrs)
            )
            self.assertEqual(status, 200)
            data = json.loads(body)
            self.assertEqual(data["color_applied"], "#DC2626")
            self.assertEqual(data["total"], 2)
            self.assertEqual([p["id"] for p in data["items"]], ["post_a", "post_b"])

        # Scenario 2: multi-image match via 2nd image preserves independent swatches
        status, _, body = asyncio.run(
            _asgi_request(asgi, "GET", "/public/posts", query_string="color=%2316A34A")
        )
        self.assertEqual(status, 200)
        data = json.loads(body)
        self.assertEqual([p["id"] for p in data["items"]], ["post_d"])
        self.assertEqual(data["items"][0]["media"][0]["swatches"], ["#202020", "#EAEAEA"])
        self.assertEqual(data["items"][0]["media"][1]["swatches"], ["#16A34A", "#DCFCE7"])

        # Scenario 3: neutral guard blocks pastel pink & deep blue; excludes text & uncomputed
        status, _, body = asyncio.run(
            _asgi_request(
                asgi,
                "GET",
                "/public/posts",
                query_string="color=%23F4F4F5&color_threshold=60",
            )
        )
        self.assertEqual(status, 200)
        ivory_ids = [p["id"] for p in json.loads(body)["items"]]
        self.assertIn("post_ivory", ivory_ids)
        self.assertNotIn("post_pastel_pink", ivory_ids)
        self.assertNotIn("post_text", ivory_ids)
        self.assertNotIn("post_uncomputed", ivory_ids)

        status, _, body = asyncio.run(
            _asgi_request(
                asgi,
                "GET",
                "/public/posts",
                query_string="color=%2318181B&color_threshold=60",
            )
        )
        self.assertEqual(status, 200)
        charcoal_ids = [p["id"] for p in json.loads(body)["items"]]
        self.assertIn("post_charcoal", charcoal_ids)
        self.assertNotIn("post_deep_blue", charcoal_ids)

        # Invalid hex & out-of-range threshold return 422
        status, _, _ = asyncio.run(
            _asgi_request(asgi, "GET", "/public/posts", query_string="color=not-a-hex")
        )
        self.assertEqual(status, 422)
        status, _, _ = asyncio.run(
            _asgi_request(
                asgi,
                "GET",
                "/public/posts",
                query_string="color=%2316A34A&color_threshold=500",
            )
        )
        self.assertEqual(status, 422)

        # Scenario 4: combined tag + pagination + explicit sort override
        status, _, p1_body = asyncio.run(
            _asgi_request(
                asgi,
                "GET",
                "/public/posts",
                query_string="color=%232563EB&tag=UI&sort=color&limit=1&offset=0",
            )
        )
        status2, _, p2_body = asyncio.run(
            _asgi_request(
                asgi,
                "GET",
                "/public/posts",
                query_string="color=%232563EB&tag=UI&sort=color&limit=1&offset=1",
            )
        )
        self.assertEqual((status, status2), (200, 200))
        page1, page2 = json.loads(p1_body), json.loads(p2_body)
        self.assertEqual((page1["total"], page2["total"]), (2, 2))
        self.assertEqual(page1["items"][0]["id"], "post_ui_exact")
        self.assertEqual(page2["items"][0]["id"], "post_ui_newer")

        # Explicit sort=new overrides color ranking
        status, _, new_body = asyncio.run(
            _asgi_request(
                asgi,
                "GET",
                "/public/posts",
                query_string="color=%232563EB&tag=UI&sort=new",
            )
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            [p["id"] for p in json.loads(new_body)["items"]],
            ["post_ui_newer", "post_ui_exact"],
        )

        # Scenario 5: public_require_auth blocks anonymous color & swatches requests
        core_config.save_settings({"public_require_auth": True})
        first_mid = int(db.get_media("post_a")[0]["id"])
        status_posts, _, _ = asyncio.run(
            _asgi_request(asgi, "GET", "/public/posts", query_string="color=%2316A34A")
        )
        status_sw, _, _ = asyncio.run(
            _asgi_request(asgi, "GET", f"/public/media/{first_mid}/swatches")
        )
        self.assertEqual(status_posts, 401)
        self.assertEqual(status_sw, 401)


if __name__ == "__main__":
    unittest.main()
