<!-- markdownlint-disable MD041 -->
<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banners/keptra-readme-banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/banners/keptra-readme-banner-light.png">
  <img
    src="docs/banners/keptra-readme-banner-light.png"
    alt="Keptra — self-hosted archive for X, Threads, and Xiaohongshu"
    width="100%"
  >
</picture>

# Keptra

> Self-hosted archive for X (Twitter), Threads, and Xiaohongshu (RedNote). Keep text, images, and videos on your
> own server, then browse and download them together.

<p align="center">
  <a href="README.md"><strong>English</strong></a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/helson-lin/Keptra">Repository</a> ·
  <a href="https://testflight.apple.com/join/RHzSYzmf">iOS beta (TestFlight)</a> ·
  <a href="https://github.com/helson-lin/Keptra/releases">Android APK</a> ·
  <a href="mobile/README.md">Mobile app</a> ·
  <a href="extension/README.txt">Extension</a> ·
  <a href="DOCKER-DEPLOY.md">Docker guide</a>
</p>

<p align="center">
  <a href="LICENSE">
    <img
      src="https://img.shields.io/badge/license-PolyForm--Noncommercial--1.0.0-orange"
      alt="License: PolyForm Noncommercial 1.0.0"
    >
  </a>
  <a href="https://github.com/helson-lin/Keptra/releases/latest">
    <img src="https://img.shields.io/github/v/release/helson-lin/Keptra?color=brightgreen" alt="release">
  </a>
  <a href="https://github.com/helson-lin/Keptra/releases">
    <img src="https://img.shields.io/github/downloads/helson-lin/Keptra/total?color=blue" alt="downloads">
  </a>
  <a href="https://github.com/helson-lin/Keptra/stargazers">
    <img src="https://img.shields.io/github/stars/helson-lin/Keptra?color=yellow" alt="stars">
  </a>
</p>

<p align="center">
  <a href="#-screenshots">Screenshots</a> •
  <a href="#-highlights">Highlights</a> •
  <a href="#-quick-start">Quick start</a> •
  <a href="#-deployment">Deployment</a> •
  <a href="#-usage">Usage</a> •
  <a href="#-configuration">Configuration</a> •
  <a href="#-development">Development</a>
</p>

</div>

