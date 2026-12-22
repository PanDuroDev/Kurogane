//! Chooses an episode's skippable parts from what the sources recorded.
//!
//! A record is timed to one upload. Another upload of the same episode can be
//! cut differently, so a record only counts when it was made for a video as
//! long as this one. The provider may also put its own logo first, which moves
//! everything after it.

use serde::Serialize;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Opening,
    Ending,
    Recap,
    Preview,
}

/// One part of an episode as a source recorded it.
#[derive(Clone, Debug)]
pub struct Record {
    pub kind: Kind,
    pub start: f64,
    /// `None`: until the video ends.
    pub end: Option<f64>,
    /// The length of the video it was timed to, when known.
    pub length: Option<f64>,
    /// An opening or ending mixed with story.
    pub mixed: bool,
    /// How many people sent it.
    pub votes: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Part {
    pub kind: Kind,
    pub start: f64,
    pub end: f64,
    /// Certain enough to be skipped without asking.
    #[serde(skip)]
    pub sure: bool,
}

/// Lengths this close are the same cut of the episode.
const SAME_CUT_S: f64 = 2.5;
/// This close to the length with the logo, the record was timed with the logo in.
const SAME_FILE_S: f64 = 1.0;
/// Cuts further apart than this are not compared at all.
const OTHER_CUT_S: f64 = 40.0;
/// Two sources further apart than this disagree.
const DISAGREE_S: f64 = 10.0;
const SHORTEST_S: f64 = 5.0;

/// How far to move a record made for a video of `recorded` seconds, or `None`
/// when it was made for another cut.
fn shift(recorded: Option<f64>, length: f64, logo: f64) -> Option<f64> {
    let recorded = recorded?;
    if logo > 0.0 && (recorded - length).abs() <= SAME_FILE_S {
        return Some(0.0);
    }
    ((recorded - (length - logo)).abs() <= SAME_CUT_S).then_some(logo)
}

fn believable(part: &Part, length: f64) -> bool {
    let long = part.end - part.start;
    match part.kind {
        Kind::Opening => (20.0..=210.0).contains(&long) && part.start <= length * 0.5,
        Kind::Recap => (10.0..=400.0).contains(&long) && part.start <= length * 0.5,
        Kind::Ending => (15.0..=240.0).contains(&long) && part.start >= length * 0.7,
        Kind::Preview => (SHORTEST_S..=120.0).contains(&long) && part.start >= length * 0.7,
    }
}

fn place(record: &Record, by: f64, length: f64) -> Option<Part> {
    // What starts with the episode starts with the logo too.
    let start = if record.start <= 1.0 { 0.0 } else { record.start + by };
    let end = record.end.map_or(length, |end| end + by).min(length);
    let part = Part { kind: record.kind, start, end, sure: false };
    believable(&part, length).then_some(part)
}

/// Records of this very cut.
fn exact(records: &[Record], kind: Kind, mixed: bool, length: f64, logo: f64) -> Option<(Part, u64)> {
    records
        .iter()
        .filter(|record| record.kind == kind && record.mixed == mixed)
        .find_map(|record| Some((place(record, shift(record.length, length, logo)?, length)?, record.votes)))
}

/// An opening that starts with the episode is in the same place in every cut.
fn from_the_top(records: &[Record], length: f64, logo: f64) -> Option<Part> {
    records
        .iter()
        .filter(|record| record.kind == Kind::Opening && !record.mixed && record.start <= 1.0)
        .filter(|record| record.length.is_none_or(|other| (other - (length - logo)).abs() <= OTHER_CUT_S))
        .find_map(|record| place(record, logo, length))
}

fn choose_kind(kind: Kind, aniskip: &[Record], introdb: &[Record], length: f64, logo: f64) -> Option<Part> {
    let first = exact(aniskip, kind, false, length, logo).map(|(part, _)| part);
    let second = exact(introdb, kind, false, length, logo);
    let chosen = match (first, second) {
        (Some(first), Some((second, votes))) => {
            let apart = (first.start - second.start).abs().max((first.end - second.end).abs());
            if apart <= DISAGREE_S {
                Some(Part { sure: true, ..first })
            } else if votes >= 2 {
                Some(Part { sure: true, ..second })
            } else {
                // Two different answers: offered, never skipped unasked.
                Some(first)
            }
        }
        (Some(first), None) => Some(Part { sure: true, ..first }),
        (None, Some((second, votes))) => Some(Part { sure: votes >= 2, ..second }),
        (None, None) => None,
    };
    chosen
        .or_else(|| (kind == Kind::Opening).then(|| from_the_top(introdb, length, logo).or_else(|| from_the_top(aniskip, length, logo)))?)
        .or_else(|| exact(aniskip, kind, true, length, logo).map(|(part, _)| part))
}

/// `part` without what `other` already covers; the longer side when it is split.
fn outside(part: Part, other: &Part) -> Option<Part> {
    if part.start >= other.end || part.end <= other.start {
        return Some(part);
    }
    let before = other.start - part.start;
    let after = part.end - other.end;
    if before.max(after) < SHORTEST_S {
        None
    } else if after >= before {
        Some(Part { start: other.end, ..part })
    } else {
        Some(Part { end: other.start, ..part })
    }
}

/// The parts of a video `length` seconds long that opens with a `logo`-second
/// logo, in order and never overlapping.
pub fn choose(aniskip: &[Record], introdb: &[Record], length: f64, logo: f64) -> Vec<Part> {
    let mut parts: Vec<Part> = Vec::new();
    for kind in [Kind::Opening, Kind::Ending, Kind::Recap, Kind::Preview] {
        let found = choose_kind(kind, aniskip, introdb, length, logo);
        if let Some(part) = parts.iter().try_fold(found, |part, other| Some(part.and_then(|part| outside(part, other)))).flatten() {
            parts.push(part);
        }
    }
    parts.sort_by(|a, b| a.start.total_cmp(&b.start));
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(kind: Kind, start: f64, end: f64, length: f64) -> Record {
        Record { kind, start, end: Some(end), length: Some(length), mixed: false, votes: 1 }
    }

    fn spans(parts: &[Part]) -> Vec<(Kind, f64, f64, bool)> {
        parts.iter().map(|part| (part.kind, part.start, part.end, part.sure)).collect()
    }

    #[test]
    fn moves_every_time_past_the_providers_logo() {
        let found = [record(Kind::Opening, 203.5, 294.0, 1435.2), record(Kind::Ending, 1244.5, 1335.0, 1435.2)];
        assert_eq!(
            spans(&choose(&found, &[], 1439.142, 4.0)),
            [(Kind::Opening, 207.5, 298.0, true), (Kind::Ending, 1248.5, 1339.0, true)]
        );
        // No logo, and times taken from the file that has it: nothing to move.
        assert_eq!(choose(&found, &[], 1435.0, 0.0)[0].start, 203.5);
        assert_eq!(choose(&[record(Kind::Opening, 207.5, 298.0, 1439.0)], &[], 1439.142, 4.0)[0].start, 207.5);
    }

    #[test]
    fn an_opening_from_the_first_second_covers_the_logo() {
        let found = [record(Kind::Opening, 0.0, 100.0, 1415.8)];
        assert_eq!(spans(&choose(&found, &[], 1419.8, 4.0)), [(Kind::Opening, 0.0, 104.0, true)]);
    }

    #[test]
    fn times_of_another_cut_are_left_out() {
        let found = [record(Kind::Opening, 140.0, 230.0, 1449.0), record(Kind::Ending, 1391.0, 1500.0, 1500.0)];
        assert!(choose(&found, &[], 1439.17, 4.0).is_empty());
        // Unless they start with the episode, which no cut changes.
        let top = [record(Kind::Opening, 0.0, 165.0, 1449.0)];
        assert_eq!(spans(&choose(&found, &top, 1439.17, 4.0)), [(Kind::Opening, 0.0, 169.0, false)]);
    }

    #[test]
    fn the_second_source_fills_what_the_first_lacks() {
        let second = [
            Record { votes: 7, ..record(Kind::Ending, 1216.0, 1306.0, 1430.0) },
            Record { end: None, ..record(Kind::Preview, 1400.0, 0.0, 1430.0) },
        ];
        assert_eq!(
            spans(&choose(&[record(Kind::Opening, 8.0, 100.0, 1431.0)], &second, 1435.0, 4.0)),
            [(Kind::Opening, 12.0, 104.0, true), (Kind::Ending, 1220.0, 1310.0, true), (Kind::Preview, 1404.0, 1435.0, false)]
        );
    }

    #[test]
    fn sources_that_disagree_are_never_skipped_unasked() {
        let first = [record(Kind::Opening, 190.0, 280.0, 1431.0)];
        let mut second = [record(Kind::Opening, 0.0, 161.0, 1431.0)];
        assert_eq!(spans(&choose(&first, &second, 1435.0, 4.0)), [(Kind::Opening, 194.0, 284.0, false)]);
        second[0].votes = 5;
        assert_eq!(spans(&choose(&first, &second, 1435.0, 4.0)), [(Kind::Opening, 0.0, 165.0, true)]);
    }

    #[test]
    fn impossible_parts_are_left_out() {
        let found = [
            record(Kind::Opening, 0.0, 5.0, 1400.0),
            record(Kind::Ending, 0.0, 101.0, 1400.0),
            record(Kind::Recap, 0.0, 0.0, 1400.0),
            record(Kind::Preview, 1500.0, 1510.0, 1400.0),
        ];
        assert!(choose(&found, &[], 1400.0, 0.0).is_empty());
    }

    #[test]
    fn parts_never_overlap() {
        let found = [
            record(Kind::Opening, 43.0, 118.0, 1430.0),
            record(Kind::Recap, 32.0, 161.0, 1430.0),
            Record { mixed: true, ..record(Kind::Opening, 0.0, 134.0, 1430.0) },
        ];
        assert_eq!(
            spans(&choose(&found, &[], 1430.0, 0.0)),
            [(Kind::Opening, 43.0, 118.0, true), (Kind::Recap, 118.0, 161.0, true)]
        );
        // A mixed opening is offered only when nothing better is known.
        assert_eq!(spans(&choose(&found[2..], &[], 1430.0, 0.0)), [(Kind::Opening, 0.0, 134.0, false)]);
    }
}
