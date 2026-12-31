# Keptra Desktop (Tauri v2)

Lightweight native desktop wrapper around the existing Keptra web frontend
(`web/dist`), adding remote server connection, system tray quick-ingest, and a
global toggle shortcut (`CmdOrCtrl+Shift+K`).

## Prerequisites

- **Node.js 20+** and `npm`
- **Rust toolchain** (`rustup`, `rustc`, `cargo`)
- **Platform WebView & build tools**:
  - **Windows**: WebView2 Runtime (pre-installed on Windows 10/11) + Visual
    Studio Build Tools (C++ workload)
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Linux**: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`,
    `patchelf`

## Development

1. Start your Keptra backend (local `8765`, NAS, VPS, or Cloudflare Tunnel).
2. Install dependencies:

```bash
npm --prefix web install
npm --prefix desktop install
```

1. Run the Vite dev server and Tauri desktop shell:

```bash
npm --prefix web run dev
npm --prefix desktop run dev
```

## Production Build

Build `web/dist` first, then package the native installer:

```bash
npm --prefix web run build
npm --prefix desktop run build
```

To verify Rust compilation without bundling:

```bash
cargo check --manifest-path desktop/src-tauri/Cargo.toml
cargo test --manifest-path desktop/src-tauri/Cargo.toml
```

## Connecting to a Remote Keptra Server

On first launch in desktop mode, enter:

- **Server URL**: e.g. `http://127.0.0.1:8765`, `http://nas:8765`, or
  `https://keptra.example.com`
- **API Token**: obtain from Keptra Settings / `/api/auth/token` (sent via
  `Authorization: Bearer <token>`)

The connection is persisted in desktop local storage and restored automatically
on restart.

## Desktop Features

- **System Tray**:
  - *Show Keptra* — restores and focuses the main window
  - *Quick Ingest Clipboard URL* — validates an X / Twitter / Threads /
    Xiaohongshu link from the clipboard and dispatches it to Keptra's
    `/api/download` queue
  - *Quit* — exits the desktop app
- **Global Shortcut**: `CmdOrCtrl+Shift+K` toggles the Keptra window
  (non-fatal if already claimed by another app)
