//! The desktop "Dynamic Island": a small glass pill at the top centre of the
//! screen that shows the song while the app is in the background, and opens
//! to the controls when hovered.
//!
//! Rust owns the window. Managing it from the page through Tauri's window and
//! event commands hung on Windows (once a second window existed, every
//! window and event call from the page stopped answering), so the page only
//! calls the commands below: the main window says what to show, the island
//! window asks for it, and the island's buttons come back to the main window
//! as an event sent from here.
//!
//! On Windows the window is transparent and keeps one size: the page grows
//! the pill inside it with an animation, as macOS does, instead of the window
//! jumping between sizes. Clicks pass through the transparent part: a loop
//! here follows the pointer and lets the window take the mouse only while the
//! pointer is over the pill. Elsewhere, without transparency, the window is
//! the pill and takes its size.
//!
//! The desktop shows blurred behind the pill (Windows 11, island_glass.rs).
//!
//! While another app is in front on its screen (Windows), a game or any
//! other window, the pill rises
//! until only its lower edge shows, and drops back when the pointer touches
//! that edge. The loop that follows the pointer also checks for such an app.
//!
//! Phones have no island (the system's own player shows the song): there
//! the commands do nothing, and the window code isn't built.

use serde_json::Value;
use std::sync::Mutex;
#[cfg(desktop)]
use std::time::Duration;
use tauri::AppHandle;
#[cfg(desktop)]
use tauri::{Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "music-island";
#[cfg(desktop)]
const COMMAND_EVENT: &str = "music-island-command";
/// The pill at rest and open, in logical pixels (island.css matches these).
#[cfg(desktop)]
const COMPACT: (f64, f64) = (230.0, 32.0);
#[cfg(desktop)]
const EXPANDED: (f64, f64) = (360.0, 150.0);
/// The transparent window holding the pill, with room for its spring and for
/// its shadow to fade out entirely (the window's edge would cut it).
#[cfg(desktop)]
const FRAME: (f64, f64) = (460.0, 208.0);
/// The gap above the pill. On Windows it is inside the window, which starts
/// at the screen's edge: with the pill against the window's own top edge, its
/// outline and round corners lost their first rows of pixels.
#[cfg(desktop)]
const TOP: f64 = 8.0;
#[cfg(desktop)]
const TRANSPARENT: bool = cfg!(target_os = "windows");
#[cfg(desktop)]
const FOLLOW_EVERY: Duration = Duration::from_millis(33);
/// How much of the pill stays on screen while it is tucked away above another app
/// (island.css matches this).
#[cfg(desktop)]
const PEEK: f64 = 12.0;
/// How long a transparent window stays after the island is no longer wanted:
/// the page plays the pill's way out (MusicIsland.tsx), also when it only
/// hears of it at its next regular question.
#[cfg(desktop)]
const LEAVE: Duration = Duration::from_millis(1200);
/// How long a hidden island's window waits to be wanted again before it closes.
/// Its page takes some 70 MB; opening it anew takes a moment.
#[cfg(desktop)]
const REST: Duration = Duration::from_secs(120);
/// Checks of the pointer (about three seconds) in which a pill that has just
/// arrived still shows its song (GREET_MS in MusicIsland.tsx) before it tucks away.
#[cfg(desktop)]
const GREETING: u32 = 90;
/// Checks which app is in front every this many pointer checks (about a second).
#[cfg(desktop)]
const FRONT_APP_EVERY: u32 = 30;

#[derive(Default)]
#[cfg_attr(mobile, allow(dead_code))]
struct Island {
    /// What the island shows; `None` while nothing plays.
    state: Option<Value>,
    shown: bool,
    /// How many times it was shown, so an earlier leaving can't hide a later pill.
    turn: u32,
    expanded: bool,
    /// Whether the pointer loop is running.
    following: bool,
    /// Another app is in front on the island's screen, so the pill tucks away.
    tucked: bool,
    /// The pointer brought a tucked pill back down.
    peeking: bool,
    /// The window is on its way out; the next pill needs a new one.
    closing: bool,
}

static ISLAND: Mutex<Island> = Mutex::new(Island {
    state: None,
    shown: false,
    turn: 0,
    expanded: false,
    following: false,
    tucked: false,
    peeking: false,
    closing: false,
});

fn lock() -> std::sync::MutexGuard<'static, Island> {
    ISLAND.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The window's size for a pill that is open or not.
#[cfg(desktop)]
fn window_size(expanded: bool) -> (f64, f64) {
    if TRANSPARENT {
        FRAME
    } else if expanded {
        EXPANDED
    } else {
        COMPACT
    }
}

#[cfg(desktop)]
fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        return Ok(window);
    }
    let (width, height) = window_size(false);
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("island.html".into()))
        .title("Kurogane Now Playing")
        .inner_size(width, height)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .focusable(false)
        // Created visible: WebView2 doesn't start pages in windows created
        // hidden reliably (Tauri issue #15652). It is hidden right after.
        // Not on Linux: hiding a window the desktop has only just been given
        // loses its place and its being kept above the others.
        .visible(cfg!(not(target_os = "linux")));
    // Linux: the window is the pill's size (TRANSPARENT is Windows only), but
    // its corners must be see-through, or the round pill sits on a black
    // rectangle. macOS needs a private API for this and stays black.
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    let builder = builder.transparent(true);
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    let builder = builder.background_color(tauri::window::Color(0, 0, 0, 255));
    let window = builder.build().map_err(|error| error.to_string())?;
    if TRANSPARENT {
        let _ = window.set_ignore_cursor_events(true);
    }
    let _ = window.hide();
    #[cfg(target_os = "windows")]
    super::island_glass::attach(&window);
    Ok(window)
}

