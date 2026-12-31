"""BDD & integration tests for Schema v5, Trash, Media Annotations, Canvas, and Public Privacy."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from core import auth as core_auth, config as core_config, db
from core.api import deps
from tests.test_api_endpoints import asgi_request


class SchemaV5MigrationTests(unittest.TestCase):
    def test_v4_to_v5_migration_is_safe_and_idempotent(self):
        conn = sqlite3.connect(":memory:", check_same_thread=False)
        conn.row_factory = sqlite3.Row
        self.addCleanup(conn.close)

        # Seed a realistic v4 database WITHOUT posts.deleted_at or v5 tables
        conn.executescript(
            """
            CREATE TABLE posts (
                id TEXT PRIMARY KEY, url TEXT, author_name TEXT, author_handle TEXT,
                author_avatar TEXT, author_verified INTEGER DEFAULT 0, text TEXT DEFAULT '',
                lang TEXT, created_at TEXT, favorite_count INTEGER DEFAULT 0,
                reply_count INTEGER DEFAULT 0, media_kind TEXT DEFAULT 'image',
                duration REAL, width INTEGER, height INTEGER, poster_path TEXT,
                note TEXT DEFAULT '', visual_caption TEXT DEFAULT '', vlm_analyzed_at TEXT,
                status TEXT DEFAULT 'ready', error TEXT, source TEXT,
                tagged_at TEXT, added_at TEXT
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
            PRAGMA user_version = 4;
            """
        )
        conn.execute(
            "INSERT INTO posts (id, url, text, status, added_at) "
            "VALUES ('legacy_1', 'https://x.com/u/status/1', 'hello v4', 'ready', '2026-01-01T00:00:00Z')"
        )
        conn.commit()

        with patch.object(db, "get_conn", return_value=conn):
            db.init_db()
            # Re-running init_db must be completely idempotent
            db.init_db()

            self.assertEqual(
                int(conn.execute("PRAGMA user_version").fetchone()[0]),
                5,
            )
            self.assertTrue(db._has_column(conn, "posts", "deleted_at"))

            tables = {
                r["name"]
                for r in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            self.assertTrue(
                {"media_annotations", "canvas_nodes", "canvas_notes"}.issubset(tables)
            )

            indexes = {
                r["name"]
                for r in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='index'"
                ).fetchall()
            }
            self.assertTrue(
                {
                    "idx_posts_deleted",
                    "idx_media_annotations_post",
                    "idx_canvas_notes_board",
                }.issubset(indexes)
            )

            row = db.get_post("legacy_1")
            self.assertIsNotNone(row)
            self.assertIsNone(row["deleted_at"])


class SpatialBoardBackendBddTests(unittest.TestCase):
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

        for p in [
            patch.object(db, "get_conn", return_value=self.conn),
            patch.object(core_config, "SETTINGS_PATH", self.settings_path),
            patch.object(core_config, "MEDIA_DIR", self.media_dir),
            patch.object(core_config, "STATIC_DIR", self.root),
            patch.object(core_auth, "AUTH_FILE", self.auth_file),
            patch.object(core_auth, "SECRET_FILE", self.secret_file),
            patch.object(core_auth, "API_TOKEN_FILE", self.token_file),
            patch.object(core_auth, "_SECRET", None),
            patch.object(core_auth, "_api_token", None),
            patch.dict(
                os.environ,
                {
                    "KEPTRA_USERNAME": "admin",
                    "KEPTRA_PASSWORD": "secret",
                    "KEPTRA_API_TOKEN": "kt_spatial_test_token",
                },
                clear=False,
            ),
        ]:
            p.start()
            self.addCleanup(p.stop)

        db.init_db()
        core_auth.auth.configure()
        self.bearer = {"Authorization": "Bearer kt_spatial_test_token"}

        import app as app_mod

        self.asgi = app_mod.create_app(init_runtime=False, mount_static=False)

    def _seed_post(
        self,
        post_id: str,
        *,
        status: str = "ready",
        text: str = "Spatial board design reference",
        note: str = "Personal design critique",
        added_at: str | None = None,
        tags: list[str] | None = None,
    ) -> int:
        ts = added_at or db.now()
        db.upsert_post(
            {
                "id": post_id,
                "url": f"https://x.com/designer/status/{post_id}",
                "author_name": "Designer",
                "author_handle": "designer",
                "text": text,
                "lang": "en",
                "created_at": ts,
                "added_at": ts,
                "media_kind": "image",
                "status": status,
                "note": note,
                "visual_caption": "Minimalist UI layout",
                "vlm_analyzed_at": ts,
            }
        )
        pdir = self.media_dir / post_id
        pdir.mkdir(parents=True, exist_ok=True)
        img = pdir / "image_1.jpg"
        img.write_bytes(b"\xff\xd8\xffdemo")
        db.replace_media(
            post_id,
            [
                {
                    "kind": "image",
                    "path": f"{post_id}/image_1.jpg",
                    "mime": "image/jpeg",
                    "width": 1200,
                    "height": 900,
                    "filesize": img.stat().st_size,
                    "position": 0,
                    "swatches": ["#112233", "#FFFFFF"],
                }
            ],
        )
        if tags:
            db.set_post_tags(post_id, [(t, 1.0) for t in tags], source="manual")
        return int(db.get_media(post_id)[0]["id"])

    # ------------------------------------------------------------ BDD 1.1 & 1.2: Soft Delete, Restore, Cascade, Trash Empty

    def test_soft_delete_restore_and_permanent_delete_cascade(self):
        media_id = self._seed_post("p1", tags=["UI", "Inspiration"])
        self._seed_post("p2", tags=["UI"])

        # Add an annotation and a canvas node to p1
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/p1/annotations",
                headers=self.bearer,
                json_body={
                    "media_position": 0,
                    "shape": "rect",
                    "x": 0.2,
                    "y": 0.3,
                    "w": 0.4,
                    "h": 0.2,
                    "text": "双维度柱状图",
                },
            )
        )
        self.assertEqual(st, 201)
        ann = json.loads(body)

        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "PUT",
                "/api/canvas/nodes",
                headers=self.bearer,
                json_body={
                    "board_key": "all",
                    "nodes": [{"post_id": "p1", "x": 320.0, "y": 180.0, "z_index": 3}],
                },
            )
        )
        self.assertEqual(st, 200)

        # Warm public cache before soft delete
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts"))
        self.assertEqual(st, 200)
        self.assertEqual({p["id"] for p in json.loads(body)["items"]}, {"p1", "p2"})

        # Soft delete p1 (default permanent=false)
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "DELETE", "/api/posts/p1", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"deleted": True, "soft": True, "id": "p1"})
        self.assertTrue((self.media_dir / "p1").exists())

        # p1 disappears from default /api/posts, /public/posts, /public/posts/p1, /public/posts/p1/download, /public/media/{id}/swatches
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts", headers=self.bearer)
        )
        self.assertEqual([p["id"] for p in json.loads(body)["items"]], ["p2"])

        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts"))
        self.assertEqual([p["id"] for p in json.loads(body)["items"]], ["p2"])

        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/p1"))
        self.assertEqual(st, 404)
        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/p1/download"))
        self.assertEqual(st, 404)
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "GET", f"/public/media/{media_id}/swatches")
        )
        self.assertEqual(st, 404)

        # p1 is hidden from active canvas nodes while trashed, stats & tag counts exclude p1
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/canvas", headers=self.bearer)
        )
        self.assertEqual(json.loads(body)["nodes"], [])

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/stats", headers=self.bearer)
        )
        self.assertEqual(json.loads(body)["posts"], 1)

        # p1 appears in deleted=only (trash) with deleted_at set and annotation_count preserved
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/posts",
                query_string="deleted=only",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        trashed = json.loads(body)["items"]
        self.assertEqual([p["id"] for p in trashed], ["p1"])
        self.assertIsNotNone(trashed[0]["deleted_at"])
        self.assertEqual(trashed[0]["annotation_count"], 1)

        # Restore p1 -> back in active board with note, tags, annotations, and canvas node intact
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/posts/p1/restore", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        restored = json.loads(body)
        self.assertIsNone(restored["deleted_at"])
        self.assertEqual(restored["note"], "Personal design critique")
        self.assertEqual(restored["annotation_count"], 1)

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts/p1/annotations", headers=self.bearer)
        )
        self.assertEqual(len(json.loads(body)["annotations"]), 1)
        self.assertEqual(json.loads(body)["annotations"][0]["id"], ann["id"])

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/canvas", headers=self.bearer)
        )
        nodes = json.loads(body)["nodes"]
        self.assertEqual(len(nodes), 1)
        self.assertEqual(nodes[0]["post_id"], "p1")
        self.assertEqual(nodes[0]["x"], 320.0)

        # Permanent delete p1 -> physical row, files, annotations, and canvas nodes are all removed
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "DELETE",
                "/api/posts/p1",
                query_string="permanent=true",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"deleted": True, "soft": False, "id": "p1"})
        self.assertIsNone(db.get_post("p1"))
        self.assertFalse((self.media_dir / "p1").exists())
        self.assertEqual(db.list_media_annotations("p1"), [])
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) c FROM canvas_nodes WHERE post_id='p1'").fetchone()["c"],
            0,
        )

        # 404 on missing restore / delete
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/posts/missing/restore", headers=self.bearer)
        )
        self.assertEqual(st, 404)
        st, _, _ = asyncio.run(
            asgi_request(self.asgi, "DELETE", "/api/posts/missing", headers=self.bearer)
        )
        self.assertEqual(st, 404)

    def test_empty_trash_purges_only_soft_deleted_posts(self):
        self._seed_post("keep_1")
        self._seed_post("trash_1")
        self._seed_post("trash_2")

        # Add annotation & canvas node to trash_1
        asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/trash_1/annotations",
                headers=self.bearer,
                json_body={"shape": "pin", "x": 0.5, "y": 0.5, "text": "note"},
            )
        )
        asyncio.run(
            asgi_request(
                self.asgi,
                "PUT",
                "/api/canvas/nodes",
                headers=self.bearer,
                json_body={
                    "board_key": "all",
                    "nodes": [{"post_id": "trash_1", "x": 10.0, "y": 20.0}],
                },
            )
        )

        # Bulk soft-delete trash_1 & trash_2
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/bulk",
                headers=self.bearer,
                json_body={"ids": ["trash_1", "trash_2"], "action": "delete"},
            )
        )
        self.assertEqual(st, 200)

        # Empty trash
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "POST", "/api/posts/trash/empty", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"purged": 2})

        self.assertIsNotNone(db.get_post("keep_1"))
        self.assertTrue((self.media_dir / "keep_1").exists())
        self.assertIsNone(db.get_post("trash_1"))
        self.assertIsNone(db.get_post("trash_2"))
        self.assertFalse((self.media_dir / "trash_1").exists())
        self.assertEqual(db.list_media_annotations("trash_1"), [])
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) c FROM canvas_nodes WHERE post_id='trash_1'").fetchone()["c"],
            0,
        )

    # ------------------------------------------------------------ since=today & since=7d filters

    def test_since_today_and_7d_filters(self):
        now_utc = datetime.now(timezone.utc)
        today_iso = now_utc.isoformat(timespec="seconds")
        three_days_ago = (now_utc - timedelta(days=3)).isoformat(timespec="seconds")
        twenty_days_ago = (now_utc - timedelta(days=20)).isoformat(timespec="seconds")

        self._seed_post("p_today", added_at=today_iso)
        self._seed_post("p_3d", added_at=three_days_ago)
        self._seed_post("p_old", added_at=twenty_days_ago)

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/posts",
                query_string="since=today",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual([p["id"] for p in json.loads(body)["items"]], ["p_today"])

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/posts",
                query_string="since=7d",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual({p["id"] for p in json.loads(body)["items"]}, {"p_today", "p_3d"})

        # Invalid since / deleted params -> 422
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/posts",
                query_string="since=30d",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 422)
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/posts",
                query_string="deleted=invalid",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 422)

    # ------------------------------------------------------------ BDD 1.3: Annotations CRUD & Bounds

    def test_annotations_crud_clamping_and_validation(self):
        self._seed_post("p_ann")

        # Create pin (with empty text allowed)
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/p_ann/annotations",
                headers=self.bearer,
                json_body={
                    "media_position": 0,
                    "shape": "pin",
                    "x": -0.0005,
                    "y": 1.0004,
                    "text": "",
                    "color": "#ff6b6b",
                },
            )
        )
        self.assertEqual(st, 201)
        pin = json.loads(body)
        self.assertEqual(pin["shape"], "pin")
        self.assertEqual(pin["x"], 0.0)
        self.assertEqual(pin["y"], 1.0)
        self.assertEqual(pin["text"], "")

        # Create rect with slight floating-point overshoot (x + w = 1.0005 <= 1.001) -> clamped to [0, 1]
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/p_ann/annotations",
                headers=self.bearer,
                json_body={
                    "media_position": 1,
                    "shape": "rect",
                    "x": 0.7,
                    "y": 0.2,
                    "w": 0.3005,
                    "h": 0.4,
                    "text": "Card spacing",
                },
            )
        )
        self.assertEqual(st, 201)
        rect = json.loads(body)
        self.assertAlmostEqual(rect["x"], 0.7, places=5)
        self.assertAlmostEqual(rect["w"], 0.3, places=5)
        self.assertLessEqual(rect["x"] + rect["w"], 1.0 + 1e-9)

        # Create wave
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/p_ann/annotations",
                headers=self.bearer,
                json_body={
                    "media_position": 0,
                    "shape": "wave",
                    "x": 0.1,
                    "y": 0.8,
                    "w": 0.5,
                    "h": 0.0,
                    "text": "Headline rhythm",
                },
            )
        )
        self.assertEqual(st, 201)

        # List returns all 3 and Post reports annotation_count == 3
        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts/p_ann/annotations", headers=self.bearer)
        )
        self.assertEqual(st, 200)
        self.assertEqual(len(json.loads(body)["annotations"]), 3)

        st, _, body = asyncio.run(
            asgi_request(self.asgi, "GET", "/api/posts/p_ann", headers=self.bearer)
        )
        self.assertEqual(json.loads(body)["annotation_count"], 3)

        # PATCH annotation text & geometry
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "PATCH",
                f"/api/posts/p_ann/annotations/{rect['id']}",
                headers=self.bearer,
                json_body={"text": "Updated spacing note", "x": 0.5, "w": 0.4},
            )
        )
        self.assertEqual(st, 200)
        patched = json.loads(body)
        self.assertEqual(patched["text"], "Updated spacing note")
        self.assertEqual(patched["x"], 0.5)
        self.assertEqual(patched["w"], 0.4)

        # PATCH pushing x + existing w > 1.001 -> 422
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "PATCH",
                f"/api/posts/p_ann/annotations/{rect['id']}",
                headers=self.bearer,
                json_body={"x": 0.85},
            )
        )
        self.assertEqual(st, 422)

        # Validation failures -> 422
        for bad_payload in (
            {"shape": "circle", "x": 0.2, "y": 0.2},
            {"shape": "pin", "x": 1.2, "y": 0.2},
            {"shape": "pin", "x": -0.1, "y": 0.2},
            {"shape": "rect", "x": 0.7, "y": 0.2, "w": 0.5, "h": 0.2},
            {"shape": "rect", "x": 0.2, "y": 0.8, "w": 0.2, "h": 0.4},
            {"shape": "pin", "x": 0.2, "y": 0.2, "text": "a" * 1001},
            {"media_position": -1, "shape": "pin", "x": 0.2, "y": 0.2},
        ):
            st, _, _ = asyncio.run(
                asgi_request(
                    self.asgi,
                    "POST",
                    "/api/posts/p_ann/annotations",
                    headers=self.bearer,
                    json_body=bad_payload,
                )
            )
            self.assertEqual(st, 422, f"Expected 422 for {bad_payload}")

        # Delete annotation
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "DELETE",
                f"/api/posts/p_ann/annotations/{pin['id']}",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"deleted": True, "id": pin["id"]})

        # Deleting again -> 404
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "DELETE",
                f"/api/posts/p_ann/annotations/{pin['id']}",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 404)

    # ------------------------------------------------------------ BDD 3.1 & 3.2: Canvas Nodes & Notes

    def test_canvas_nodes_and_notes_crud_and_limits(self):
        self._seed_post("c1")
        self._seed_post("c2")

        # Initial empty canvas
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/canvas",
                query_string="board_key=all",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"board_key": "all", "nodes": [], "notes": []})

        # Batch upsert nodes
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "PUT",
                "/api/canvas/nodes",
                headers=self.bearer,
                json_body={
                    "board_key": "all",
                    "nodes": [
                        {"post_id": "c1", "x": 320.5, "y": 180.0, "z_index": 1},
                        {"post_id": "c2", "x": -120.0, "y": 40.0, "z_index": 2},
                    ],
                },
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"updated": 2})

        # Update existing node coordinates on same board_key
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "PUT",
                "/api/canvas/nodes",
                headers=self.bearer,
                json_body={
                    "board_key": "all",
                    "nodes": [{"post_id": "c1", "x": 500.0, "y": 250.0, "z_index": 5}],
                },
            )
        )
        self.assertEqual(st, 200)

        # Exceeding 500 nodes in one batch -> 422
        too_many = [{"post_id": f"n{i}", "x": float(i), "y": 0.0} for i in range(501)]
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "PUT",
                "/api/canvas/nodes",
                headers=self.bearer,
                json_body={"board_key": "all", "nodes": too_many},
            )
        )
        self.assertEqual(st, 422)

        # Create, patch, and delete canvas note
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/canvas/notes",
                headers=self.bearer,
                json_body={
                    "board_key": "all",
                    "x": 140.0,
                    "y": 95.0,
                    "text": "Clean UI 参考",
                    "color": "#fef08a",
                },
            )
        )
        self.assertEqual(st, 201)
        note = json.loads(body)
        self.assertEqual(note["text"], "Clean UI 参考")
        self.assertEqual(note["board_key"], "all")

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "PATCH",
                f"/api/canvas/notes/{note['id']}",
                headers=self.bearer,
                json_body={"x": 200.0, "text": "Clean UI 精修参考"},
            )
        )
        self.assertEqual(st, 200)
        patched_note = json.loads(body)
        self.assertEqual(patched_note["x"], 200.0)
        self.assertEqual(patched_note["text"], "Clean UI 精修参考")

        # GET /api/canvas reflects updated nodes & notes, and isolates other board_keys
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/canvas",
                query_string="board_key=all",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        state = json.loads(body)
        node_by_id = {n["post_id"]: n for n in state["nodes"]}
        self.assertEqual(node_by_id["c1"]["x"], 500.0)
        self.assertEqual(node_by_id["c1"]["z_index"], 5)
        self.assertEqual(len(state["notes"]), 1)
        self.assertEqual(state["notes"][0]["id"], note["id"])

        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "GET",
                "/api/canvas",
                query_string="board_key=tag:UI",
                headers=self.bearer,
            )
        )
        self.assertEqual(json.loads(body)["nodes"], [])
        self.assertEqual(json.loads(body)["notes"], [])

        # Delete note
        st, _, body = asyncio.run(
            asgi_request(
                self.asgi,
                "DELETE",
                f"/api/canvas/notes/{note['id']}",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body), {"deleted": True, "id": note["id"]})

        # Missing note -> 404
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "PATCH",
                "/api/canvas/notes/missing",
                headers=self.bearer,
                json_body={"text": "x"},
            )
        )
        self.assertEqual(st, 404)
        st, _, _ = asyncio.run(
            asgi_request(
                self.asgi,
                "DELETE",
                "/api/canvas/notes/missing",
                headers=self.bearer,
            )
        )
        self.assertEqual(st, 404)

    # ------------------------------------------------------------ BDD 1.5: Public Privacy Isolation

    def test_public_privacy_isolation_and_auth_enforcement(self):
        self._seed_post("pub_ok", note="top secret note")
        self._seed_post("pub_trashed", note="deleted secret")

        # Add annotations & canvas notes
        asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/posts/pub_ok/annotations",
                headers=self.bearer,
                json_body={"shape": "pin", "x": 0.4, "y": 0.6, "text": "private critique"},
            )
        )
        asyncio.run(
            asgi_request(
                self.asgi,
                "POST",
                "/api/canvas/notes",
                headers=self.bearer,
                json_body={"board_key": "all", "x": 0.0, "y": 0.0, "text": "private sticky"},
            )
        )
        # Soft-delete pub_trashed
        asyncio.run(
            asgi_request(self.asgi, "DELETE", "/api/posts/pub_trashed", headers=self.bearer)
        )

        # Public list must not include pub_trashed or any private fields
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts"))
        self.assertEqual(st, 200)
        items = json.loads(body)["items"]
        self.assertEqual([p["id"] for p in items], ["pub_ok"])
        for forbidden in ("note", "annotations", "annotation_count", "deleted_at", "visual_caption"):
            self.assertNotIn(forbidden, items[0])
        self.assertNotIn("private critique", body.decode("utf-8"))
        self.assertNotIn("private sticky", body.decode("utf-8"))
        self.assertNotIn("top secret note", body.decode("utf-8"))

        # Public detail must not include private fields and returns 404 for trashed post
        st, _, body = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/pub_ok"))
        self.assertEqual(st, 200)
        detail = json.loads(body)
        for forbidden in ("note", "annotations", "annotation_count", "deleted_at", "visual_caption"):
            self.assertNotIn(forbidden, detail)

        st, _, _ = asyncio.run(asgi_request(self.asgi, "GET", "/public/posts/pub_trashed"))
        self.assertEqual(st, 404)

        # Unauthenticated requests to annotations, trash, restore, and canvas are rejected with 401
        for method, path in (
            ("GET", "/api/posts/pub_ok/annotations"),
            ("POST", "/api/posts/pub_ok/restore"),
            ("POST", "/api/posts/trash/empty"),
            ("GET", "/api/canvas"),
            ("PUT", "/api/canvas/nodes"),
            ("POST", "/api/canvas/notes"),
        ):
            st, _, _ = asyncio.run(asgi_request(self.asgi, method, path))
            self.assertEqual(st, 401, f"Expected 401 for anonymous {method} {path}")

    # ------------------------------------------------------------ Phase 4: Tauri Desktop CORS

    def test_tauri_origin_cors_preflight_and_bearer_requests(self):
        self._seed_post("tauri_1")

        # Preflight OPTIONS for Windows (http://tauri.localhost) & macOS/Linux (tauri://localhost)
        for origin in ("http://tauri.localhost", "tauri://localhost"):
            for path, req_method in (
                ("/api/posts", "GET"),
                ("/api/posts/tauri_1", "PATCH"),
                ("/api/posts/tauri_1", "DELETE"),
                ("/api/posts/tauri_1/annotations", "POST"),
                ("/api/canvas/nodes", "PUT"),
                ("/api/download", "POST"),
            ):
                st, hdrs, _ = asyncio.run(
                    asgi_request(
                        self.asgi,
                        "OPTIONS",
                        path,
                        headers={
                            "Origin": origin,
                            "Access-Control-Request-Method": req_method,
                            "Access-Control-Request-Headers": "authorization, content-type",
                        },
                    )
                )
                hmap = {k: v for k, v in hdrs}
                self.assertEqual(st, 200, f"Preflight failed for {origin} {req_method} {path}")
                self.assertEqual(hmap.get("access-control-allow-origin"), "*")
                allow_methods = hmap.get("access-control-allow-methods", "")
                self.assertIn(req_method, allow_methods)
                allow_headers = hmap.get("access-control-allow-headers", "").lower()
                self.assertIn("authorization", allow_headers)
                self.assertIn("content-type", allow_headers)

        # Actual cross-origin Bearer PUT to /api/canvas/nodes from Tauri webview
        st, hdrs, body = asyncio.run(
            asgi_request(
                self.asgi,
                "PUT",
                "/api/canvas/nodes",
                headers={
                    **self.bearer,
                    "Origin": "http://tauri.localhost",
                },
                json_body={
                    "board_key": "all",
                    "nodes": [{"post_id": "tauri_1", "x": 120.0, "y": 80.0, "z_index": 1}],
                },
            )
        )
        hmap = {k: v for k, v in hdrs}
        self.assertEqual(st, 200)
        self.assertEqual(hmap.get("access-control-allow-origin"), "*")
        self.assertEqual(json.loads(body), {"updated": 1})


if __name__ == "__main__":
    unittest.main()
