# Keptra (XBoard)

**English** · [简体中文](README.zh-CN.md)

Keptra is a self-hosted archive for X (Twitter) posts. Paste a link or click the extension's K icon on a post
to keep the text, images, and videos on your own server. Browse the collection as a gallery, find a post by
author or tag, and download its media together.

![Keptra gallery with a search bar, topic filters, and a grid of saved images and videos](docs/images/cover.webp)

[Deploy with AI](#deploy-with-ai) · [Quick start](#quick-start) · [Screenshots](#screenshots) ·
[Other installation options](#other-installation-options) · [Configuration](#configuration) · [Development](#development)

The web app and extension use the name **Keptra**. The repository, container image, and environment variables
still use `xboard` and `XBOARD_*`.

## Deploy with AI

Copy the prompt below into an AI coding assistant (Claude Code, Codex, Cursor, Windsurf, etc.) to have it
install, configure, verify, and walk you through using Keptra:

```text
Help me install, deploy, and start using Keptra (XBoard) from https://github.com/helson-lin/xboard.

1. Inspect my current environment first (OS, Docker Compose v2, Python 3.10+, Node.js 22.12+, ffmpeg) and ask me briefly to confirm:
   - Deployment method: Docker Compose with prebuilt image ghcr.io/helson-lin/xboard:latest (recommended), fnOS NAS Compose, or run from source.
   - Listen address and port (default 127.0.0.1:8765; use 0.0.0.0:8765 for LAN access).
   - Whether the read-only gallery (/) should require authentication (recommended if exposed beyond localhost/LAN).
   - Storage backend: local ./data (default) or Cloudflare R2.

2. Deploy using the repo's exact requirements:
   - Docker Compose: clone the repo, create .env from .env.example, set XBOARD_IMAGE=ghcr.io/helson-lin/xboard:latest (and XBOARD_BIND_IP / XBOARD_PORT if customized), create data/ and config/ owned by UID:GID 10001:10001 with chmod 700, run `docker compose pull api && docker compose up -d --no-build api` (fall back to `--build` if pull is unavailable), and keep a single worker/replica.
   - From source: create .venv, install requirements.txt, build the frontend with `bash build.sh`, and start with `bash run.sh` (or `.venv\Scripts\python.exe -m uvicorn app:app` on Windows).

3. Verify and guide me through first use:
   - Check `GET /healthz` returns `{"ok":true}`.
   - Show me how to read the one-time generated `admin` password and API token from first-run logs (`docker compose logs api`), and remind me never to commit `.env`, `data/`, or `config/`.
   - Walk me through:
     a) Signing in at `/admin` and browsing the gallery at `/`.
     b) Optionally enabling "Require auth for public gallery" under Settings -> Tunnel & Mobile Pairing before exposing the service.
     c) Saving my first X post via Add Posts (and checking Jobs), installing the Keptra Saver Chrome/Edge extension from Settings -> Browser Extension, and pairing the mobile app (Android APK from GitHub Releases or Expo client) via the QR code in Settings -> Tunnel & Mobile Pairing.
     d) Adding Netscape-format `config/cookies.txt` only if I need to archive login-gated posts.
```

## Quick start

Use Docker Compose v2 on a Linux host. The image includes the web app, Python 3.12, ffmpeg, yt-dlp, and R2 support.
The container runs as UID and GID `10001` and needs write access to both mounted directories.

```bash
git clone https://github.com/helson-lin/xboard.git
cd xboard
cp .env.example .env
sed -i 's|^XBOARD_IMAGE=.*|XBOARD_IMAGE=ghcr.io/helson-lin/xboard:latest|' .env
sudo install -d -o 10001 -g 10001 -m 700 data config
docker compose pull api
docker compose up -d --no-build api
docker compose logs api
```

1. **Sign in** at [the dashboard](http://127.0.0.1:8765/admin) as `admin`. On first startup, the server prints
   the generated password and API token once. Keep the logs private.
2. **Save a post** with **Add Posts**. Paste one or more `x.com` or `twitter.com` post URLs, one per line.
   Choose whether to auto-tag this batch and click **Add to Queue**.
3. **Check Jobs** to follow downloads, retry a failed job, or open a finished post. Use **Tags** to organize
   the collection. Open a post on the board to edit its tags or add a note.
4. **Browse** the [read-only gallery](http://127.0.0.1:8765/). Try `/` to search or `W` to hide captions.

**Access by default.** Compose listens on `127.0.0.1:8765` on the Docker host. Anyone who can reach that address
can browse and download archived media. To restrict access, enable **Require auth for public gallery** under
**Settings → Tunnel & Mobile Pairing** and save the settings before exposing the service.

For a local image build, run `docker compose up -d --build api` in place of the pull and startup commands.
For a private GHCR package, use `docker login ghcr.io` with a token that has `read:packages`.
See the [Docker deployment guide (Chinese)](DOCKER-DEPLOY.md) for reverse proxies and moving existing data.

## Screenshots

### Android app

Captured on an Android emulator running the [Expo client](mobile/README.md) at 1080 × 2400.

| Discover | Swipe feed | Filter & search | Post details |
| --- | --- | --- | --- |
| ![Two-column grid of saved posts](docs/images/android-discover.webp) | ![Multi-image post with a thumbnail strip](docs/images/android-carousel.webp) | ![Keyword, media, sort, and topic filters](docs/images/android-filters.webp) | ![Post text, color palette, dimensions, and download options](docs/images/android-detail.webp) |

### Web gallery and dashboard

| Gallery in dark mode | Wall mode |
| --- | --- |
| ![Dark gallery with topic filters](docs/images/public-dark.webp) | ![Media grid without captions](docs/images/public-wall.webp) |

| Search | Multi-image viewer |
| --- | --- |
| ![Search by keyword, media type, or topic](docs/images/public-search.webp) | ![Full-size image with a thumbnail strip](docs/images/public-detail.webp) |

<details>
<summary>Dashboard, imports, and settings</summary>

| Board in light mode | Board in dark mode |
| --- | --- |
| ![Light board with tag filters](docs/images/board-light.webp) | ![Dark board with tag filters](docs/images/board-dark.webp) |
| **Add posts** | **Post details** |
| ![Batch URL input and auto-tag option](docs/images/add-post.webp) | ![Media preview, tags, and notes](docs/images/detail.webp) |
| **Tags** | **Download jobs** |
| ![Created tags and rule presets](docs/images/tags.webp) | ![Download status and links to archived posts](docs/images/jobs.webp) |
| **Settings** | **Sign in** |
| ![Download and auto-tag settings](docs/images/settings.webp) | ![Dashboard sign-in form](docs/images/login.webp) |

</details>

<details>
<summary>Mobile web views</summary>

| Gallery | Dashboard |
| --- | --- |
| ![Gallery in a phone browser](docs/images/public-mobile.webp) | ![Board in a phone browser](docs/images/mobile.webp) |

</details>

## Saving and browsing posts

The server looks up metadata through FxTwitter, VxTwitter, then X Syndication. If a source is unavailable,
it tries the next one. Paste multiple links to import a batch. Keptra does not crawl entire timelines.

| Post type | What Keptra saves |
| --- | --- |
| Video | yt-dlp downloads the video and ffmpeg merges streams when needed. A direct media URL is the fallback. |
| Images | Up to 20 original images per post |
| Mixed media | Both images and video |
| Text only | The post text and metadata |

If a post requires an X login, place a Netscape-format cookie file at `config/cookies.txt`
(`/etc/xboard/cookies.txt` inside Docker). Check **Settings → Downloads** for its status.
Changes to upstream services can still cause downloads to fail. Check **Jobs** for details.

### Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Search the board or gallery | `Cmd+K` or `Ctrl+K` |
| Open gallery search | `/` |
| Switch between gallery and wall | `W` |
| Previous or next post in the viewer | `←` or `→` |
| Previous or next media item within a post | `[` or `]` |
| Jump to a media item | `1` through `9` |
| Toggle gallery details | `I` |
| Close a dialog or viewer | `Esc` |

### Browser extension and mobile app

- **Chrome or Edge** — Download **Keptra Saver** from **Settings → Browser Extension** and extract the ZIP.
  Enable developer mode at `chrome://extensions` or `edge://extensions`, then select **Load unpacked**.
  Enter the server URL and API token in the extension. Refresh any open X tabs and click the K icon on a post
  to queue it. See the [extension guide](extension/README.txt).
- **Android or iOS** — Download the prebuilt Android APK (with `.sha256` checksum) from
  [GitHub Releases](https://github.com/helson-lin/xboard/releases), or run the [Expo client](mobile/README.md)
  on iOS and Android. The APK bundles no server URL or token: enter your server address or scan a pairing code
  from **Settings → Tunnel & Mobile Pairing**. Add an API token to submit links or access a protected gallery.
  Keep pairing codes that contain a token private.

## Other installation options

### fnOS NAS

1. Create `xboard/data` and `xboard/config` in a shared folder. Replace `/vol1/1000/xboard` below with its real path.
2. Grant the container user access from a terminal on the NAS.

   ```bash
   sudo chown -R 10001:10001 /vol1/1000/xboard/data /vol1/1000/xboard/config
   ```

3. In the Docker app, create a Compose project named `xboard` and deploy the following configuration.

   ```yaml
   services:
     xboard:
       image: ghcr.io/helson-lin/xboard:latest
       container_name: xboard
       restart: unless-stopped
       ports:
         - "8765:8765"
       environment:
         PORT: "8765"
         XBOARD_DATA_DIR: /var/lib/xboard
         XBOARD_CONFIG_DIR: /etc/xboard
       volumes:
         - /vol1/1000/xboard/data:/var/lib/xboard
         - /vol1/1000/xboard/config:/etc/xboard
       stop_grace_period: 2m
   ```

4. Read the first-run credentials in the container logs and open `http://<NAS-IP>:8765/admin`.
   The gallery is at `http://<NAS-IP>:8765/`.

This configuration publishes port 8765 on all interfaces. Use `127.0.0.1:8765:8765` for a reverse proxy
on the same host. For upgrades, pull the chosen image tag and redeploy with the same mounts.

### Run from source

Install Python 3.10+ (3.12 recommended), ffmpeg, and Node.js 22.12+ (24 in CI).
From the repository root, run the following commands.

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
bash build.sh
bash run.sh
```

The script binds to `0.0.0.0:8765`. Use `PORT=9000 bash run.sh` to change the port.
On Windows, make sure ffmpeg is on `PATH`. After building the frontend, start the server with
`.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8765`.

## Configuration

### Environment variables

Compose reads `XBOARD_IMAGE`, `XBOARD_BIND_IP`, and `XBOARD_PORT` from `.env`.
Pass server variables through the service's `environment` section or a private Compose override.
The paths below are the defaults when running from source.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8765` | Server port |
| `XBOARD_DATA_DIR` | `./data` | SQLite database and media |
| `XBOARD_CONFIG_DIR` | `./config` | Credentials, settings, rules, and cookies |
| `XBOARD_USERNAME` | `admin` | Login name when using a password override |
| `XBOARD_PASSWORD` | Generated on first run | Override the password stored in `auth.json` |
| `XBOARD_API_TOKEN` | Generated on first run | Bearer token for the extension, mobile app, and scripts |
| `XBOARD_STORAGE_CONFIG` | `$XBOARD_CONFIG_DIR/storage.json` | Storage configuration file |
| `XBOARD_STORAGE_BACKEND` | `local` | `local` or `r2` |
| `XBOARD_STORAGE_ENDPOINT` | — | R2 S3 endpoint |
| `XBOARD_STORAGE_BUCKET` | — | R2 bucket name |
| `XBOARD_STORAGE_ACCESS_KEY_ID` | — | R2 access key ID |
| `XBOARD_STORAGE_SECRET_ACCESS_KEY` | — | R2 secret access key |
| `XBOARD_STORAGE_PREFIX` | `xboard` | Object key prefix |
| `VITE_PUBLIC_API_BASE_URL` | Same origin | Build-time API base for a separately hosted gallery |

### Downloads and tagging

Use **Settings** for common options. The server reads the following keys from `config/settings.json`.

| Key | Default | Effect |
| --- | --- | --- |
| `max_height` | `1080` | Maximum video height in pixels. Set to `0` for original resolution. |
| `concurrent_downloads` | `2` | Simultaneous downloads, from 1 to 8 |
| `auto_tag` | `true` | Tag new posts after download |
| `max_auto_tags` | `6` | Maximum number of keyword categories per post |
| `write_thumbnail` | `true` | Save a video thumbnail |
| `keep_ytdlp_json` | `true` | Retain raw yt-dlp metadata |
| `public_require_auth` | `false` | Require authentication for gallery data and media |

Edit `config/tag_rules.json` under **Settings → Auto-Tagging**. Keptra scores the 24 built-in categories by
distinct keyword matches in the text and author name. English keywords use word boundaries, so `ai` won't
match `said`. It also adds up to five hashtags, language, and media tags. Use **Re-tag all posts** to apply
new rules to existing posts. Manual tags are preserved.

### Local storage and Cloudflare R2

By default, files live under `data/media/` and are served from `/media/`. To use R2, copy
[the storage example](config/storage.example.json) to `config/storage.json`, restrict its permissions
with `chmod 600`, and fill in the values below. Storage environment variables override the file.

```json
{
  "backend": "r2",
  "endpoint": "https://<ACCOUNT_ID>.r2.cloudflarestorage.com",
  "bucket": "<BUCKET>",
  "access_key_id": "<KEY>",
  "secret_access_key": "<SECRET>",
  "prefix": "xboard",
  "url_ttl": 3600
}
```

SQLite stores `r2://` references. The server generates temporary download URLs on demand.
To migrate existing files, preview with `python3 migrate_r2.py`, then run with `--apply` and finally `--verify`.
Migration keeps the original files. To roll back, preserve any newer data, stop the service, restore the
pre-migration database, and set the backend to `local`. See the [R2 migration guide (Chinese)](R2-MIGRATION.md).

### Routes and authentication

| Route | Access |
| --- | --- |
| `/` | Read-only gallery |
| `/admin` | Dashboard with sign-in |
| `/public/*`, `/media/*` | Rate-limited reads, anonymous by default unless `public_require_auth` is enabled |
| `/api/*` | Most endpoints accept a session cookie or `Authorization: Bearer <API_TOKEN>` |
| `/healthz` | Health probe returning `{"ok":true}` |

Browser sessions last seven days. The server stores a salted password hash in `config/auth.json` and the
generated API token in `config/api_token.json`. View or rotate the token under **Settings → Browser Extension**.
The token management endpoints require a signed-in browser session. If you set `XBOARD_API_TOKEN`, update
the environment variable to replace it.

### Backups and upgrades

Stop the service with `docker compose stop api` before copying `data/` and `config/`. Keep credentials,
cookies, and backups private. Back up R2 objects separately. For a live SQLite snapshot, use
`sqlite3 data/xboard.db ".backup xboard-backup.db"`.

To upgrade, select an image tag in `.env`, then run `docker compose pull api && docker compose up -d --no-build api`.
The server updates the database schema at startup. Run one worker and one replica because the job queue
and rate limiter live in the application process.

## Development

The FastAPI entry point is `app.py`. See `core/api/` for routes, `core/services/` for post handling,
and `core/` for SQLite, storage, downloading, and tagging. The React 19, TypeScript, and Tailwind CSS web app
lives in `web/`. The extension and Expo client live in `extension/` and `mobile/`.

For frontend development, start the backend on port 8765 and run `npm --prefix web run dev` after installing
web dependencies. Vite proxies API and media requests to the backend. Run `bash build.sh` to rebuild
`web/dist/` and copy it to `static/` for FastAPI to serve.

```bash
npm --prefix web run lint
npm --prefix web test
npm --prefix web run build
python3 -m unittest discover -s tests -v
npx markdownlint-cli2 "*.md"
```

The [quality workflow](.github/workflows/ci.yml) also checks generated types, coverage, and the mobile client.
See [AGENTS.md](AGENTS.md) for the screenshot workflow and guidance on handling archived media.

The [image workflow](.github/workflows/docker.yml) runs backend tests and smoke-tests an amd64 container.
It publishes `linux/amd64` and `linux/arm64` images to GHCR on pushes to `main` or `master`, version tags,
or manual runs. The default branch gets `latest`, releases get a version such as `1.2.3`, and builds get
`sha-<commit>`. Pull requests run checks without publishing.

The [Android release workflow](.github/workflows/android-release.yml) builds a signed release APK on the EAS
`production` OTA channel (`release` profile in `mobile/eas.json`) on `v*` tags or manual runs, then uploads the
APK and `.sha256` checksum to GitHub Releases. Set the `EXPO_TOKEN` repository secret before triggering it.

The [iOS release workflow](.github/workflows/ios-release.yml) builds an iOS production archive on EAS and submits
it to App Store Connect / TestFlight on `v*` tags or manual runs. It requires `EXPO_TOKEN`, Apple credentials
configured in Expo, and `ascAppId` in `mobile/eas.json` (or the `ASC_APP_ID` repository variable).

## License

[MIT](LICENSE) © 2026 JarinHe
