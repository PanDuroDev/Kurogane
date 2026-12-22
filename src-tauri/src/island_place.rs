//! Where the music island goes on its screen. Kani proves it for every screen
//! and scale below (.github/workflows/proofs.yml), so nothing here uses
//! the rest of the app.

/// The left edge that puts something `width` wide (logical) in the middle of a
/// screen that starts at `left` and is `across` wide (both physical).
pub(crate) fn centred(left: i32, across: u32, width: f64, scale: f64) -> i32 {
    left + ((f64::from(across) - width * scale) / 2.0).round() as i32
}

#[cfg(test)]
mod tests {
    use super::centred;

    #[test]
    fn puts_the_pill_in_the_middle() {
        assert_eq!(centred(0, 1920, 230.0, 1.0), 845);
        assert_eq!(centred(1920, 2560, 360.0, 1.5), 1920 + 1010);
        assert_eq!(centred(-1920, 1920, 230.0, 1.0), -1075);
    }
}

#[cfg(kani)]
mod proofs {
    use super::centred;

    /// Given a screen the island fits on, it is on that screen and in its
    /// middle, to a pixel. Scales go in 120ths, the unit Wayland uses.
    fn stays_in_the_middle(width: f64) {
        let (left, across, step): (i32, u32, u16) = (kani::any(), kani::any(), kani::any());
        kani::assume((-32_768..=32_767).contains(&left) && (640..=16_384).contains(&across));
        kani::assume((120..=480).contains(&step));
        let scale = f64::from(step) / 120.0;
        let wide = width * scale;
        kani::assume(wide <= f64::from(across));
        let before = f64::from(centred(left, across, width, scale) - left);
        let after = f64::from(across) - wide - before;
        assert!(before >= 0.0 && after >= -1.0);
        assert!(before - after <= 1.0 && after - before <= 1.0);
    }

    #[kani::proof]
    fn the_resting_pill_is_centred() {
        stays_in_the_middle(230.0);
    }

    #[kani::proof]
    fn the_open_pill_is_centred() {
        stays_in_the_middle(360.0);
    }
}
