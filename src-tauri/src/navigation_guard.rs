// Keeps every app window on the app's own pages. Embedded players (CNo's
// Vidfast and CineSrc refuse a sandboxed iframe) could otherwise navigate the
// whole window to an outside site; the frame itself still loads normally.
// External links open in the system browser through the opener plugin.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Runtime, Url};

pub(crate) fn app_page(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "asset" | "about" => true,
        "http" | "https" => matches!(
            url.host_str(),
            Some("tauri.localhost" | "asset.localhost" | "ipc.localhost" | "localhost" | "127.0.0.1")
        ),
        _ => false,
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("navigation-guard")
        .on_navigation(|webview, url| {
            // A download window has to pass the site's browser check, which
            // reloads the page. It holds no app page and has no app commands.
            let allowed = app_page(url)
                || (url.scheme() == "https" && webview.label().starts_with(crate::episodes::WINDOW_PREFIX));
            if !allowed {
                eprintln!("Blocked a window navigation away from the app: {}", url.origin().ascii_serialization());
            }
            allowed
        })
        .build()
}

/// The same guard for WKWebView, whose navigation hook also reports iframe
/// loads without saying so: refusing there would block embedded players. Its
/// page-load hook reports the window's own page only, so a site that replaced
/// the app is sent back as soon as its page starts.
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn init_webkit<R: Runtime>() -> TauriPlugin<R> {
    use std::sync::OnceLock;
    static HOME: OnceLock<Url> = OnceLock::new();
    Builder::new("navigation-guard")
        .on_page_load(|webview, payload| {
            let url = payload.url();
            if app_page(url) {
                if url.scheme() != "about" {
                    HOME.get_or_init(|| url.clone());
                }
                return;
            }
            if webview.label().starts_with(crate::episodes::WINDOW_PREFIX) {
                return;
            }
            let Some(home) = HOME.get().cloned() else { return };
            eprintln!("Left an outside page for the app: {}", url.origin().ascii_serialization());
            // Not from inside WebKit's own callback.
            let webview = webview.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = webview.navigate(home) {
                    eprintln!("Couldn't return to the app: {error}");
                }
            });
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::app_page;
    use tauri::Url;

    #[test]
    fn only_app_pages_may_replace_the_window() {
        let url = |value: &str| Url::parse(value).unwrap();
        assert!(app_page(&url("tauri://localhost/index.html")));
        assert!(app_page(&url("http://tauri.localhost/watch/a/1")));
        assert!(app_page(&url("https://tauri.localhost/")));
        assert!(app_page(&url("http://localhost:1420/")));
        assert!(app_page(&url("about:blank")));
        assert!(!app_page(&url("https://vidfast.vc/ad-landing")));
        assert!(!app_page(&url("https://cinesrc.st/")));
        assert!(!app_page(&url("http://localhost.evil.example/")));
        assert!(!app_page(&url("javascript:alert(1)")));
    }
}