/// GTK makes a window that can't be resized at least 200 pixels high unless a
/// size is asked for by name. The pill's window was that high, and took the
/// clicks meant for whatever was below the pill.
#[cfg(target_os = "linux")]
fn ask_gtk_for(window: &WebviewWindow, width: i32, height: i32) {
    use gtk::prelude::WidgetExt;
    let island = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(window) = island.gtk_window() {
            window.set_size_request(width, height);
        }
    });
}

/// Top centre of the screen the app is on.
#[cfg(desktop)]
fn place(app: &AppHandle, window: &WebviewWindow, expanded: bool) {
    let (width, height) = window_size(expanded);
    #[cfg(target_os = "linux")]
    ask_gtk_for(window, width as i32, height as i32);
    let _ = window.set_size(LogicalSize::new(width, height));
    let monitor = app
        .get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        let scale = monitor.scale_factor();
        let x = crate::island_place::centred(monitor.position().x, monitor.size().width, width, scale);
        let gap = if TRANSPARENT { 0.0 } else { TOP };
        let y = monitor.position().y + (gap * scale).round() as i32;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

/// Where the pill is: resting or open below the screen's edge, or tucked
/// above it with only its lower edge showing.
#[cfg(desktop)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PillPlace {
    Resting,
    Open,
    Tucked,
    /// Brought down from tucked: it answers from the screen's edge, where
    /// the pointer came from, so moving down onto it doesn't lose it.
    Peeking { open: bool },
}

#[cfg(desktop)]
fn pill_place(island: &Island) -> PillPlace {
    match (island.tucked, island.peeking, island.expanded) {
        (true, false, _) => PillPlace::Tucked,
        (true, true, open) => PillPlace::Peeking { open },
        (false, _, true) => PillPlace::Open,
        (false, _, false) => PillPlace::Resting,
    }
}

/// Whether a point (physical, on screen) is over the pill: centred in the
/// window, TOP below its upper edge, at rest or open; tucked, the strip that
/// shows at the screen's edge. A little slack keeps an open pill from
/// closing at its very edge.
#[cfg(desktop)]
pub(crate) fn over_pill(window: (f64, f64), scale: f64, place: PillPlace, point: (f64, f64)) -> bool {
    let expanded = matches!(place, PillPlace::Open | PillPlace::Peeking { open: true });
    let (width, height) = if expanded { EXPANDED } else { COMPACT };
    let slack = if expanded { 6.0 } else { 2.0 };
    let half = (width / 2.0 + slack) * scale;
    let centre = window.0 + FRAME.0 * scale / 2.0;
    let top = window.1 + TOP * scale;
    let (x, y) = point;
    let across = (centre - half..=centre + half).contains(&x);
    match place {
        PillPlace::Tucked => across && (window.1..=window.1 + (PEEK + slack) * scale).contains(&y),
        PillPlace::Peeking { .. } => across && (window.1..=top + (height + slack) * scale).contains(&y),
        _ => across && (top - slack * scale..=top + (height + slack) * scale).contains(&y),
    }
}