Keptra is a self-hosted archive for posts from **X (Twitter), Threads, and Xiaohongshu (RedNote)**. Paste a link or
click the extension's K icon to save text, images, and videos to your own server. Repository:
[helson-lin/Keptra](https://github.com/helson-lin/Keptra) · Container image: `ghcr.io/helson-lin/keptra:latest`

## Keptra at a glance

- **Supported sources:** X, Threads (including `/t/` and `/share/` links), and Xiaohongshu (including `xhslink.com`
  share links).
- **Storage:** Local `data/` by default, or Cloudflare R2 for multi-machine, CDN, and split-gallery setups.
- **Interfaces:** Web dashboard and public gallery, Chrome/Edge extension, and an Expo mobile app for Android/iOS.
- **Content:** Video, up to 20 images per post, mixed media, and text-only posts, with auto-tagging, manual tags,
  and notes.
- **Distribution:** Prebuilt Android APK, iOS TestFlight/App Store builds, GHCR image, and EAS OTA updates.

## 📸 Screenshots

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

## ✨ Highlights

- **Multi-platform saving**: X, Threads (including `/t/` and `/share/` links), and Xiaohongshu (including
  `xhslink.com` share links) with batch paste and share-text parsing.
- **Single-process backend**: FastAPI and SQLite, with local media storage or optional Cloudflare R2.
- **Dashboard**: Login, batch import, download jobs, auto-tagging, manual tags and notes, plus API tokens for
  the extension and mobile app.
- **Public gallery**: Light/dark themes, wall mode, quick search, multi-image viewer, and optional access auth.
- **Browser extension and mobile app**: **Keptra Saver** for Chrome/Edge and an Expo app for Android/iOS, with
  pinch/double-tap image zoom and automatic LAN/Tailscale ↔ tunnel failover.

## 🚀 Quick start

Use Docker Compose v2 on a Linux host. The image includes Python 3.12, ffmpeg, yt-dlp, the built web app, and
R2 support. The container runs as UID/GID `10001` and needs write access to `data/` and `config/`.

```bash
git clone https://github.com/helson-lin/Keptra.git
cd Keptra
cp .env.example .env
sed -i 's|^KEPTRA_IMAGE=.*|KEPTRA_IMAGE=ghcr.io/helson-lin/keptra:latest|' .env
sudo install -d -o 10001 -g 10001 -m 700 data config
docker compose pull api
docker compose up -d --no-build api
docker compose logs api
```

1. **Sign in** at [the dashboard](http://127.0.0.1:8765/admin) as `admin`. On first startup, the server prints
   the generated password and API token once. Keep the logs private.
2. **Save a post** with **Add Posts**. Paste one or more URLs from `x.com` / `twitter.com`,
   `threads.com` / `threads.net`, or `xiaohongshu.com` / `xhslink.com`, one per line. Choose whether to
   auto-tag this batch and click **Add to Queue**.
3. **Check Jobs** to follow downloads, retry failures, or open finished posts. Use **Tags** to organize the
   collection; open a post on the board to edit its tags or add a note.
4. **Browse** the [read-only gallery](http://127.0.0.1:8765/). Press `/` to search or `W` to hide captions.

> [!WARNING]
> Compose listens on `127.0.0.1:8765` by default. Anyone who can reach that address can browse and download
> archived media. To restrict access, enable **Require auth for public gallery** under
> **Settings → Tunnel & Mobile Pairing** and save before exposing the service.

For a local image build, run `docker compose up -d --build api` instead of pulling. For a private GHCR package,
use `docker login ghcr.io` with a token that has `read:packages`.

## 📦 Deployment

### Image publishing

The [image workflow](.github/workflows/docker.yml) tests the backend, smoke-tests an amd64 container, and
publishes multi-arch images to GHCR:

| Trigger | Tags |
| --- | --- |
| Push to the default branch | `latest`, `sha-<commit>` |
| Push to another branch | `<branch>`, `sha-<commit>` |
| Version tag such as `v1.2.3` | `1.2.3`, `sha-<commit>` |
| Pull request | Tests only, no push |

### fnOS NAS

1. Create `keptra/data` and `keptra/config` in a shared folder. Replace `/vol1/1000/keptra` below with the real
   path.
2. Grant the container user access from a NAS terminal:

   ```bash
   sudo chown -R 10001:10001 /vol1/1000/keptra/data /vol1/1000/keptra/config
   ```

3. In the Docker app, create a Compose project named `keptra` and deploy:

   ```yaml
   services:
     keptra:
       image: ghcr.io/helson-lin/keptra:latest
       container_name: keptra
       restart: unless-stopped
       ports:
         - "8765:8765"
       environment:
         PORT: "8765"
         KEPTRA_DATA_DIR: /var/lib/keptra
         KEPTRA_CONFIG_DIR: /etc/keptra
       volumes:
         - /vol1/1000/keptra/data:/var/lib/keptra
         - /vol1/1000/keptra/config:/etc/keptra
       stop_grace_period: 2m
   ```

4. Read the first-run credentials in the container logs and open `http://<NAS-IP>:8765/admin`. The gallery is
   at `http://<NAS-IP>:8765/`.

The configuration above binds port `8765` on all interfaces; use `127.0.0.1:8765:8765` behind a reverse proxy.
For upgrades, pull the chosen tag and redeploy with the same mounts. If fnOS cannot pull from GHCR, add
`ghcr.io` credentials under Docker → Registry, or run `docker login` and retry. For reverse proxies,
existing-data moves, and split gallery hosting, see the [Docker deployment guide (Chinese)](DOCKER-DEPLOY.md).

### Run from source

Install Python 3.10+ (3.12 recommended), ffmpeg, and Node.js 22.12+ (24 in CI). From the repository root:

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
bash build.sh
bash run.sh
```

`run.sh` binds to `0.0.0.0:8765`; use `PORT=9000 bash run.sh` to change the port. On Windows, make sure ffmpeg is
on `PATH`, then start after building the frontend:

```powershell
.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8765
```

### Frontend-only development

```bash
cd web && npm install && npm run dev   # http://127.0.0.1:5173, /api proxied to 8765
```

`npm run build` writes to `web/dist`; `bash build.sh` rebuilds and copies it to `static/`.

### Deploy with AI

Copy the prompt below into an AI coding assistant (Claude Code, Codex, Cursor, Windsurf, etc.) to have it
install, configure, verify, and walk you through using Keptra:

```text
Help me install, deploy, and start using Keptra from https://github.com/helson-lin/Keptra.

1. Inspect my current environment first (OS, Docker Compose v2, Python 3.10+, Node.js 22.12+, ffmpeg) and ask me briefly to confirm:
   - Deployment method: Docker Compose with prebuilt image ghcr.io/helson-lin/keptra:latest (recommended), fnOS NAS Compose, or run from source.
   - Listen address and port (default 127.0.0.1:8765; use 0.0.0.0:8765 for LAN access).
   - Whether the read-only gallery (/) should require authentication (recommended if exposed beyond localhost/LAN).
   - Storage backend: local ./data (default) or Cloudflare R2.

2. Deploy using the repo's exact requirements:
   - Docker Compose: clone the repo, create .env from .env.example, set KEPTRA_IMAGE=ghcr.io/helson-lin/keptra:latest (and KEPTRA_BIND_IP / KEPTRA_PORT if customized), create data/ and config/ owned by UID:GID 10001:10001 with chmod 700, run `docker compose pull api && docker compose up -d --no-build api` (fall back to `--build` if pull is unavailable), and keep a single worker/replica.
   - From source: create .venv, install requirements.txt, build the frontend with `bash build.sh`, and start with `bash run.sh` (or `.venv\Scripts\python.exe -m uvicorn app:app` on Windows).

3. Verify and guide me through first use:
   - Check `GET /healthz` returns `{"ok":true}`.
   - Show me how to read the one-time generated `admin` password and API token from first-run logs (`docker compose logs api`), and remind me never to commit `.env`, `data/`, or `config/`.
   - Walk me through:
     a) Signing in at `/admin` and browsing the gallery at `/`.
     b) Optionally enabling "Require auth for public gallery" under Settings -> Tunnel & Mobile Pairing before exposing the service.
     c) Saving my first post (X, Threads, or Xiaohongshu) via Add Posts (and checking Jobs), installing the Keptra Saver Chrome/Edge extension from Settings -> Browser Extension, and pairing the mobile app (iOS beta via TestFlight, Android APK from GitHub Releases, or Expo client) via the QR code in Settings -> Tunnel & Mobile Pairing.
     d) Adding Netscape-format `config/cookies.txt` only if I need to archive login-gated or restricted posts.
