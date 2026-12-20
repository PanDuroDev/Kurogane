//! Linux desktop integration.
//!
//! Docks find a window's icon through a desktop entry whose
//! `StartupWMClass` matches the window. Registering kurogane:// links writes
//! such an entry (`kurogane-app-handler.desktop`) without an icon, and a dock
//! that picks it shows a blank icon for the app. An AppImage has no other entry
//! at all. So the app keeps its icon in the user's icon folder and names it in
//! that entry.
use std::path::Path;

/// Set this to anything to keep the app on Wayland itself.
pub const WAYLAND_OPT_IN: &str = "KUROGANE_WAYLAND";

/// Wayland lets no app place its own windows or keep one above the rest, so
/// the music island opened wherever the desktop put it, in the middle and
/// under other windows. Through XWayland (X11 inside the Wayland session,
/// there on every mainstream desktop) it goes to the top centre and stays in
/// front. Call first thing, before GTK starts; GDK_BACKEND or
/// KUROGANE_WAYLAND already set leaves the choice to the person.
///
/// Not where XWayland would blur the whole app: GNOME with fractional
/// scaling stretches X11 windows unless its own fix for them is on. There
/// the app stays sharp on Wayland and the island goes where GNOME puts it.
pub fn prefer_xwayland() {
    if wants_xwayland(|key| std::env::var(key).ok()) && !xwayland_blurs() {
        // SAFETY: called at the very start of run(), before any thread exists.
        unsafe { std::env::set_var("GDK_BACKEND", "x11") };
    }
}

fn xwayland_blurs() -> bool {
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    if !desktop.to_ascii_uppercase().contains("GNOME") {
        return false;
    }
    let features = std::process::Command::new("gsettings")
        .args(["get", "org.gnome.mutter", "experimental-features"])
        .output()
        .ok()
        .filter(|answer| answer.status.success())
        .map(|answer| String::from_utf8_lossy(&answer.stdout).into_owned())
        .unwrap_or_default();
    gnome_blurs_x11(&features)
}

/// GNOME's mutter features: fractional scaling on, and the fix that renders
/// X11 apps at the screen's own scale (GNOME 47 and later) off.
fn gnome_blurs_x11(features: &str) -> bool {
    features.contains("scale-monitor-framebuffer") && !features.contains("xwayland-native-scaling")
}

fn wants_xwayland(get: impl Fn(&str) -> Option<String>) -> bool {
    let set = |key: &str| get(key).is_some_and(|value| !value.trim().is_empty());
    let wayland = get("XDG_SESSION_TYPE").is_some_and(|kind| kind.eq_ignore_ascii_case("wayland")) || set("WAYLAND_DISPLAY");
    wayland && set("DISPLAY") && !set("GDK_BACKEND") && !set(WAYLAND_OPT_IN)
}