/// Windows' own passing surfaces: the taskbar, Start, search, the tray's
/// overflow and the app switcher. Opening one says nothing about what is in
/// front, so the island stays as it was instead of jumping down and back up.
#[cfg(any(target_os = "windows", all(test, desktop)))]
pub(crate) fn is_passing_shell_surface(class: &str) -> bool {
    matches!(
        class,
        "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "TopLevelWindowForOverflowXamlIsland"
            | "Windows.UI.Core.CoreWindow"
            | "XamlExplorerHostIslandWindow"
            | "MultitaskingViewFrame"
            | "TaskListThumbnailWnd"
            | "ForegroundStaging"
    )
}

/// Whether another app is in front on the screen that holds `point`
/// (physical): any window of another program, a game in exclusive full
/// screen included. The desktop counts as nothing in front; this app's own
/// windows never count (the island hides while the app is in front anyway).
/// `None` while Windows' own taskbar, Start or switcher has the focus: the
/// island keeps its place until an app comes forward.
#[cfg(target_os = "windows")]
fn other_app_in_front(point: (i32, i32)) -> Option<bool> {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::Graphics::Gdi::{MonitorFromPoint, MonitorFromWindow, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowThreadProcessId, IsIconic,
        IsWindowVisible,
    };

    // SAFETY: plain Win32 queries with valid out-pointers; no handle is kept.
    unsafe {
        let mut state = 0;
        if SHQueryUserNotificationState(&mut state) == 0 && state == QUNS_RUNNING_D3D_FULL_SCREEN {
            return Some(true);
        }
        let window = GetForegroundWindow();
        if window.is_null() {
            return None; // Between two windows, while the focus moves.
        }
        if window == GetDesktopWindow() || window == GetShellWindow() {
            return Some(false);
        }
        let mut process = 0u32;
        GetWindowThreadProcessId(window, &mut process);
        if process == std::process::id() {
            return Some(false);
        }
        let mut class = [0u16; 64];
        let length = GetClassNameW(window, class.as_mut_ptr(), class.len() as i32).max(0) as usize;
        let class = String::from_utf16_lossy(&class[..length]);
        if class == "WorkerW" || class == "Progman" {
            return Some(false); // The desktop.
        }
        if is_passing_shell_surface(&class) {
            return None;
        }
        if IsWindowVisible(window) == 0 || IsIconic(window) != 0 {
            return Some(false);
        }
        // An app on another monitor leaves this island alone.
        let here = MonitorFromPoint(POINT { x: point.0, y: point.1 }, MONITOR_DEFAULTTONEAREST);
        Some(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) == here)
    }
}

#[cfg(all(desktop, not(target_os = "windows")))]
fn other_app_in_front(_point: (i32, i32)) -> Option<bool> {
    Some(false)
}

/// While the island is shown, lets the window take the mouse only over the pill.
#[cfg(desktop)]
fn follow_pointer(app: AppHandle) {
    {
        let mut island = lock();
        if island.following || !TRANSPARENT {
            return;
        }
        island.following = true;
    }
    tauri::async_runtime::spawn(async move {
        let mut taking = false;
        let mut ticks = 0u32;
        loop {
            tokio::time::sleep(FOLLOW_EVERY).await;
            // Read and given up together, so a pill shown right after starts its own loop.
            let (shown, place) = {
                let mut island = lock();
                island.following = island.shown;
                (island.shown, pill_place(&island))
            };
            let window = app.get_webview_window(LABEL);
            if !shown {
                if let Some(window) = window {
                    let _ = window.set_ignore_cursor_events(true);
                }
                return;
            }
            let Some(window) = window else { break };
            let (Ok(pointer), Ok(origin), Ok(scale)) =
                (app.cursor_position(), window.outer_position(), window.scale_factor())
            else {
                continue;
            };
            ticks = ticks.wrapping_add(1);
            if ticks % FRONT_APP_EVERY == 1 {
                #[cfg(target_os = "windows")]
                super::island_glass::check_effects(&app);
                // The island's own centre names its screen.
                let centre = (origin.x + (FRAME.0 * scale / 2.0) as i32, origin.y + (TOP * scale) as i32);
                if let Some(front) = other_app_in_front(centre) {
                    let mut island = lock();
                    if island.tucked != front {
                        island.tucked = front;
                        // The page says when it goes up ("unpeek").
                        island.peeking = front && ticks < GREETING;
                        island.expanded = false;
                    }
                }
            }
            let over = over_pill((origin.x as f64, origin.y as f64), scale, place, (pointer.x, pointer.y));
            if over != taking {
                taking = over;
                let _ = window.set_ignore_cursor_events(!over);
            }
        }
        lock().following = false;
    });
}

