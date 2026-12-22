//! The arithmetic of byte ranges, for the app's `stream` files.
//!
//! Nothing here uses the rest of the app, so Kani can prove it on its own, for
//! every possible number rather than a few examples:
//! `RUSTFLAGS="--edition 2024" kani src-tauri/src/ranges.rs`
//! (.github/workflows/proofs.yml).

/// The most bytes fetched over one connection.
pub(crate) const PIECE: u64 = 1024 * 1024;

/// `start..=end`, or from `start` on, as at most `chunk` bytes.
pub(crate) fn cap_range(start: u64, end: Option<u64>, chunk: u64) -> (u64, u64) {
    let capped = start.saturating_add(chunk - 1);
    (start, end.map_or(capped, |end| end.min(capped)).max(start))
}

fn piece_end(from: u64, end: u64) -> u64 {
    end.min(from.saturating_add(PIECE - 1))
}

/// `start..=end` in pieces of at most [`PIECE`].
pub(crate) fn split_range(start: u64, end: u64) -> Vec<(u64, u64)> {
    let mut pieces = Vec::new();
    let mut from = start;
    while from <= end {
        let to = piece_end(from, end);
        pieces.push((from, to));
        if to == end {
            break; // One more could be past the largest number.
        }
        from = to + 1;
    }
    pieces
}

/// The last byte to send of a file of `total` bytes, or `None` when it has
/// nothing from `start` on.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn last_byte(start: u64, wanted: Option<u64>, total: u64) -> Option<u64> {
    let end = total.checked_sub(1)?;
    (start <= end).then(|| wanted.map_or(end, |wanted| wanted.min(end)))
}

/// Sending `at..=end` as it arrives: how many of the `got` bytes to send, and
/// the byte to ask for next, or `None` when that was the last one.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn send_next(at: u64, end: u64, got: u64) -> (u64, Option<u64>) {
    let left = end - at; // After this byte.
    if got > left { (left + 1, None) } else { (got, Some(at + got)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_a_range_without_gaps() {
        assert_eq!(split_range(0, 0), [(0, 0)]);
        assert_eq!(split_range(5, PIECE + 5), [(5, PIECE + 4), (PIECE + 5, PIECE + 5)]);
        assert!(split_range(1, 0).is_empty());
    }

    /// This never ended: the byte after the last one started again at 0.
    #[test]
    fn stops_at_the_largest_number() {
        assert_eq!(split_range(u64::MAX, u64::MAX), [(u64::MAX, u64::MAX)]);
        assert_eq!(cap_range(u64::MAX, None, 4), (u64::MAX, u64::MAX));
    }
}

#[cfg(kani)]
mod proofs {
    use super::*;

    #[kani::proof]
    fn a_capped_range_keeps_its_start_and_fits() {
        let (start, end, chunk): (u64, Option<u64>, u64) = (kani::any(), kani::any(), kani::any());
        kani::assume(chunk >= 1);
        let (from, to) = cap_range(start, end, chunk);
        assert!(from == start && from <= to && to - from < chunk);
    }

    /// Each piece is in the range and not too long, and the next one starts
    /// right after it: so the pieces cover the range, and they end.
    #[kani::proof]
    fn every_piece_moves_on() {
        let (from, end): (u64, u64) = (kani::any(), kani::any());
        kani::assume(from <= end);
        let to = piece_end(from, end);
        assert!(from <= to && to <= end && to - from < PIECE);
        if to != end {
            assert!(to - from == PIECE - 1 && to < u64::MAX);
        }
    }

    /// The whole loop, anywhere among the numbers, up to three pieces.
    #[kani::proof]
    #[kani::unwind(5)]
    fn the_pieces_are_the_range() {
        let (start, end): (u64, u64) = (kani::any(), kani::any());
        kani::assume(start <= end && end - start < 3 * PIECE);
        let pieces = split_range(start, end);
        assert!(pieces[0].0 == start && pieces[pieces.len() - 1].1 == end);
        let mut at = 1;
        while at < pieces.len() {
            assert!(pieces[at - 1].1 + 1 == pieces[at].0);
            at += 1;
        }
    }

    /// One step of sending a file: it sends something, never past the end, and
    /// goes on right after what it sent. So every byte is sent once, in order,
    /// and exactly as many as the answer's Content-Length says.
    #[kani::proof]
    fn every_byte_is_sent_once() {
        let (at, end, got): (u64, u64, u64) = (kani::any(), kani::any(), kani::any());
        kani::assume(at <= end && end < u64::MAX && got >= 1);
        let (sent, next) = send_next(at, end, got);
        assert!(sent >= 1 && sent <= got && sent - 1 <= end - at);
        match next {
            Some(next) => assert!(next == at + sent && next <= end),
            None => assert!(at + (sent - 1) == end),
        }
    }

    #[kani::proof]
    fn never_sends_past_the_file_or_the_range() {
        let (start, wanted, total): (u64, Option<u64>, u64) = (kani::any(), kani::any(), kani::any());
        kani::assume(wanted.is_none_or(|wanted| wanted >= start));
        match last_byte(start, wanted, total) {
            None => assert!(start >= total),
            Some(end) => assert!(start <= end && end < total && (end == total - 1 || Some(end) == wanted)),
        }
    }
}
