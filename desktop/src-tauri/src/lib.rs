//! Keptra Tauri v2 desktop runtime: system tray, clipboard quick-ingest, and global shortcut.

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const TOGGLE_SHORTCUT: &str = "CmdOrCtrl+Shift+K";
const QUICK_INGEST_EVENT: &str = "keptra:quick-ingest";

#[derive(Debug, Clone, Serialize)]
pub struct IngestClipboardResult {
    pub ok: bool,
    pub url: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopInfo {
    pub app_version: String,
    pub platform: String,
    pub shortcut: String,
}

/// Extract and validate the first supported X / Twitter / Threads / Xiaohongshu URL from text.
pub fn extract_supported_url(raw: &str) -> Option<String> {
    for token in raw.split_whitespace() {
        let candidate = token.trim_matches(|c: char| {
            matches!(
                c,
                '"' | '\'' | '<' | '>' | '(' | ')' | '[' | ']' | ',' | ';' | '!' | '，' | '。' | '！'
            )
        });
        if is_supported_post_url(candidate) {
            return Some(candidate.to_string());
        }
    }
    None
}

fn is_supported_post_url(url: &str) -> bool {
    if url.is_empty() || url.len() > 2048 || url.chars().any(|c| c.is_control()) {
        return false;
    }

    let (scheme, rest) = if let Some(r) = url.strip_prefix("https://") {
        ("https", r)
    } else if let Some(r) = url.strip_prefix("http://") {
        ("http", r)
    } else {
        return false;
    };

    let (authority, path_and_query) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => return false,
    };

    // Reject embedded credentials or ports to match backend SSRF rules.
    if authority.contains('@') || authority.contains(':') {
        return false;
    }

    let host = authority.to_ascii_lowercase();
    let path = path_and_query.split(['?', '#']).next().unwrap_or("");
    if path.contains("..") {
        return false;
    }

    // Xiaohongshu short share links allow http or https.
    if host == "xhslink.com" {
        return path.len() > 1;
    }

    // All other supported platforms require HTTPS.
    if scheme != "https" {
        return false;
    }

    match host.as_str() {
        "x.com" | "www.x.com" | "twitter.com" | "www.twitter.com" | "mobile.twitter.com" => {
            path.contains("/status/") || path.contains("/statuses/")
        }
        "threads.com" | "www.threads.com" | "threads.net" | "www.threads.net" => {
            path.contains("/post/") || path.starts_with("/t/") || path.starts_with("/share/")
        }
        "xiaohongshu.com" | "www.xiaohongshu.com" => {
            path.starts_with("/explore/") || path.starts_with("/discovery/item/")
        }
        _ => false,
    }
}

fn show_and_focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(false);
        let focused = window.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = window.hide();
        } else {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}

fn dispatch_quick_ingest(app: &AppHandle, url: &str) -> Result<(), String> {
    show_and_focus_main(app);

    let payload = serde_json::json!({ "url": url });
    let _ = app.emit(QUICK_INGEST_EVENT, &payload);

    if let Some(window) = app.get_webview_window("main") {
        let escaped_url =
            serde_json::to_string(url).map_err(|err| format!("failed to serialize url: {err}"))?;
        let script = format!(
            r#"(function(u){{if(typeof window.__keptraQuickIngest==="function"){{window.__keptraQuickIngest(u);}}else{{window.dispatchEvent(new CustomEvent("keptra:quick-ingest",{{detail:{{url:u}}}}));}}}})({escaped_url});"#
        );
        window
            .eval(&script)
            .map_err(|err| format!("failed to invoke web quick ingest: {err}"))?;
    }
    Ok(())
}