/// Has the page ask for the song now instead of at its next regular question.
#[cfg(desktop)]
fn ask_now(window: &WebviewWindow) {
    let _ = window.eval("window.islandAsk?.()");
}

/// Hides the window; a transparent one once the page has played the pill's
/// way out, and closes it when it isn't wanted again for a while.
#[cfg(desktop)]
fn leave(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else { return };
    if !TRANSPARENT {
        let _ = window.hide();
        return;
    }
    ask_now(&window);
    let turn = lock().turn;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LEAVE).await;
        let gone = {
            let island = lock();
            !island.shown && island.turn == turn
        };
        if !gone {
            return;
        }
        let _ = window.hide();
        tokio::time::sleep(REST).await;
        let unwanted = {
            let mut island = lock();
            let unwanted = !island.shown && island.turn == turn;
            island.closing |= unwanted;
            unwanted
        };
        if unwanted {
            #[cfg(target_os = "windows")]
            super::island_glass::detach(&window);
            let _ = window.destroy();
        }
    });
}

/// Waits for a window that is closing to be gone, so the next pill doesn't
/// take it for its own.
#[cfg(desktop)]
async fn wait_until_closed(app: &AppHandle) {
    if !lock().closing {
        return;
    }
    for _ in 0..100 {
        if app.get_webview_window(LABEL).is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    lock().closing = false;
}

/// From the main window: what to show, and whether the island is wanted.
#[cfg(desktop)]
#[tauri::command]
pub async fn music_island_set(app: AppHandle, state: Option<Value>, show: bool) -> Result<(), String> {
    let was_shown = {
        let mut island = lock();
        island.state = state;
        let was = island.shown;
        island.shown = show;
        if show && !was {
            island.turn = island.turn.wrapping_add(1);
            island.expanded = false;
            // It arrives in full, also over another app.
            island.peeking = island.tucked;
        }
        was
    };
    if show && !was_shown {
        wait_until_closed(&app).await;
        let window = window(&app)?;
        place(&app, &window, false);
        // A hidden X11 window forgets both.
        #[cfg(target_os = "linux")]
        {
            let _ = window.set_always_on_top(true);
            let _ = window.set_visible_on_all_workspaces(true);
        }
        window.show().map_err(|error| error.to_string())?;
        ask_now(&window);
        follow_pointer(app.clone());
    } else if !show && was_shown {
        leave(&app);
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub async fn music_island_set(_app: AppHandle, _state: Option<Value>, _show: bool) -> Result<(), String> {
    Ok(())
}

/// From the island window: what to show now, whether it is wanted at all
/// (if not, it plays its way out), whether to tuck away because
/// another app is in front, and whether the desktop is blurred behind the pill.
#[tauri::command]
pub fn music_island_state() -> Option<Value> {
    let island = lock();
    let mut state = island.state.clone()?;
    if let Some(fields) = state.as_object_mut() {
        fields.insert("shown".into(), Value::Bool(island.shown));
        fields.insert("tucked".into(), Value::Bool(island.tucked));
        #[cfg(target_os = "windows")]
        fields.insert("blurred".into(), Value::Bool(super::island_glass::is_on()));
    }
    Some(state)
}

/// From the island window: the pill's outlines on each frame it moves, for
/// the blur behind it.
#[cfg(target_os = "windows")]
#[tauri::command]
pub fn music_island_shape(app: AppHandle, outlines: super::island_glass::Outlines) {
    if let Some(window) = app.get_webview_window(LABEL) {
        super::island_glass::follow(&app, outlines, FRAME, window.scale_factor().unwrap_or(1.0));
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn music_island_shape(_outlines: Value) {}

/// From the island window: a button was used. Opening and closing the pill
/// is handled here; the rest goes to the main window, which plays the music.
#[cfg(desktop)]
#[tauri::command]
pub async fn music_island_command(app: AppHandle, command: Value) -> Result<(), String> {
    if let Some(name) = command.as_str() {
        if name == "peek" || name == "unpeek" {
            let mut island = lock();
            island.peeking = name == "peek" && island.tucked;
            if !island.peeking {
                island.expanded = false;
            }
            return Ok(());
        }
        if name == "expand" || name == "collapse" {
            let expanded = name == "expand";
            let shown = {
                let mut island = lock();
                island.expanded = expanded;
                island.shown
            };
            // A transparent window keeps its size; the page animates the pill.
            if !TRANSPARENT && shown && let Some(window) = app.get_webview_window(LABEL) {
                place(&app, &window, expanded);
            }
            return Ok(());
        }
        if name == "open" {
            // Back to the app, from here: the page's window calls are what hung.
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.unminimize();
                let _ = main.show();
                let _ = main.set_focus();
            }
        }
        if name == "dismiss" {
            lock().shown = false;
            leave(&app);
        }
    }
    app.emit_to("main", COMMAND_EVENT, command).map_err(|error| error.to_string())
}

#[cfg(mobile)]
#[tauri::command]
pub async fn music_island_command(_app: AppHandle, _command: Value) -> Result<(), String> {
    Ok(())
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn the_pill_takes_the_mouse_only_over_itself() {
        // The window at x=100 on the screen's top edge, at 1× and 2×.
        let origin = (100.0, 0.0);
        let centre = 100.0 + FRAME.0 / 2.0;
        assert!(over_pill(origin, 1.0, PillPlace::Resting, (centre, 20.0)));
        assert!(!over_pill(origin, 1.0, PillPlace::Resting, (centre, 2.0)), "above the resting pill");
        assert!(!over_pill(origin, 1.0, PillPlace::Resting, (centre, 60.0)), "below the resting pill");
        assert!(!over_pill(origin, 1.0, PillPlace::Resting, (centre + 150.0, 20.0)), "beside the resting pill");
        assert!(over_pill(origin, 1.0, PillPlace::Open, (centre + 150.0, 100.0)), "inside the open pill");
        assert!(!over_pill(origin, 1.0, PillPlace::Open, (centre, 175.0)), "below the open pill");
        let origin = (200.0, 0.0);
        let centre = 200.0 + FRAME.0;
        assert!(over_pill(origin, 2.0, PillPlace::Resting, (centre, 16.0 + 60.0)));
        assert!(!over_pill(origin, 2.0, PillPlace::Resting, (centre, 16.0 + 80.0)));
    }

    #[test]
    fn a_tucked_pill_answers_only_along_the_screen_edge() {
        let origin = (100.0, 0.0);
        let centre = 100.0 + FRAME.0 / 2.0;
        assert!(over_pill(origin, 1.0, PillPlace::Tucked, (centre, 4.0)), "the strip at the edge");
        assert!(!over_pill(origin, 1.0, PillPlace::Tucked, (centre, 20.0)), "where the resting pill would be");
        assert!(!over_pill(origin, 1.0, PillPlace::Tucked, (centre + 150.0, 4.0)), "beside the strip");
        // Brought down, it keeps answering from the edge the pointer came from.
        assert!(over_pill(origin, 1.0, PillPlace::Peeking { open: false }, (centre, 2.0)));
        assert!(over_pill(origin, 1.0, PillPlace::Peeking { open: false }, (centre, 30.0)));
        assert!(over_pill(origin, 1.0, PillPlace::Peeking { open: true }, (centre + 150.0, 100.0)));
    }

    #[test]
    fn the_taskbar_and_start_leave_the_island_as_it_was() {
        assert!(is_passing_shell_surface("Shell_TrayWnd"));
        assert!(is_passing_shell_surface("Windows.UI.Core.CoreWindow"));
        assert!(is_passing_shell_surface("XamlExplorerHostIslandWindow"));
        assert!(!is_passing_shell_surface("Chrome_WidgetWin_1"));
        assert!(!is_passing_shell_surface("SDL_app"));
    }

    #[test]
    fn the_place_follows_the_app_in_front_and_the_pointer() {
        let island = |tucked, peeking, expanded| Island { state: None, shown: true, turn: 0, expanded, following: true, tucked, peeking, closing: false };
        assert_eq!(pill_place(&island(false, false, false)), PillPlace::Resting);
        assert_eq!(pill_place(&island(false, false, true)), PillPlace::Open);
        assert_eq!(pill_place(&island(true, false, true)), PillPlace::Tucked);
        assert_eq!(pill_place(&island(true, true, true)), PillPlace::Peeking { open: true });
    }
}
