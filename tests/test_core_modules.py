"""Deep unit tests for downloader, tagger, tunnel manager, auth, jobs, ratelimit and events."""
from __future__ import annotations

import asyncio
import io
import json
import os
import sqlite3
import tarfile
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch

from core import auth, config as core_config, db, downloader, events, jobs, ratelimit, tagger, tunnel


class _FakeHttpResponse:
    def __init__(self, body: bytes, content_type: str = "application/json"):
        self._buf = io.BytesIO(body)
        self.headers = type(
            "H", (), {"get_content_type": lambda _self: content_type}
        )()

    def read(self, n: int = -1) -> bytes:
        return self._buf.read(n)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class DownloaderCoreTests(unittest.TestCase):
    def test_parse_tweet_id_accepts_valid_and_rejects_ssrf(self):
        self.assertEqual(downloader.parse_tweet_id("1234567890"), "1234567890")
        self.assertEqual(
            downloader.parse_tweet_id("https://x.com/user/status/987654321?s=20"),
            "987654321",
        )
        self.assertEqual(
            downloader.parse_tweet_id("https://www.twitter.com/user/statuses/111222"),
            "111222",
        )
        self.assertEqual(
            downloader.parse_tweet_id("https://www.threads.com/@natgeo/post/C8H5FiCtESk"),
            "threads_C8H5FiCtESk",
        )
        self.assertEqual(
            downloader.parse_tweet_id("https://threads.net/@user.name/post/C8Kx_s-q-cd/media?xmt=1"),
            "threads_C8Kx_s-q-cd",
        )
        self.assertEqual(
            downloader.parse_tweet_id("https://www.threads.com/t/DhE9iJPDHcR"),
            "threads_DhE9iJPDHcR",
        )
        self.assertEqual(
            downloader.parse_tweet_id("https://www.threads.com/share/GurGhGZ33"),
            "threads_share_GurGhGZ33",
        )
        self.assertEqual(
            downloader.parse_tweet_id("https://xhslink.com/o/97LvNxmEgAw"),
            "xhs_share_97LvNxmEgAw",
        )
        self.assertEqual(
            downloader.parse_tweet_id("http://xhslink.com/a/abc123XYZ"),
            "xhs_share_abc123XYZ",
        )
        self.assertEqual(
            downloader.parse_tweet_id(
                "https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=abc"
            ),
            "xhs_6b138612000000000602463c",
        )
        self.assertEqual(
            downloader.parse_tweet_id(
                "https://www.xiaohongshu.com/discovery/item/6b138612000000000602463c"
            ),
            "xhs_6b138612000000000602463c",
        )
        self.assertIsNone(downloader.parse_tweet_id(""))
        self.assertIsNone(downloader.parse_tweet_id("https://127.0.0.1/https://x.com/u/status/1"))
        self.assertIsNone(downloader.parse_tweet_id("http://x.com/u/status/1"))
        self.assertIsNone(downloader.parse_tweet_id("https://127.0.0.1/https://www.threads.com/@u/post/ABC123"))
        self.assertIsNone(downloader.parse_tweet_id("http://www.threads.com/@u/post/ABC123"))
        self.assertIsNone(downloader.parse_tweet_id("https://evilthreads.com/@u/post/ABC123"))
        self.assertIsNone(downloader.parse_tweet_id("https://www.threads.com/@u/post/.."))
        self.assertIsNone(downloader.parse_tweet_id("https://127.0.0.1/https://xhslink.com/o/97LvNxmEgAw"))
        self.assertIsNone(downloader.parse_tweet_id("https://evilxiaohongshu.com/explore/6b138612000000000602463c"))
        self.assertIsNone(downloader.parse_tweet_id("http://www.xiaohongshu.com/explore/6b138612000000000602463c"))

    def test_extract_supported_urls_from_share_text_and_rejects_ssrf(self):
        raw = (
            "Check https://fxtwitter.com/alice/status/123456789012?s=20 "
            "and https://x.com/i/web/status/444555666777 "
            "dup https://x.com/alice/status/123456789012 "
            "Threads https://www.threads.net/@natgeo/post/C8H5FiCtESk "
            "short https://www.threads.com/t/DhE9iJPDHcR "
            "share https://www.threads.com/share/GurGhGZ33 "
            "小红书笔记（https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=abc） "
            "75 标题超好看！http://xhslink.com/o/97LvNxmEgAw，复制本条信息\n"
            "111222333444555"
        )
        self.assertEqual(
            downloader.extract_supported_urls(raw),
            [
                "https://x.com/alice/status/123456789012",
                "https://x.com/i/status/444555666777",
                "https://www.threads.com/@natgeo/post/C8H5FiCtESk",
                "https://www.threads.com/t/DhE9iJPDHcR",
                "https://www.threads.com/share/GurGhGZ33",
                "https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=abc",
                "https://xhslink.com/o/97LvNxmEgAw",
                "https://x.com/i/status/111222333444555",
            ],
        )
        self.assertEqual(downloader.extract_supported_urls(""), [])
        self.assertEqual(downloader.extract_supported_urls("   "), [])
        # SSRF guard: URLs embedded inside another URL path must not be extracted
        self.assertEqual(
            downloader.extract_supported_urls("https://127.0.0.1/https://x.com/u/status/1"),
            [],
        )
        self.assertEqual(
            downloader.extract_supported_urls("https://evil.example/https://xhslink.com/o/97LvNxmEgAw"),
            [],
        )

    def test_download_avatar_validates_host_caches_and_enforces_mime_and_size(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            with patch.object(downloader, "MEDIA_DIR", media_dir):
                for bad in (
                    "http://pbs.twimg.com/a.jpg",
                    "https://evil.example/a.jpg",
                    "https://pbs.twimg.com:8443/a.jpg",
                    "https://user:pass@pbs.twimg.com/a.jpg",
                    "https://evilcdninstagram.com/a.jpg",
                ):
                    with self.assertRaises(downloader.DownloadError):
                        downloader.download_avatar(bad)

                # Valid download + cache hit on second call
                fake_opener = MagicMock()
                fake_opener.open.side_effect = lambda *a, **kw: _FakeHttpResponse(b"\xff\xd8jpg", "image/jpeg")
                with patch("urllib.request.build_opener", return_value=fake_opener):
                    p1 = downloader.download_avatar("https://pbs.twimg.com/profile/1.jpg")
                    self.assertTrue(p1.is_file())
                    self.assertEqual(p1.suffix, ".jpg")
                    p2 = downloader.download_avatar("https://pbs.twimg.com/profile/1.jpg")
                    self.assertEqual(p1, p2)
                    self.assertEqual(fake_opener.open.call_count, 1)

                    # Threads/Meta & Xiaohongshu CDN avatar hosts are also allowed
                    p3 = downloader.download_avatar("https://scontent-sea5-2.cdninstagram.com/v/avatar.jpg")
                    self.assertTrue(p3.is_file())
                    p4 = downloader.download_avatar("https://scontent.xx.fbcdn.net/v/avatar2.jpg")
                    self.assertTrue(p4.is_file())
                    p5 = downloader.download_avatar("https://sns-avatar-qc.xhscdn.com/avatar/1.jpg")
                    self.assertTrue(p5.is_file())

                # Unsupported MIME type rejected
                fake_opener.open.side_effect = None
                fake_opener.open.return_value = _FakeHttpResponse(b"<html>", "text/html")
                with patch("urllib.request.build_opener", return_value=fake_opener):
                    with self.assertRaises(downloader.DownloadError):
                        downloader.download_avatar("https://pbs.twimg.com/profile/bad.jpg")

    def test_syndication_and_note_full_text_parsing(self):
        synd_payload = {
            "text": "truncated...",
            "note_tweet": {"id": "note1"},
            "lang": "en",
            "created_at": "2026-01-01T00:00:00Z",
            "favorite_count": 10,
            "conversation_count": 2,
            "user": {
                "name": "Carol",
                "screen_name": "carol",
                "profile_image_url_https": "https://pbs.twimg.com/a.jpg",
                "is_blue_verified": True,
            },
            "mediaDetails": [
                {
                    "type": "photo",
                    "media_url_https": "https://pbs.twimg.com/media/1.jpg",
                    "original_info": {"width": 1000, "height": 800},
                },
                {
                    "type": "video",
                    "media_url_https": "https://pbs.twimg.com/thumb/1.jpg",
                    "video_info": {
                        "duration_millis": 15000,
                        "variants": [
                            {"content_type": "video/mp4", "bitrate": 800000, "url": "https://video.twimg.com/v.mp4"}
                        ],
                    },
                },
            ],
            "video": {"durationMs": 15000, "poster": "https://pbs.twimg.com/thumb/1.jpg"},
        }
        with (
            patch.object(downloader, "_http_get", return_value=json.dumps(synd_payload).encode()),
            patch.object(downloader, "_fetch_note_full_text", return_value="FULL NOTE BODY"),
        ):
            meta = downloader._fetch_syndication_meta("777")
            self.assertIsNotNone(meta)
            assert meta is not None
            self.assertEqual(meta["text"], "FULL NOTE BODY")
            self.assertEqual(len(meta["media"]), 2)
            self.assertEqual(meta["duration"], 15.0)

        # Direct test of _fetch_note_full_text GraphQL flow
        responses = [
            _FakeHttpResponse(json.dumps({"guest_token": "gt-123"}).encode()),
            _FakeHttpResponse(
                json.dumps({
                    "data": {
                        "tweetResult": {
                            "result": {
                                "note_tweet": {
                                    "note_tweet_results": {
                                        "result": {"text": "Long form article text"}
                                    }
                                }
                            }
                        }
                    }
                }).encode()
            ),
        ]
        with patch("urllib.request.urlopen", side_effect=responses):
            self.assertEqual(downloader._fetch_note_full_text("777"), "Long form article text")

    def test_download_video_direct_photos_and_poster(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            dest = media_dir / "42"
            meta = {
                "id": "42",
                "duration": 9.5,
                "poster_url": "https://pbs.twimg.com/thumb/p.jpg",
                "media": [
                    {
                        "kind": "video",
                        "width": 1280,
                        "height": 720,
                        "variants": [
                            {"content_type": "video/mp4", "bitrate": 500, "url": "https://video.twimg.com/vid/640x360/lo.mp4"},
                            {"content_type": "video/mp4", "bitrate": 2000, "url": "https://video.twimg.com/vid/1280x720/md.mp4"},
                            {"content_type": "video/mp4", "bitrate": 5000, "url": "https://video.twimg.com/vid/1920x1080/hi.mp4"},
                        ],
                    },
                    {"kind": "image", "url": "https://pbs.twimg.com/media/one.png", "width": 800, "height": 600},
                    {"kind": "image", "url": "https://pbs.twimg.com/media/two.jpg", "width": 900, "height": 700},
                ],
            }

            fetched_urls: list[str] = []

            def fake_fetch(url: str, target: Path, timeout: int = 90) -> int:
                fetched_urls.append(url)
                if "two.jpg" in url:
                    raise OSError("network drop")
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b"payload-bytes")
                return 13

            with (
                patch.object(downloader, "MEDIA_DIR", media_dir),
                patch.object(downloader, "fetch_to_file", side_effect=fake_fetch),
            ):
                progress_calls: list[tuple[float, str]] = []
                vid = downloader.download_video_direct(
                    meta, dest, {"max_height": 720}, lambda f, s: progress_calls.append((f, s))
                )
                self.assertEqual(vid["path"], "42/video.mp4")
                self.assertIn("1280x720", fetched_urls[0])
                self.assertEqual(len(progress_calls), 2)

                saved, failed = downloader.download_photos(meta, dest)
                self.assertEqual(len(saved), 1)
                self.assertEqual(saved[0]["mime"], "image/png")
                self.assertEqual(len(failed), 1)
                self.assertTrue(any("one.png?name=orig" in u for u in fetched_urls))

                poster = downloader.download_poster(meta, dest)
                self.assertEqual(poster, "42/poster.jpg")


class TaggerCoreTests(unittest.TestCase):
    def test_auto_tag_rules_languages_hashtags_and_media_variants(self):
        with tempfile.TemporaryDirectory() as tmp:
            rules_path = Path(tmp) / "tag_rules.json"
            with patch.object(tagger, "TAG_RULES_PATH", rules_path):
                rules = tagger.load_rules()
                self.assertTrue(rules_path.is_file())
                self.assertIn("AI", rules["categories"])
                self.assertEqual(tagger.category_color("AI", rules), "#8b5cf6")

                # Corrupt JSON gracefully falls back to DEFAULT_RULES
                rules_path.write_text("{bad json", "utf-8")
                self.assertIn("AI", tagger.load_rules()["categories"])

                post_zh = {
                    "text": "今天分享一个大模型人工智能 #开源 #测试 https://example.com @bob",
                    "author_handle": "alice",
                    "media_kind": "video",
                    "duration": 420.0,
                    "height": 2160,
                }
                tags = dict(tagger.auto_tag(post_zh, rules))
                self.assertIn("AI", tags)
                self.assertIn("开源", tags)
                self.assertIn("中文", tags)
                self.assertIn("视频", tags)
                self.assertIn("长视频", tags)
                self.assertIn("4K", tags)

                post_en = {
                    "text": "Short gameplay clip from Steam esports tournament",
                    "media_kind": "mixed",
                    "duration": 30.0,
                    "height": 1080,
                }
                tags_en = dict(tagger.auto_tag(post_en, rules))
                self.assertIn("游戏", tags_en)
                self.assertIn("英文", tags_en)
                self.assertIn("视频", tags_en)
                self.assertIn("图片", tags_en)
                self.assertIn("1080P", tags_en)

                self.assertEqual(tagger.media_tags("text", None, None), ["纯文字"])
                self.assertEqual(tagger.media_tags("image", None, None), ["图片"])


class TunnelManagerCoreTests(unittest.TestCase):
    def test_tunnel_manager_start_stop_and_install_binary(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg_path = root / "tunnel.json"
            bin_dir = root / "bin"
            bin_dir.mkdir()
            fake_cf = bin_dir / ("cloudflared.exe" if os.name == "nt" else "cloudflared")
            fake_cf.write_bytes(b"bin")
            fake_frp = bin_dir / ("frpc.exe" if os.name == "nt" else "frpc")
            fake_frp.write_bytes(b"bin")

            class _Proc:
                def __init__(self):
                    self.pid = 9999
                    self.stdout = iter(["INF Registered tunnel connection connIndex=0\n"])
                    self._rc = None

                def poll(self):
                    return self._rc

                def terminate(self):
                    self._rc = 0

                def wait(self, timeout=None):
                    self._rc = 0
                    return 0

            with (
                patch.object(tunnel, "TUNNEL_CONFIG_PATH", cfg_path),
                patch.object(tunnel, "BIN_DIR", bin_dir),
                patch.object(tunnel, "GENERATED_FRPC_TOML", root / "gen.toml"),
                patch.object(tunnel, "CUSTOM_FRPC_TOML", root / "custom.toml"),
                patch("subprocess.Popen", return_value=_Proc()),
            ):
                mgr = tunnel.TunnelManager()
                st = mgr.status()
                self.assertEqual(st["status"], "stopped")
                self.assertTrue(st["binaries"]["cloudflared"]["installed"])

                # Quick cloudflared start + stop
                st = mgr.start({"provider": "cloudflared", "cf_mode": "quick"})
                self.assertIn(st["status"], ("starting", "running", "stopped"))
                st = mgr.stop()
                self.assertEqual(st["status"], "stopped")

                # Named mode missing token -> ValueError
                with self.assertRaises(ValueError):
                    mgr.start({"provider": "cloudflared", "cf_mode": "named", "cf_token": ""})

                # FRP form mode starts and writes generated TOML
                st = mgr.start({
                    "provider": "frpc",
                    "frp_mode": "form",
                    "frp_server_addr": "vps.example.com",
                    "frp_proxy_type": "http",
                    "frp_custom_domain": "x.example.com",
                })
                self.assertTrue((root / "gen.toml").is_file())
                mgr.stop()

                # FRP raw TOML empty -> ValueError
                with self.assertRaises(ValueError):
                    mgr.start({"provider": "frpc", "frp_mode": "toml", "frp_raw_toml": ""})

                # Install binary for linux amd64 (mocked downloads)
                def fake_download(url: str, dest: Path, timeout: int = 120):
                    if url.endswith(".tar.gz"):
                        with tarfile.open(dest, "w:gz") as tf:
                            data = b"frpc-binary"
                            info = tarfile.TarInfo("frp_0.62.1_linux_amd64/frpc")
                            info.size = len(data)
                            tf.addfile(info, io.BytesIO(data))
                    elif url.endswith(".zip"):
                        with zipfile.ZipFile(dest, "w") as zf:
                            zf.writestr("frp/frpc.exe", b"frpc-exe")
                    else:
                        dest.write_bytes(b"cf-binary")

                with (
                    patch.object(tunnel, "_platform_arch", return_value=("linux", "amd64")),
                    patch.object(tunnel, "_download_file", side_effect=fake_download),
                    patch.object(tunnel, "_latest_frp_version", return_value="0.62.1"),
                ):
                    p_cf = tunnel.install_binary("cloudflared")
                    p_frp = tunnel.install_binary("frpc")
                    self.assertTrue(Path(p_cf).is_file())
                    self.assertTrue(Path(p_frp).is_file())

                with self.assertRaises(ValueError):
                    tunnel.install_binary("invalid")

                self.assertIsInstance(tunnel.detect_lan_urls(8765), list)


class AuthRatelimitAndJobsCoreTests(unittest.TestCase):
    def test_auth_manager_first_run_and_reload_and_token_verification(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            auth_file = root / "auth.json"
            secret_file = root / "secret.key"
            env_clean = {k: v for k, v in os.environ.items() if k not in ("KEPTRA_USERNAME", "KEPTRA_PASSWORD")}
            with (
                patch.object(auth, "AUTH_FILE", auth_file),
                patch.object(auth, "SECRET_FILE", secret_file),
                patch.object(auth, "_SECRET", None),
                patch.dict(os.environ, env_clean, clear=True),
            ):
                mgr = auth.AuthManager()
                mgr.configure()
                self.assertIsNotNone(mgr.generated_password)
                self.assertTrue(auth_file.is_file())
                self.assertTrue(mgr.verify("admin", mgr.generated_password))
                self.assertFalse(mgr.verify("admin", "nope"))

                # Reload from persisted auth.json
                mgr2 = auth.AuthManager()
                mgr2.configure()
                self.assertIsNone(mgr2.generated_password)
                self.assertTrue(mgr2.verify("admin", mgr.generated_password))

                tok = auth.create_token("admin")
                self.assertEqual(auth.verify_token(tok), "admin")
                self.assertIsNone(auth.verify_token(tok + "tampered"))
                self.assertIsNone(auth.verify_token("malformed"))

                with patch.object(auth.time, "time", return_value=time.time() + auth.TOKEN_TTL + 10):
                    self.assertIsNone(auth.verify_token(tok))

    def test_ratelimit_and_ttl_cache_edge_cases(self):
        lim = ratelimit.SlidingWindowLimiter(max_keys=10)
        ok, _ = lim.allow("k", 1, 60.0)
        self.assertTrue(ok)
        ok2, retry = lim.allow("k", 1, 60.0)
        self.assertFalse(ok2)
        self.assertGreater(retry, 0)
        lim.clear("k")
        ok3, _ = lim.allow("k", 1, 60.0)
        self.assertTrue(ok3)

        cache = ratelimit.TTLCache(max_entries=2)
        cache.set("a", 1, 0.001)
        time.sleep(0.01)
        self.assertIsNone(cache.get("a"))
        cache.set("b", 2, 60.0)
        cache.set("c", 3, 60.0)
        cache.set("d", 4, 60.0)
        self.assertEqual(cache.get("d"), 4)

    def test_event_bus_drops_oldest_on_queue_overflow(self):
        bus = events.EventBus(max_queue_size=16)

        async def run():
            async with bus.subscribe() as q:
                for i in range(20):
                    bus.publish("job", {"i": i})
                await asyncio.sleep(0.05)
                first = q.get_nowait()
                self.assertIn('"i": 4', first)

        asyncio.run(run())

    def test_job_runner_failure_marks_post_failed_and_emits_event(self):
        with tempfile.TemporaryDirectory() as tmp:
            conn = sqlite3.connect(":memory:", check_same_thread=False)
            conn.row_factory = sqlite3.Row
            conn.executescript(db.SCHEMA)
            with (
                patch.object(db, "get_conn", return_value=conn),
                patch.object(jobs, "MEDIA_DIR", Path(tmp) / "media"),
                patch.object(jobs, "load_settings", return_value={"auto_tag": False}),
                patch.object(jobs.storage, "enabled", return_value=False),
                patch.object(jobs.downloader, "fetch_tweet_meta", return_value=None),
                patch.object(
                    jobs.downloader,
                    "download_video",
                    side_effect=downloader.DownloadError("404 deleted"),
                ),
            ):
                db.create_job("j-fail", "https://x.com/u/status/8888", "8888")
                with self.assertLogs("keptra.jobs", level="WARNING") as logs:
                    jobs.JobRunner()._run("j-fail", "https://x.com/u/status/8888")
                self.assertTrue(any("j-fail" in line for line in logs.output))
                job = db.get_job("j-fail")
                post = db.get_post("8888")
                self.assertEqual(job["status"], "failed")
                self.assertEqual(post["status"], "failed")
                self.assertIn("404", post["error"])
            conn.close()


if __name__ == "__main__":
    unittest.main()