fn run_clipboard_quick_ingest(app: &AppHandle) -> IngestClipboardResult {
    let raw = match app.clipboard().read_text() {
        Ok(text) => text,
        Err(err) => {
            return IngestClipboardResult {
                ok: false,
                url: None,
                message: format!("Failed to read clipboard: {err}"),
            };
        }
    };

    let Some(url) = extract_supported_url(&raw) else {
        return IngestClipboardResult {
            ok: false,
            url: None,
            message: "Clipboard does not contain a supported X / Threads / Xiaohongshu URL."
                .to_string(),
        };
    };

    match dispatch_quick_ingest(app, &url) {
        Ok(()) => IngestClipboardResult {
            ok: true,
            url: Some(url),
            message: "Dispatched URL to Keptra ingest queue.".to_string(),
        },
        Err(err) => IngestClipboardResult {
            ok: false,
            url: Some(url),
            message: err,
        },
    }
}

#[tauri::command]
fn ingest_clipboard_url(app: AppHandle) -> IngestClipboardResult {
    run_clipboard_quick_ingest(&app)
}

#[tauri::command]
fn get_desktop_info() -> DesktopInfo {
    DesktopInfo {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        shortcut: TOGGLE_SHORTCUT.to_string(),
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Show Keptra", true, None::<&str>)?;
    let ingest_item = MenuItem::with_id(
        app,
        "quick_ingest",
        "Quick Ingest Clipboard URL",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &ingest_item, &sep, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("keptra-tray")
        .menu(&menu)
        .tooltip("Keptra")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_and_focus_main(app),
            "quick_ingest" => {
                let result = run_clipboard_quick_ingest(app);
                if !result.ok {
                    eprintln!("[keptra-desktop] quick ingest skipped: {}", result.message);
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_and_focus_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

fn setup_global_shortcut(app: &AppHandle) {
    if let Err(err) = app.global_shortcut().on_shortcut(
        TOGGLE_SHORTCUT,
        |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                toggle_main_window(app);
            }
        },
    ) {
        eprintln!(
            "[keptra-desktop] could not register global shortcut {TOGGLE_SHORTCUT} (non-fatal): {err}"
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            ingest_clipboard_url,
            get_desktop_info
        ])
        .setup(|app| {
            setup_tray(app.handle())?;
            setup_global_shortcut(app.handle());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Keptra desktop application");
}

#[cfg(test)]
mod tests {
    use super::extract_supported_url;

    #[test]
    fn accepts_supported_platform_urls() {
        assert_eq!(
            extract_supported_url("Check this https://x.com/designer/status/1234567890?s=20!").as_deref(),
            Some("https://x.com/designer/status/1234567890?s=20")
        );
        assert_eq!(
            extract_supported_url("https://twitter.com/u/statuses/987654321").as_deref(),
            Some("https://twitter.com/u/statuses/987654321")
        );
        assert_eq!(
            extract_supported_url("https://www.threads.com/@natgeo/post/C8H5FiCtESk").as_deref(),
            Some("https://www.threads.com/@natgeo/post/C8H5FiCtESk")
        );
        assert_eq!(
            extract_supported_url("https://www.threads.net/t/DhE9iJPDHcR").as_deref(),
            Some("https://www.threads.net/t/DhE9iJPDHcR")
        );
        assert_eq!(
            extract_supported_url("https://www.xiaohongshu.com/explore/6b138612000000000602463c").as_deref(),
            Some("https://www.xiaohongshu.com/explore/6b138612000000000602463c")
        );
        assert_eq!(
            extract_supported_url("http://xhslink.com/o/97LvNxmEgAw").as_deref(),
            Some("http://xhslink.com/o/97LvNxmEgAw")
        );
    }

    #[test]
    fn rejects_unsupported_and_unsafe_urls() {
        assert_eq!(extract_supported_url(""), None);
        assert_eq!(extract_supported_url("not a url at all"), None);
        assert_eq!(extract_supported_url("http://x.com/u/status/123"), None);
        assert_eq!(extract_supported_url("https://127.0.0.1/https://x.com/u/status/123"), None);
        assert_eq!(extract_supported_url("https://evilx.com/u/status/123"), None);
        assert_eq!(extract_supported_url("https://x.com:8443/u/status/123"), None);
        assert_eq!(extract_supported_url("https://user:pass@x.com/u/status/123"), None);
        assert_eq!(extract_supported_url("https://www.threads.com/@u/post/.."), None);
        assert_eq!(extract_supported_url("javascript:alert(1)"), None);
    }
}
