//! While the app is minimized, Windows' WebView2 is asked to give back what
//! memory it can (its caches, pages nobody looks at). The page keeps running,
//! and the full speed is asked for again the moment the window is back.
//!
//! Not while something is heard: bringing memory back could make it stutter.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, Window, WindowEvent};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Controller, ICoreWebView2_19, ICoreWebView2_8, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};
use windows_core::{Interface, Result, BOOL};

/// Whether the window was minimized at the last event.
static MINIMIZED: AtomicBool = AtomicBool::new(false);

/// Follows the main window; the others are small, or close by themselves.
pub fn follow(window: &Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    let minimized = match event {
        // Minimizing and coming back are both a change of size.
        WindowEvent::Resized(_) => window.is_minimized().unwrap_or(false),
        WindowEvent::Focused(true) => false,
        _ => return,
    };
    if MINIMIZED.swap(minimized, Ordering::Relaxed) == minimized {
        return;
    }
    if let Some(main) = window.app_handle().get_webview_window("main") {
        let _ = main.with_webview(move |webview| {
            // Before WebView2 1.0.1823 there is no such setting: nothing changes.
            let _ = rest(&webview.controller(), minimized);
        });
    }
}

fn rest(controller: &ICoreWebView2Controller, minimized: bool) -> Result<()> {
    // SAFETY: called on the thread that owns the webview, with a valid out-pointer.
    unsafe {
        let webview = controller.CoreWebView2()?;
        let mut heard = BOOL::default();
        if minimized {
            webview.cast::<ICoreWebView2_8>()?.IsDocumentPlayingAudio(&mut heard)?;
        }
        let level = if minimized && !heard.as_bool() {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        webview.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(level)
    }
}