```

## 🧭 Usage

1. Click **＋ Add Posts** in the top-right corner, paste one or more links (toggle auto-tag for the batch if
   needed), and add them to the queue:
   - `https://x.com/SpaceX/status/1481651037291225113`
   - `https://twitter.com/NASA/status/755762873331089410`
   - `https://www.threads.com/@user/post/C8H5FiCtESk`
   - `https://xhslink.com/o/97LvNxmEgAw`
2. Open **Jobs** to filter by status (`All / Running / Failed / Done`), view progress, open completed posts, or
   retry a failed job.
3. Open **Tags** to manage created tags and rule presets, rename tags, or change colors. Completed tags appear in
   the filter bar at the top of the board.
4. Click a card to open post details: embedded player, image zoom and thumbnail strip, notes, manual tags,
   re-tagging, and delete.

### What Keptra saves

Metadata sources: X tries `FxTwitter → VxTwitter → X Syndication`; Threads reads embedded page data with an Open
Graph fallback; Xiaohongshu reads the note page payload. If a source is unavailable, Keptra tries the next one.
Paste multiple links for a batch import; Keptra does not crawl entire timelines.

| Post type | What Keptra saves |
| --- | --- |
| Video | X uses yt-dlp with ffmpeg merging and a direct MP4 fallback. Threads and Xiaohongshu download the best available MP4 directly. |
| Images | Up to 20 original images per post, including Threads carousels and Xiaohongshu image notes |
| Mixed media | Both images and video |
| Text only | The post text and metadata |

If a post requires a login or session — restricted X posts, or Xiaohongshu notes that are not publicly readable —
place a Netscape-format cookie file at `config/cookies.txt` (`/etc/keptra/cookies.txt` inside Docker). Check
**Settings → Downloads** for its status. Some Xiaohongshu notes need the `xsec_token` carried by a share link.
Upstream changes can still make downloads fail; see **Jobs** for details.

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

