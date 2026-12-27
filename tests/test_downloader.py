"""Path-picking and metadata fallback regressions for the download flow."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from core import downloader, jobs, storage


class PickDownloadedFileTests(unittest.TestCase):
    def test_empty_reported_paths_fall_back_to_the_real_file(self):
        """Path("") 是 "."，曾经被当成下载结果，导致 relative_to 崩掉。"""
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            video = dest / "video.mp4"
            video.write_bytes(b"x")
            info = {"_filename": "", "requested_downloads": [{"filepath": ""}]}

            got = downloader._pick_downloaded_file(info, dest)

            self.assertEqual(got, video.resolve())

    def test_reported_file_wins(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            video = dest / "video.mp4"
            video.write_bytes(b"x")
            info = {"requested_downloads": [{"filepath": str(video)}]}

            self.assertEqual(downloader._pick_downloaded_file(info, dest), video.resolve())

    def test_directory_is_not_a_media_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            (dest / "video.mp4").mkdir()
            info = {"requested_downloads": [{"filepath": str(dest / "video.mp4")}]}

            self.assertIsNone(downloader._pick_downloaded_file(info, dest))

    def test_missing_file_returns_none(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertIsNone(downloader._pick_downloaded_file({}, Path(tmp)))

    def test_outside_media_dir_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(downloader.DownloadError):
                downloader._media_relative(Path(tmp) / "video.mp4")

    def test_media_relative_uses_posix_slashes(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            target = media_dir / "123" / "image_1.jpg"
            target.parent.mkdir(parents=True)
            target.write_bytes(b"img")
            with patch.object(downloader, "MEDIA_DIR", media_dir):
                rel = downloader._media_relative(target)
                self.assertEqual(rel, "123/image_1.jpg")
                self.assertNotIn("\\", rel)


class MetadataAndFallbackTests(unittest.TestCase):
    def test_parse_fxtwitter_payload_photos_and_video(self):
        payload = {
            "tweet": {
                "text": "hello design",
                "lang": "en",
                "created_timestamp": 1700000000,
                "likes": 12,
                "replies": 3,
                "author": {
                    "name": "Alice",
                    "screen_name": "alice",
                    "avatar_url": "https://pbs.twimg.com/profile_images/1/a.jpg",
                    "verification": {"verified": True},
                },
                "media": {
                    "all": [
                        {
                            "type": "photo",
                            "url": "https://pbs.twimg.com/media/abc.jpg?name=orig",
                            "width": 1200,
                            "height": 800,
                        },
                        {
                            "type": "video",
                            "url": "https://video.twimg.com/vid/1280x720/hi.mp4",
                            "thumbnail_url": "https://pbs.twimg.com/thumb/1.jpg",
                            "duration": 12.345,
                            "width": 1280,
                            "height": 720,
                            "variants": [
                                {
                                    "content_type": "video/mp4",
                                    "bitrate": 500000,
                                    "url": "https://video.twimg.com/vid/640x360/lo.mp4",
                                },
                                {
                                    "content_type": "video/mp4",
                                    "bitrate": 2000000,
                                    "url": "https://video.twimg.com/vid/1280x720/hi.mp4",
                                },
                            ],
                        },
                    ]
                },
            }
        }
        meta = downloader._parse_fxtwitter_payload("12345", payload)
        self.assertIsNotNone(meta)
        self.assertEqual(meta["author_handle"], "alice")
        self.assertTrue(meta["author_verified"])
        self.assertEqual(meta["created_at"], "2023-11-14T22:13:20Z")
        self.assertEqual(meta["duration"], 12.35)
        self.assertEqual(meta["poster_url"], "https://pbs.twimg.com/thumb/1.jpg")
        self.assertEqual(len(meta["media"]), 2)
        self.assertEqual(meta["media"][0]["kind"], "image")
        self.assertEqual(meta["media"][1]["url"], "https://video.twimg.com/vid/1280x720/hi.mp4")

    def test_parse_vxtwitter_payload(self):
        payload = {
            "text": "vx post",
            "lang": "en",
            "date_epoch": 1700000000,
            "likes": 5,
            "replies": 1,
            "user_name": "Bob",
            "user_screen_name": "bob",
            "user_profile_image_url": "https://pbs.twimg.com/profile_images/2/b.jpg",
            "media_extended": [
                {
                    "type": "image",
                    "url": "https://pbs.twimg.com/media/xyz.jpg",
                    "size": {"width": 800, "height": 600},
                },
                {
                    "type": "video",
                    "url": "https://video.twimg.com/vid/v.mp4",
                    "thumbnail_url": "https://pbs.twimg.com/thumb/2.jpg",
                    "duration_millis": 8500,
                    "size": {"width": 1280, "height": 720},
                },
            ],
        }
        meta = downloader._parse_vxtwitter_payload("67890", payload)
        self.assertIsNotNone(meta)
        self.assertEqual(meta["author_handle"], "bob")
        self.assertEqual(meta["created_at"], "2023-11-14T22:13:20Z")
        self.assertEqual(meta["duration"], 8.5)
        self.assertEqual(meta["poster_url"], "https://pbs.twimg.com/thumb/2.jpg")
        self.assertEqual(len(meta["media"]), 2)

    def test_fetch_tweet_meta_falls_back_to_vxtwitter(self):
        sentinel = {"id": "111", "url": "https://x.com/i/status/111", "media": []}
        with (
            patch.object(downloader, "_fetch_fxtwitter_meta", return_value=None) as fx,
            patch.object(downloader, "_fetch_vxtwitter_meta", return_value=sentinel) as vx,
            patch.object(downloader, "_fetch_syndication_meta", return_value=None) as synd,
        ):
            self.assertEqual(downloader.fetch_tweet_meta("111"), sentinel)
            fx.assert_called_once_with("111")
            vx.assert_called_once_with("111")
            synd.assert_not_called()

    def test_storage_url_normalizes_backslashes(self):
        self.assertEqual(
            storage.url("123\\video.mp4"),
            "/media/123/video.mp4",
        )

    def test_job_runner_falls_back_to_direct_video_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            meta = {
                "id": "99999",
                "url": "https://x.com/i/status/99999",
                "text": "video post",
                "lang": "en",
                "created_at": "2026-01-01T00:00:00Z",
                "favorite_count": 0,
                "reply_count": 0,
                "author_name": "Alice",
                "author_handle": "alice",
                "author_avatar": None,
                "author_verified": False,
                "duration": 10.0,
                "poster_url": None,
                "media": [
                    {
                        "kind": "video",
                        "url": "https://video.twimg.com/vid/1280x720/a.mp4",
                    }
                ],
            }
            direct_item = {
                "kind": "video",
                "path": "99999/video.mp4",
                "mime": "video/mp4",
                "width": 1280,
                "height": 720,
                "duration": 10.0,
                "filesize": 1234,
            }
            with (
                patch.object(jobs, "MEDIA_DIR", media_dir),
                patch.object(jobs, "load_settings", return_value={"auto_tag": False}),
                patch.object(jobs.storage, "enabled", return_value=False),
                patch.object(jobs.downloader, "parse_tweet_id", return_value="99999"),
                patch.object(jobs.downloader, "fetch_tweet_meta", return_value=meta),
                patch.object(
                    jobs.downloader,
                    "download_video",
                    side_effect=downloader.DownloadError("yt-dlp failed"),
                ),
                patch.object(
                    jobs.downloader,
                    "download_video_direct",
                    return_value=direct_item,
                ) as mock_direct,
                patch.object(jobs.downloader, "download_poster", return_value=None),
                patch.object(jobs.db, "update_job") as mock_update,
                patch.object(jobs.db, "upsert_post"),
                patch.object(jobs.db, "replace_media") as mock_replace,
            ):
                jobs.JobRunner()._run("job-fallback", "https://x.com/alice/status/99999")
                mock_direct.assert_called_once()
                mock_replace.assert_called_once_with("99999", [direct_item])
                final_call = mock_update.call_args_list[-1]
                self.assertEqual(final_call.kwargs.get("status"), "done")


class ThreadsDownloadTests(unittest.TestCase):
    def test_extract_and_parse_threads_video_and_carousel_html(self):
        import json as _json

        video_post = {
            "code": "C8H5FiCtESk",
            "taken_at": 1718211770,
            "like_count": 1359,
            "detected_language": "en_US",
            "original_width": 720,
            "original_height": 720,
            "caption": {"text": "Nature clip"},
            "user": {
                "username": "natgeo",
                "full_name": "National Geographic",
                "profile_pic_url": "https://scontent-sea5-2.cdninstagram.com/v/avatar.jpg",
                "is_verified": True,
            },
            "text_post_app_info": {"direct_reply_count": 14},
            "image_versions2": {
                "candidates": [
                    {"width": 320, "height": 320, "url": "https://scontent.cdninstagram.com/small.jpg"},
                    {"width": 640, "height": 640, "url": "https://scontent.cdninstagram.com/poster.jpg"},
                ]
            },
            "video_versions": [
                {"type": 101, "width": 720, "height": 720, "url": "https://scontent.cdninstagram.com/hd.mp4"},
                {"type": 102, "width": 480, "height": 480, "url": "https://scontent.cdninstagram.com/sd.mp4"},
            ],
            "video_dash_manifest": '<MPD mediaPresentationDuration="PT14.098523S"></MPD>',
        }
        html = (
            '<html><head></head><body>'
            '<script type="application/json" data-sjs>'
            + _json.dumps({"require": [[["x", {"__bbox": {"result": {"data": {"media": video_post}}}}]]]})
            + "</script></body></html>"
        )

        node = downloader._extract_threads_post_from_html(html, "C8H5FiCtESk")
        self.assertIsNotNone(node)
        meta = downloader._parse_threads_post_payload("C8H5FiCtESk", node)
        self.assertIsNotNone(meta)
        self.assertEqual(meta["id"], "threads_C8H5FiCtESk")
        self.assertEqual(meta["url"], "https://www.threads.com/@natgeo/post/C8H5FiCtESk")
        self.assertEqual(meta["author_handle"], "natgeo")
        self.assertEqual(meta["author_name"], "National Geographic")
        self.assertTrue(meta["author_verified"])
        self.assertEqual(meta["lang"], "en")
        self.assertEqual(meta["favorite_count"], 1359)
        self.assertEqual(meta["reply_count"], 14)
        self.assertEqual(meta["duration"], 14.1)
        self.assertEqual(meta["poster_url"], "https://scontent.cdninstagram.com/poster.jpg")
        self.assertEqual(len(meta["media"]), 1)
        self.assertEqual(meta["media"][0]["kind"], "video")
        self.assertEqual(meta["media"][0]["url"], "https://scontent.cdninstagram.com/hd.mp4")

        # Mixed carousel (photo + video + photo) preserves original order
        carousel_post = {
            "code": "Caro123_-a",
            "taken_at": 1720000000,
            "user": {"username": "alice.dev", "full_name": "Alice"},
            "text_post_app_info": {
                "direct_reply_count": 2,
                "text_fragments": {
                    "fragments": [{"plaintext": "Hello carousel!"}]
                },
            },
            "carousel_media": [
                {
                    "image_versions2": {
                        "candidates": [{"width": 1200, "height": 900, "url": "https://scontent.cdninstagram.com/p1.jpg"}]
                    }
                },
                {
                    "image_versions2": {
                        "candidates": [{"width": 720, "height": 1280, "url": "https://scontent.cdninstagram.com/v1_poster.jpg"}]
                    },
                    "video_versions": [
                        {"width": 720, "height": 1280, "url": "https://scontent.cdninstagram.com/v1.mp4"}
                    ],
                    "video_dash_manifest": '<MPD mediaPresentationDuration="PT1M5.5S"></MPD>',
                },
                {
                    "image_versions2": {
                        "candidates": [{"width": 1000, "height": 1000, "url": "https://scontent.cdninstagram.com/p2.webp"}]
                    }
                },
            ],
        }
        cmeta = downloader._parse_threads_post_payload("Caro123_-a", carousel_post)
        self.assertIsNotNone(cmeta)
        self.assertEqual(cmeta["text"], "Hello carousel!")
        self.assertEqual(cmeta["duration"], 65.5)
        self.assertEqual([m["kind"] for m in cmeta["media"]], ["image", "video", "image"])
        self.assertEqual([m["position"] for m in cmeta["media"]], [0, 1, 2])

    def test_threads_og_fallback(self):
        html = (
            '<html><head>'
            '<meta property="og:title" content="Jane Doe (@jane.doe) on Threads">'
            '<meta property="og:description" content="Fallback caption">'
            '<meta property="og:image" content="https://scontent.cdninstagram.com/og.jpg">'
            '</head></html>'
        )
        meta = downloader._parse_threads_og_fallback("OgCode123", html)
        self.assertIsNotNone(meta)
        self.assertEqual(meta["id"], "threads_OgCode123")
        self.assertEqual(meta["author_handle"], "jane.doe")
        self.assertEqual(meta["author_name"], "Jane Doe")
        self.assertEqual(meta["text"], "Fallback caption")
        self.assertEqual(len(meta["media"]), 1)
        self.assertEqual(meta["media"][0]["kind"], "image")

    def test_download_videos_direct_multi_video_and_height_cap(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            dest = media_dir / "threads_Multi1"
            meta = {
                "id": "threads_Multi1",
                "duration": 10.0,
                "media": [
                    {
                        "kind": "video",
                        "url": "https://scontent.cdninstagram.com/1080.mp4",
                        "width": 1080,
                        "height": 1920,
                        "position": 0,
                        "variants": [
                            {"content_type": "video/mp4", "width": 720, "height": 720, "bitrate": 500, "url": "https://scontent.cdninstagram.com/720.mp4"},
                            {"content_type": "video/mp4", "width": 1080, "height": 1920, "bitrate": 2000, "url": "https://scontent.cdninstagram.com/1080.mp4"},
                        ],
                    },
                    {
                        "kind": "video",
                        "url": "https://scontent.cdninstagram.com/second.mp4",
                        "width": 720,
                        "height": 720,
                        "position": 2,
                    },
                ],
            }
            fetched_urls = []

            def fake_fetch(url, path, timeout=90):
                fetched_urls.append(url)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"mp4bytes")
                return 8

            with (
                patch.object(downloader, "MEDIA_DIR", media_dir),
                patch.object(downloader, "fetch_to_file", side_effect=fake_fetch),
            ):
                saved, failed = downloader.download_videos_direct(meta, dest, {"max_height": 720})
            self.assertEqual(failed, [])
            self.assertEqual(len(saved), 2)
            self.assertEqual(fetched_urls[0], "https://scontent.cdninstagram.com/720.mp4")
            self.assertEqual([s["path"] for s in saved], ["threads_Multi1/video_1.mp4", "threads_Multi1/video_2.mp4"])
            self.assertEqual([s["position"] for s in saved], [0, 2])

    def test_job_runner_downloads_threads_mixed_carousel_and_caches_avatar(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            avatar_file = media_dir / "avatars" / "cached.jpg"
            avatar_file.parent.mkdir(parents=True, exist_ok=True)
            avatar_file.write_bytes(b"jpg")

            meta = {
                "id": "threads_Mix99",
                "url": "https://www.threads.com/@alice/post/Mix99",
                "text": "carousel post",
                "lang": "en",
                "created_at": "2026-01-01T00:00:00Z",
                "favorite_count": 7,
                "reply_count": 1,
                "author_name": "Alice",
                "author_handle": "alice",
                "author_avatar": "https://scontent-sea5-2.cdninstagram.com/v/avatar.jpg",
                "author_verified": False,
                "duration": 5.0,
                "poster_url": "https://scontent.cdninstagram.com/poster.jpg",
                "media": [
                    {"kind": "image", "url": "https://scontent.cdninstagram.com/i1.jpg", "width": 800, "height": 600, "position": 0},
                    {"kind": "video", "url": "https://scontent.cdninstagram.com/v1.mp4", "width": 720, "height": 1280, "duration": 5.0, "position": 1},
                ],
            }

            def fake_fetch(url, path, timeout=90):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"data")
                return 4

            upserts = []
            with (
                patch.object(jobs, "MEDIA_DIR", media_dir),
                patch.object(downloader, "MEDIA_DIR", media_dir),
                patch.object(jobs, "load_settings", return_value={"auto_tag": False}),
                patch.object(jobs.storage, "enabled", return_value=False),
                patch.object(jobs.downloader, "fetch_threads_meta", return_value=meta),
                patch.object(jobs.downloader, "download_video") as mock_ytdlp,
                patch.object(jobs.downloader, "fetch_to_file", side_effect=fake_fetch),
                patch.object(jobs.downloader, "download_avatar", return_value=avatar_file),
                patch.object(jobs.db, "update_job") as mock_update,
                patch.object(jobs.db, "upsert_post", side_effect=lambda p: upserts.append(dict(p))),
                patch.object(jobs.db, "replace_media") as mock_replace,
            ):
                jobs.JobRunner()._run("job-th", "https://www.threads.net/@alice/post/Mix99")
                mock_ytdlp.assert_not_called()
                replaced_items = mock_replace.call_args[0][1]
                self.assertEqual([m["kind"] for m in replaced_items], ["image", "video"])
                self.assertEqual([m["position"] for m in replaced_items], [0, 1])
                final_post = upserts[-1]
                self.assertEqual(final_post["source"], "threads")
                self.assertEqual(final_post["media_kind"], "mixed")
                self.assertEqual(final_post["author_avatar"], "avatars/cached.jpg")
                self.assertEqual(final_post["poster_path"], "threads_Mix99/poster.jpg")
                self.assertEqual(mock_update.call_args_list[-1].kwargs.get("status"), "done")

    def test_fetch_threads_meta_resolves_share_redirect_to_canonical_post_id(self):
        import json as _json

        post_node = {
            "code": "Dhcmyu8Ff8_",
            "taken_at": 1720000000,
            "caption": {"text": "Shared post"},
            "user": {"username": "soumyadipdzign", "full_name": "Soumyadip"},
            "image_versions2": {
                "candidates": [{"width": 1080, "height": 1350, "url": "https://scontent.cdninstagram.com/s.jpg"}]
            },
        }
        html = (
            '<script type="application/json" data-sjs>'
            + _json.dumps({"data": {"media": post_node}})
            + "</script>"
        )
        final_url = "https://www.threads.com/@soumyadipdzign/post/Dhcmyu8Ff8_?xmt=1"
        with patch.object(downloader, "_fetch_threads_html", return_value=(html, final_url)) as mock_fetch:
            meta = downloader.fetch_threads_meta(
                "threads_share_GurGhGZ33",
                url="https://www.threads.com/share/GurGhGZ33",
            )
        mock_fetch.assert_called_once()
        self.assertEqual(mock_fetch.call_args[0][0], "https://www.threads.com/share/GurGhGZ33")
        self.assertIsNotNone(meta)
        self.assertEqual(meta["id"], "threads_Dhcmyu8Ff8_")
        self.assertEqual(meta["url"], "https://www.threads.com/@soumyadipdzign/post/Dhcmyu8Ff8_")
        self.assertEqual(meta["author_handle"], "soumyadipdzign")


class XiaohongshuDownloadTests(unittest.TestCase):
    def test_extract_and_parse_xhs_mobile_video_and_desktop_images(self):
        import json as _json

        mobile_state = {
            "noteData": {
                "data": {
                    "noteData": {
                        "noteId": "6b138612000000000602463c",
                        "type": "video",
                        "title": "充电换个形态",
                        "desc": "正文内容 #图拉斯[话题]# #充电宝[话题]#",
                        "time": 1796450422000,
                        "user": {
                            "userId": "u123",
                            "nickName": "图拉斯",
                            "avatar": "https://sns-avatar-qc.xhscdn.com/avatar/a.jpg",
                            "redOfficialVerifyType": 1,
                        },
                        "interactInfo": {
                            "likedCount": "1.2万",
                            "commentCount": "73",
                        },
                        "imageList": [
                            {
                                "url": "http://sns-webpic-qc.xhscdn.com/p/cover!h5_1080jpg",
                                "width": 1080,
                                "height": 1440,
                            }
                        ],
                        "video": {
                            "consumer": {"originVideoKey": "spectrum/orig_key"},
                            "media": {
                                "video": {"width": 2160, "height": 3840, "duration": 35},
                                "stream": {
                                    "h264": [
                                        {
                                            "width": 720,
                                            "height": 1280,
                                            "duration": 34368,
                                            "avgBitrate": 745405,
                                            "masterUrl": "http://sns-video-qc.xhscdn.com/stream/hd.mp4",
                                        }
                                    ]
                                },
                            },
                        },
                    }
                }
            }
        }
        html = (
            "<script>window.__INITIAL_STATE__="
            + _json.dumps(mobile_state, ensure_ascii=False).replace("null", "undefined")
            + "</script>"
        )
        node = downloader._extract_xhs_note_from_html(html, "6b138612000000000602463c")
        self.assertIsNotNone(node)
        meta = downloader._parse_xhs_note_payload(
            node,
            source_url="https://www.xiaohongshu.com/discovery/item/6b138612000000000602463c?xsec_token=tok1&xsec_source=app_share",
        )
        self.assertIsNotNone(meta)
        self.assertEqual(meta["id"], "xhs_6b138612000000000602463c")
        self.assertEqual(
            meta["url"],
            "https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=tok1&xsec_source=app_share",
        )
        self.assertEqual(meta["author_handle"], "图拉斯")
        self.assertTrue(meta["author_verified"])
        self.assertEqual(meta["favorite_count"], 12000)
        self.assertEqual(meta["reply_count"], 73)
        self.assertIn("#图拉斯", meta["text"])
        self.assertNotIn("[话题]", meta["text"])
        self.assertEqual(meta["poster_url"], "https://sns-webpic-qc.xhscdn.com/p/cover!h5_1080jpg")
        self.assertEqual(len(meta["media"]), 1)
        self.assertEqual(meta["media"][0]["kind"], "video")
        # Under 1080p cap, portrait 720x1280 (short side 720) is picked over 4K 2160x3840
        self.assertEqual(
            downloader._select_video_variant(meta["media"][0], 1080),
            "https://sns-video-qc.xhscdn.com/stream/hd.mp4",
        )
        # Under unlimited (max_height=0), 4K original video wins
        self.assertEqual(
            downloader._select_video_variant(meta["media"][0], 0),
            "https://sns-video-bd.xhscdn.com/spectrum/orig_key",
        )

        # Desktop multi-image note
        desktop_state = {
            "note": {
                "noteDetailMap": {
                    "6b138612000000000602463d": {
                        "note": {
                            "noteId": "6b138612000000000602463d",
                            "type": "normal",
                            "title": "设计灵感",
                            "desc": "多图合集",
                            "user": {"userId": "u2", "nickname": "设计师A"},
                            "imageList": [
                                {"urlDefault": "http://sns-webpic-qc.xhscdn.com/img1.jpg", "width": 1200, "height": 1600},
                                {"infoList": [{"imageScene": "WB_DFT", "url": "http://sns-webpic-qc.xhscdn.com/img2.jpg"}], "width": 1200, "height": 1600},
                            ],
                        }
                    }
                }
            }
        }
        dhtml = "<script>window.__INITIAL_STATE__=" + _json.dumps(desktop_state, ensure_ascii=False) + "</script>"
        dnode = downloader._extract_xhs_note_from_html(dhtml, "6b138612000000000602463d")
        dmeta = downloader._parse_xhs_note_payload(dnode)
        self.assertEqual(dmeta["id"], "xhs_6b138612000000000602463d")
        self.assertEqual([m["url"] for m in dmeta["media"]], [
            "https://sns-webpic-qc.xhscdn.com/img1.jpg",
            "https://sns-webpic-qc.xhscdn.com/img2.jpg",
        ])

    def test_job_runner_downloads_xhs_share_note_and_updates_post_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            media_dir = Path(tmp) / "media"
            avatar_file = media_dir / "avatars" / "xhs.jpg"
            avatar_file.parent.mkdir(parents=True, exist_ok=True)
            avatar_file.write_bytes(b"jpg")

            meta = {
                "id": "xhs_6b138612000000000602463c",
                "url": "https://www.xiaohongshu.com/explore/6b138612000000000602463c?xsec_token=t1",
                "text": "测试笔记",
                "lang": "zh",
                "created_at": "2026-01-01T00:00:00Z",
                "favorite_count": 100,
                "reply_count": 5,
                "author_name": "图拉斯",
                "author_handle": "图拉斯",
                "author_avatar": "https://sns-avatar-qc.xhscdn.com/avatar/a.jpg",
                "author_verified": False,
                "duration": 10.0,
                "poster_url": "https://sns-webpic-qc.xhscdn.com/cover.jpg",
                "media": [
                    {
                        "kind": "video",
                        "url": "https://sns-video-qc.xhscdn.com/v.mp4",
                        "width": 720,
                        "height": 1280,
                        "duration": 10.0,
                        "position": 0,
                    }
                ],
            }

            def fake_fetch(url, path, timeout=90):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"data")
                return 4

            upserts = []
            with (
                patch.object(jobs, "MEDIA_DIR", media_dir),
                patch.object(downloader, "MEDIA_DIR", media_dir),
                patch.object(jobs, "load_settings", return_value={"auto_tag": False}),
                patch.object(jobs.storage, "enabled", return_value=False),
                patch.object(jobs.downloader, "fetch_xhs_meta", return_value=meta),
                patch.object(jobs.downloader, "download_video") as mock_ytdlp,
                patch.object(jobs.downloader, "fetch_to_file", side_effect=fake_fetch),
                patch.object(jobs.downloader, "download_avatar", return_value=avatar_file),
                patch.object(jobs.db, "update_job") as mock_update,
                patch.object(jobs.db, "upsert_post", side_effect=lambda p: upserts.append(dict(p))),
                patch.object(jobs.db, "replace_media") as mock_replace,
            ):
                jobs.JobRunner()._run("job-xhs", "https://xhslink.com/o/97LvNxmEgAw")
                mock_ytdlp.assert_not_called()
                self.assertEqual(mock_replace.call_args[0][0], "xhs_6b138612000000000602463c")
                final_post = upserts[-1]
                self.assertEqual(final_post["source"], "xiaohongshu")
                self.assertEqual(final_post["media_kind"], "video")
                self.assertEqual(final_post["author_avatar"], "avatars/xhs.jpg")
                self.assertEqual(mock_update.call_args_list[-1].kwargs.get("status"), "done")


if __name__ == "__main__":
    unittest.main()