/// WebKitGTK's DMA-BUF renderer opens a blank white window, or a very slow
/// one, on NVIDIA's own driver. Turning it off there costs little. Call
/// first thing, before GTK starts; a value already set is left alone.
pub fn avoid_blank_window_on_nvidia() {
    let nvidia = Path::new("/proc/driver/nvidia/version").exists() || Path::new("/sys/module/nvidia").exists();
    if wants_dmabuf_off(nvidia, |key| std::env::var(key).ok()) {
        // SAFETY: called at the very start of run(), before any thread exists.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
}

fn wants_dmabuf_off(nvidia: bool, get: impl Fn(&str) -> Option<String>) -> bool {
    nvidia && get("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
}

const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

/// Call after the links are registered, so the entry exists.
pub fn give_entry_an_icon(data_dir: &Path) {
    let Ok(exe) = tauri::utils::platform::current_exe() else { return };
    let Some(bin) = exe.file_name().map(|name| name.to_string_lossy().into_owned()) else { return };

    let icons = data_dir.join("icons").join("hicolor").join("256x256").join("apps");
    let icon = icons.join(format!("{bin}.png"));
    if std::fs::read(&icon).ok().as_deref() != Some(ICON)
        && (std::fs::create_dir_all(&icons).is_err() || std::fs::write(&icon, ICON).is_err())
    {
        return;
    }

    let entry = data_dir.join("applications").join(format!("{bin}-handler.desktop"));
    let Ok(text) = std::fs::read_to_string(&entry) else { return };
    if let Some(next) = with_icon(&text, &bin) {
        if let Err(error) = std::fs::write(&entry, next) {
            eprintln!("Unable to add the icon to {}: {error}", entry.display());
        }
    }
}

/// The entry with `Icon` and `StartupWMClass` added where they are missing, or
/// None when it has both. Values already there are left as they are.
fn with_icon(text: &str, bin: &str) -> Option<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut insert_at = None;
    let mut in_entry = false;
    let (mut has_icon, mut has_class) = (false, false);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            if in_entry && insert_at.is_none() {
                insert_at = Some(lines.len());
            }
            in_entry = trimmed == "[Desktop Entry]";
        } else if in_entry {
            let key = trimmed.split('=').next().unwrap_or("").trim();
            has_icon |= key == "Icon";
            has_class |= key == "StartupWMClass";
        }
        lines.push(line.to_owned());
    }
    if has_icon && has_class {
        return None;
    }
    let at = match insert_at {
        Some(at) => at,
        None if in_entry => lines.len(),
        None => return None,
    };
    let mut added = Vec::new();
    if !has_icon {
        added.push(format!("Icon={bin}"));
    }
    if !has_class {
        added.push(format!("StartupWMClass={bin}"));
    }
    lines.splice(at..at, added);
    let mut text = lines.join("\n");
    text.push('\n');
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::{gnome_blurs_x11, wants_dmabuf_off, wants_xwayland, with_icon};

    #[test]
    fn stays_on_wayland_only_where_gnome_would_blur_x11() {
        assert!(gnome_blurs_x11("['scale-monitor-framebuffer']"));
        assert!(!gnome_blurs_x11("['scale-monitor-framebuffer', 'xwayland-native-scaling']"));
        assert!(!gnome_blurs_x11("@as []"));
        assert!(!gnome_blurs_x11(""));
    }

    #[test]
    fn turns_dmabuf_off_only_on_nvidia_and_only_if_unset() {
        assert!(wants_dmabuf_off(true, |_| None));
        assert!(!wants_dmabuf_off(false, |_| None));
        assert!(!wants_dmabuf_off(true, |_| Some("0".to_owned())));
    }

    fn session<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |key| pairs.iter().find(|(k, _)| *k == key).map(|(_, v)| v.to_string())
    }

    #[test]
    fn uses_xwayland_in_a_wayland_session_that_has_it() {
        assert!(wants_xwayland(session(&[("XDG_SESSION_TYPE", "wayland"), ("WAYLAND_DISPLAY", "wayland-0"), ("DISPLAY", ":0")])));
    }

    #[test]
    fn leaves_x11_sessions_and_wayland_without_xwayland_alone() {
        assert!(!wants_xwayland(session(&[("XDG_SESSION_TYPE", "x11"), ("DISPLAY", ":0")])));
        assert!(!wants_xwayland(session(&[("XDG_SESSION_TYPE", "wayland"), ("WAYLAND_DISPLAY", "wayland-0")])));
    }

    #[test]
    fn respects_a_choice_already_made() {
        let base = [("WAYLAND_DISPLAY", "wayland-0"), ("DISPLAY", ":0")];
        assert!(!wants_xwayland(session(&[base[0], base[1], ("GDK_BACKEND", "wayland")])));
        assert!(!wants_xwayland(session(&[base[0], base[1], ("KUROGANE_WAYLAND", "1")])));
    }

    const HANDLER: &str = "[Desktop Entry]\nType=Application\nName=Kurogane\nExec=\"/usr/bin/kurogane-app\" %u\nTerminal=false\nMimeType=x-scheme-handler/kurogane;\nNoDisplay=true\n";

    #[test]
    fn adds_the_icon_and_window_class_to_the_link_entry() {
        let next = with_icon(HANDLER, "kurogane-app").unwrap();
        assert!(next.ends_with("NoDisplay=true\nIcon=kurogane-app\nStartupWMClass=kurogane-app\n"));
        assert!(next.starts_with(HANDLER));
    }

    #[test]
    fn leaves_an_entry_that_already_has_both() {
        let done = with_icon(HANDLER, "kurogane-app").unwrap();
        assert_eq!(with_icon(&done, "kurogane-app"), None);
    }

    #[test]
    fn keeps_a_value_someone_chose_and_adds_only_what_is_missing() {
        let custom = "[Desktop Entry]\nName=Kurogane\nIcon=/home/me/k.png\n\n[Desktop Action New]\nName=New\n";
        let next = with_icon(custom, "kurogane-app").unwrap();
        assert_eq!(next, "[Desktop Entry]\nName=Kurogane\nIcon=/home/me/k.png\n\nStartupWMClass=kurogane-app\n[Desktop Action New]\nName=New\n");
    }

    #[test]
    fn ignores_a_file_that_is_not_a_desktop_entry() {
        assert_eq!(with_icon("[Other]\nName=x\n", "kurogane-app"), None);
    }
}