## 🧩 Browser extension and mobile app

- **Chrome or Edge** — Download **Keptra Saver** from **Settings → Browser Extension** and extract the ZIP.
  Enable developer mode at `chrome://extensions` or `edge://extensions`, then select **Load unpacked**.
  Enter the server URL and API token in the extension. On X and Threads, click the K icon on a post to queue it;
  on X, Threads, and Xiaohongshu pages you can also use the popup or right-click **Save to Keptra**. Refresh
  open tabs once after installing or updating the extension. See the [extension guide](extension/README.txt).
- **iOS** — Install [TestFlight from the App Store](https://apps.apple.com/app/testflight/id899247664),
  then [join the Keptra beta](https://testflight.apple.com/join/RHzSYzmf) on your device.
- **Android** — Download the APK and its `.sha256` checksum from
  [GitHub Releases](https://github.com/helson-lin/Keptra/releases). The APK includes no server URL or token.
- **Development** — Run the [Expo client](mobile/README.md) on iOS or Android.

To connect the mobile app, enter your server address or scan the QR code in **Settings → Tunnel & Mobile Pairing**.
Add an API token to submit X, Threads, or Xiaohongshu links or access a protected gallery. Keep pairing codes that
contain a token private.

The mobile client supports pinch/double-tap image zoom, swipe-down to close, and automatic switching between
LAN/Tailscale and tunnel routes when the network changes. It also supports Shortcuts auto-import for X, Threads,
and Xiaohongshu links via `keptra://ingest` (clipboard), `keptra://ingest?text=<encoded>`,
`keptra://x-callback-url/ingest?text=...`, or silent `POST /api/download` with Bearer auth and
`{"text": "<share text>"}`. See [mobile/README.md](mobile/README.md).

### Mobile releases and OTA updates

The Expo client uses runtime version `1.0.0` and two EAS update channels:

- `preview` — internal preview builds and local testing.
- `production` — release APK / iOS TestFlight and App Store builds.

From `mobile/`, publish an over-the-air update with `npx eas-cli update --branch preview --environment preview`
or `npx eas-cli update --branch production --environment production`. Standalone builds fetch updates on launch
(restart twice to apply a downloaded update); Expo Go does not use EAS Update, so reload from the Expo Go
developer menu. See [mobile/README.md](mobile/README.md) for details.

## 🔧 Configuration

### Environment variables

Compose reads `KEPTRA_IMAGE`, `KEPTRA_BIND_IP`, and `KEPTRA_PORT` from `.env`. Pass server variables through the
service's `environment` section or a private Compose override. Paths below are defaults when running from source.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8765` | Server port |
| `KEPTRA_DATA_DIR` | `./data` | SQLite database and media |
| `KEPTRA_CONFIG_DIR` | `./config` | Credentials, settings, rules, and cookies |
| `KEPTRA_USERNAME` | `admin` | Login name when using a password override |
| `KEPTRA_PASSWORD` | Generated on first run | Override the password stored in `auth.json` |
| `KEPTRA_API_TOKEN` | Generated on first run | Bearer token for the extension, mobile app, and scripts |
| `KEPTRA_STORAGE_CONFIG` | `$KEPTRA_CONFIG_DIR/storage.json` | Storage configuration file |
| `KEPTRA_STORAGE_BACKEND` | `local` | `local` or `r2` |
| `KEPTRA_STORAGE_ENDPOINT` | — | R2 S3 endpoint |
| `KEPTRA_STORAGE_BUCKET` | — | R2 bucket name |
| `KEPTRA_STORAGE_ACCESS_KEY_ID` | — | R2 access key ID |
| `KEPTRA_STORAGE_SECRET_ACCESS_KEY` | — | R2 secret access key |
| `KEPTRA_STORAGE_PREFIX` | `keptra` | Object key prefix |
| `VITE_PUBLIC_API_BASE_URL` | Same origin | Build-time API base for a separately hosted gallery |

### Settings (`config/settings.json`)

Use **Settings** for common options. The server reads these keys from `config/settings.json`.

| Key | Default | Effect |
| --- | --- | --- |
| `max_height` | `1080` | Maximum video height in pixels; `0` keeps original resolution |
| `concurrent_downloads` | `2` | Simultaneous downloads, from 1 to 8 |
| `auto_tag` | `true` | Tag new posts after download |
| `max_auto_tags` | `6` | Maximum number of keyword categories per post |
| `write_thumbnail` | `true` | Save a video thumbnail |
| `keep_ytdlp_json` | `true` | Retain raw yt-dlp metadata |
| `public_require_auth` | `false` | Require authentication for gallery data and media |

### Auto-tagging (`config/tag_rules.json`)

Edit rules under **Settings → Auto-Tagging**; changes apply immediately. Three signal layers are used:

1. **Category keywords** (weight 10+): 24 built-in categories such as AI, Tech, Space, Finance, Crypto, Gaming,
   Film & TV, Music, Sports, Humor, Current Events, Politics, Military, Science, Health, Food, Travel, Cars,
   Animals, Design, Tutorials, Career, Education, and Shopping.
2. **Author hashtags** (weight 5): `#hashtags` in the post text become tags directly.
3. **Language and media shape** (weight 2–3): Chinese/English, video/image/text, short/long video, and
   1080p/4K.

English keywords use word boundaries, so `ai` does not match `said`. Use **Re-tag all posts** to apply changed
rules to existing posts; manual tags are preserved.

### Local storage and Cloudflare R2

By default, files live under `data/media/` and are served from `/media/`. To use R2, copy
[the storage example](config/storage.example.json) to `config/storage.json`, restrict its permissions with
`chmod 600`, and fill in the values:

```json
{
  "backend": "r2",
  "endpoint": "https://<ACCOUNT_ID>.r2.cloudflarestorage.com",
  "bucket": "<BUCKET>",
  "access_key_id": "<KEY>",
  "secret_access_key": "<SECRET>",
  "prefix": "keptra",
  "url_ttl": 3600
}
```

Storage environment variables override the file. SQLite stores `r2://` references, and the server generates
temporary download URLs on demand. To migrate existing media, preview with `python3 migrate_r2.py`, run with
`--apply`, then verify with `--verify`. Migration keeps the original files. To roll back, preserve newer data,
stop the service, restore the pre-migration database, and set the backend to `local`. See the
[R2 migration guide (Chinese)](R2-MIGRATION.md).

### Routes and authentication

| Route | Access |
| --- | --- |
| `/` | Read-only gallery |
| `/admin` | Dashboard with sign-in |
| `/public/*`, `/media/*` | Rate-limited reads, anonymous unless `public_require_auth` is enabled |
| `/api/*` | Session cookie or `Authorization: Bearer <API_TOKEN>` |
| `/healthz` | Health probe returning `{"ok":true}` |

Browser sessions last seven days. Passwords are hashed with PBKDF2-SHA256 (260,000 iterations) and stored in
`config/auth.json`; the generated API token is stored in `config/api_token.json`. View or rotate the token under
**Settings → Browser Extension** or via `POST /api/auth/token/rotate` with a signed-in browser session. Never
commit or paste these files. Setting `KEPTRA_API_TOKEN` overrides the stored token; update the environment
variable to replace it.

To host the public gallery on another origin (for example Cloudflare Pages), build it with
`VITE_PUBLIC_API_BASE_URL=https://api.example.com`; see the [Docker deployment guide (Chinese)](DOCKER-DEPLOY.md).

## 🔐 Security, backups, and upgrades

- Browser login uses a stateless HMAC-signed cookie for seven days. `/docs` and `/openapi.json` are disabled in
  production.
- Keep `config/` private: it can contain `auth.json`, `api_token.json`, `secret.key`, `settings.json`,
  `storage.json`, `tunnel.json`, and `cookies.txt`. All are ignored by `.gitignore`; never commit or paste them
  into issues.
- Stop the service with `docker compose stop api` before copying `data/` and `config/`. Back up R2 objects
  separately. For a live SQLite snapshot:
  `sqlite3 data/keptra.db ".backup keptra-backup.db"`.
- To upgrade, change the image tag in `.env` and run
  `docker compose pull api && docker compose up -d --no-build api`. Database schema changes are applied at
  startup.
- Run one worker and one replica: the job queue, rate limiter, and SQLite writes live in one process.

## 🛠 Development

The FastAPI entry point is `app.py`. See `core/api/` for routes, `core/services/` for post logic, and `core/`
for SQLite, storage, downloading, tagging, jobs, and tunnels. The React 19, TypeScript, and Tailwind CSS web app
lives in `web/`; the extension and Expo client live in `extension/` and `mobile/`.

For frontend development, start the backend on port 8765 and run `npm --prefix web run dev` after installing
web dependencies. Vite proxies API and media requests to the backend. Run `bash build.sh` to rebuild
`web/dist/` and copy it to `static/` for FastAPI to serve.

### Tests and checks

```bash
npm --prefix web run lint
npm --prefix web test
npm --prefix web run build
python3 -m unittest discover -s tests -v
npx markdownlint-cli2 "*.md"
```

The [quality workflow](.github/workflows/ci.yml) also checks generated TypeScript API types, coverage, and the
mobile client. See [AGENTS.md](AGENTS.md) for the screenshot workflow and guidance on archived media.

### CI and releases

- [Docker image workflow](.github/workflows/docker.yml): backend tests → amd64 image build and smoke test →
  multi-arch GHCR publish (`linux/amd64`, `linux/arm64`). Pull requests test without publishing.
- [Android release workflow](.github/workflows/android-release.yml): on `v*` tags or manual runs, type-checks
  and tests the mobile client, builds a signed APK with the EAS `release` profile (`production` OTA channel),
  generates a `.sha256` checksum, and uploads both to GitHub Releases. Requires the `EXPO_TOKEN` secret.
- [iOS release workflow](.github/workflows/ios-release.yml): on `v*` tags or manual runs, builds an iOS
  production archive with EAS and submits it to App Store Connect / TestFlight. Requires `EXPO_TOKEN`, Apple
  credentials in Expo, and `ascAppId` in `mobile/eas.json` (or the `ASC_APP_ID` repository variable).

### Project structure

```text
keptra/
├── app.py                 FastAPI app entrypoint and auth middleware
├── run.sh / build.sh      Start server / build and deploy frontend
├── migrate_r2.py          Local → R2 media migration (preview / --apply / --verify)
├── core/
│   ├── api/               FastAPI routes (auth, posts, tags, jobs, settings, public, tunnel, events)
│   ├── services/          Post and domain services
│   ├── config.py          Paths and default settings
│   ├── db.py              SQLite persistence
│   ├── auth.py            Password hashing, sessions, API tokens
│   ├── storage.py         Local and R2 media storage
│   ├── downloader.py      Metadata fetching and media downloads
│   ├── tagger.py          Auto-tagging engine
│   ├── jobs.py            Background job pipeline
│   ├── tunnel.py          Cloudflare Tunnel, FRP, and mobile pairing
│   ├── events.py          SSE event bus
│   └── schemas.py         Pydantic schemas
├── web/                   Frontend (Vite + React 19 + TS + Tailwind v4)
│   ├── src/components/    UI primitives, board, auth, layout
│   ├── src/pages/         Board / tags / jobs / settings
│   └── src/public/        Public gallery (gallery / wall / search / lightbox)
├── extension/             Browser extension (Manifest V3)
├── mobile/                Expo / React Native mobile app
├── static/                Built frontend served by app.py
├── docker/entrypoint.sh   Container entrypoint
├── tests/                 Offline backend tests
├── config/                auth / token / settings / rules / storage / cookies
└── data/                  keptra.db + media/<post-id>/
```

The offline test suite lives in `tests/`; `test_r2.py` uses a fake S3 client and does not touch a real bucket.

## 🐛 Known limitations

- **No timeline crawling**: X timeline APIs require login and strict anti-bot handling, so Keptra downloads
  individual links in batches instead. Paste multiple links at once for batch import.
- **Single process**: SQLite, the in-process job queue, and in-memory rate limiting require one worker/replica.
  Do not run multiple replicas or `uvicorn --workers` greater than 1.
- **Upstream metadata changes**: platform pages and endpoints can change without notice; failed downloads are
  reported on the Jobs page.
- **Built frontend**: after changing `web/src`, rerun `bash build.sh` (or rebuild the image) or the served page
  will not change.

## 🙏 License

[PolyForm Noncommercial 1.0.0](LICENSE) © 2026 JarinHe

Free for personal and noncommercial use. Any commercial use, resale, or paid hosting without prior written
authorization from the copyright holder is prohibited.
