use std::ops::ControlFlow;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

use book_wasm::export::{Exported, Scope};
use book_wasm::reader::PreviewStatus;
use book_wasm::wire::CutRequest;
use rshogi_book_file::book::Format;
use serde_json::json;

use crate::common::*;

/// 1 位でない手 (3 手目と 4 手目) を通って、`START` に着く定跡。
const START: &str = "7g7f 8c8d 6g6f 3c3d";
const WAY: [&str; 4] = ["", "7g7f", "7g7f 8c8d", "7g7f 8c8d 6g6f"];

fn whole(format: Format) -> Vec<u8> {
    let after = |usi: &str| format!("{START} {usi}");
    propagated(
        format,
        &[
            entry("", &[("7g7f", 0), ("2g2f", -90)]),
            entry("7g7f", &[("8c8d", 0), ("9c9d", -700)]),
            entry("7g7f 8c8d", &[("2g2f", 50), ("6g6f", 0)]),
            entry("7g7f 8c8d 6g6f", &[("9c9d", -20), ("3c3d", 0)]),
            entry(START, &[("2g2f", 0), ("9g9f", 0)]),
            entry(&after("2g2f"), &[("8d8e", -40), ("9c9d", -45)]),
            entry(&after("9g9f"), &[("9c9d", -30)]),
        ],
    )
}

fn cut(reader: &Memory, played: &str, ply: u32, margin: Option<u32>) -> Vec<u8> {
    let request = json!({
        "line": line(played),
        "ply": ply,
        "margins": { "sente": margin, "gote": margin },
        "maxPlies": null,
    });
    let request: CutRequest = serde_json::from_value(request).unwrap();
    let mut out = Vec::new();
    let done = pin!(reader.cut(&request, &mut out, async |_| Ok(())))
        .poll(&mut Context::from_waker(Waker::noop()));
    assert!(matches!(done, Poll::Ready(Ok(_))));
    out
}

fn value(reader: &Memory, line: &str, usi: &str) -> Option<i64> {
    let rows = values(reader, line);
    rows.into_iter().find(|(mv, _)| mv == usi).unwrap().1
}

/// 道の手の値。
fn way(reader: &Memory) -> Vec<Option<i64>> {
    let moves = START.split(' ');
    WAY.iter()
        .zip(moves)
        .map(|(line, usi)| value(reader, line, usi))
        .collect()
}

fn settle(reader: &mut Memory) -> Option<usize> {
    let preview = reader.preview(4000).unwrap();
    assert_eq!(preview.status, PreviewStatus::Ready);
    reader.set_values(&preview.values).unwrap();
    preview.changed_positions
}

fn export(reader: &Memory, scope: Scope) -> (Exported, Vec<u8>) {
    let mut out = Vec::new();
    let go_on = &mut |_, _, _| ControlFlow::Continue(());
    let exported = reader.export(scope, &mut out, go_on).unwrap().unwrap();
    (exported, out)
}

/// 書かれていない手の控えを除いたファイル。
fn without_note(format: Format, book: &[u8]) -> Vec<u8> {
    if matches!(format, Format::Ybb { .. }) {
        let at = book.windows(11).position(|bytes| bytes == b"# OMITTED: ");
        return book[..at.unwrap()].to_vec();
    }
    let lines = book.split_inclusive(|&byte| byte == b'\n');
    let (notes, lines): (Vec<_>, Vec<_>) = lines.partition(|line| line.starts_with(b"# OMITTED: "));
    assert!(!notes.is_empty());
    lines.concat()
}

#[test]
fn a_part_cut_past_a_worse_move_is_still_propagated() {
    for format in [DB, YBB] {
        let original = open(whole(format));
        let part = open(cut(&original, START, 4, None));
        assert_eq!(way(&part), way(&original));
        assert!(part.checked().unwrap().propagated);
        // 通った手だけが残り、書き足した手は見せない。
        for line in WAY {
            assert_eq!(values(&part, line).len(), 1);
        }
        // 値が伝わっていない所があれば、道の先でも見つける。
        let mut entries = entries_of(cut(&original, START, 4, None));
        let start = after(START).key().unwrap();
        let start = entries.iter_mut().find(|entry| entry.key == start).unwrap();
        start.rows[0].value += 7;
        assert!(!open(bytes(format, &entries)).checked().unwrap().propagated);
    }
}

#[test]
fn moves_added_to_a_cut_part_change_the_same_values_as_in_the_whole_book() {
    let last = format!("{START} 2g2f 8d8e");
    for format in [DB, YBB] {
        let replies = [
            step(&format!("{START} 2g2f"), "4a3b", Some(-100)),
            step(&format!("{START} 9g9f"), "4a3b", Some(-120)),
        ];
        for (steps, stays) in [
            // 道の値は、書かれていない手から決まったまま。
            (vec![step(&last, "2f2e", Some(45))], true),
            (vec![step(START, "1g1f", Some(900))], true),
            // 道で通った手が、書かれていない手より良くなる。
            (replies.to_vec(), true),
            // 道の局面に手を足す。
            (vec![step(WAY[2], "4g4f", Some(45))], true),
            (vec![step(WAY[2], "4g4f", Some(120))], false),
        ] {
            let mut original = open(whole(format));
            let mut part = open(cut(&original, START, 4, None));
            let before = way(&part);
            for reader in [&mut original, &mut part] {
                reader.set_added(&steps).unwrap();
                settle(reader);
            }
            for line in [
                START.to_string(),
                format!("{START} 2g2f"),
                format!("{START} 9g9f"),
            ] {
                assert_eq!(values(&part, &line), values(&original, &line));
            }
            assert_eq!(way(&part), way(&original));
            assert_eq!(way(&part)[..2] == before[..2], stays);

            let expected: Vec<_> = WAY.iter().map(|line| values(&part, line)).collect();
            for scope in [Scope::Partial, Scope::Full] {
                let (exported, out) = export(&part, scope);
                let entries = entries_of(out.clone());
                let moves = entries.iter().map(|entry| entry.rows.len() as u64).sum();
                assert_eq!(
                    (exported.positions, exported.moves),
                    (entries.len() as u64, moves)
                );
                // 控えのほかは、書き方も、書き足した手の無いものと同じ。
                assert!(bytes(format, &entries) == without_note(format, &out));
                let written = open(out);
                let found: Vec<_> = WAY.iter().map(|line| values(&written, line)).collect();
                assert_eq!(found, expected);
                assert!(written.checked().unwrap().propagated);
            }
            assert_eq!(part.estimate_export(false).unwrap().method, Scope::Partial);
        }
    }
}

#[test]
fn a_part_of_a_part_keeps_the_values_settled_in_the_first() {
    let last = format!("{START} 2g2f 8d8e");
    for format in [DB, YBB] {
        let original = open(whole(format));
        let mut part = open(cut(&original, START, 4, Some(5)));
        part.set_added(&[step(&last, "2f2e", Some(45))]).unwrap();
        assert!(settle(&mut part).is_some_and(|changed| changed > 0));
        let again = open(cut(&part, START, 4, Some(0)));
        assert_eq!(way(&again), way(&part));
        let best = values(&part, START)[0].clone();
        assert_eq!(values(&again, START), [best]);
        assert!(again.checked().unwrap().propagated);
    }
}

#[test]
fn a_part_too_large_to_solve_as_a_whole_is_settled_the_same_way() {
    let way_keys = WAY.map(|line| after(line).key().unwrap());
    let before = format!("{START} 2g2f 8d8e");
    let last = format!("{before} 2f2e");
    for format in [DB, YBB] {
        let mut entries = entries_of(whole(format));
        entries.retain(|entry| way_keys.contains(&entry.key));
        entries.extend(spread_from(START, 4_500));
        let mut original = open(propagated(format, &entries));
        let mut part = open(cut(&original, START, 4, None));
        assert!(part.checked().unwrap().propagated);
        for reader in [&mut original, &mut part] {
            let steps = [step(&last, "8e8f", Some(-45))];
            reader.set_added(&steps).unwrap();
            assert!(settle(reader).is_some_and(|changed| changed > 0));
            assert_eq!(value(reader, &before, "2f2e"), Some(-45));
        }
        assert_eq!(way(&part), way(&original));
        assert_eq!(values(&part, START), values(&original, START));
    }
}

#[test]
fn a_move_left_out_of_the_way_can_be_added_again() {
    for format in [DB, YBB] {
        let mut original = open(whole(format));
        let mut part = open(cut(&original, START, 4, None));
        // 3 手目の 1 位だった手を、悪い値で足し直す。
        for reader in [&mut original, &mut part] {
            reader
                .set_added(&[step(WAY[2], "2g2f", Some(-30))])
                .unwrap();
            settle(reader);
        }
        assert_eq!(way(&part), way(&original));
        assert_eq!(value(&part, WAY[2], "2g2f"), Some(-30));
        let (_, out) = export(&part, Scope::Partial);
        let written = open(out);
        assert_eq!(way(&written), way(&original));
        assert_eq!(values(&written, WAY[2]), values(&part, WAY[2]));
        assert!(written.checked().unwrap().propagated);
    }
}

#[test]
fn a_move_left_out_follows_the_position_added_after_it() {
    let lines = ["7g7f", "7g7f 3c3d", "7g7f 3c3d 1g1f"];
    let entries = [
        entry("", &[("7g7f", 0)]),
        entry(lines[0], &[("8c8d", -20), ("3c3d", -40)]),
        entry(lines[1], &[("1g1f", 40)]),
        entry(lines[2], &[("8c8d", -40), ("9c9d", -45)]),
    ];
    let joined = "7g7f 8c8d";
    for format in [DB, YBB] {
        let original = open(propagated(format, &entries));
        let mut part = open(cut(&original, lines[2], 3, None));
        assert_eq!(value(&part, "", "7g7f"), Some(20));
        let steps = [step(lines[0], "8c8d", None), step(joined, "2g2f", Some(35))];
        part.set_added(&steps).unwrap();
        settle(&mut part);
        assert_eq!(value(&part, "", "7g7f"), Some(35));
        for scope in [Scope::Partial, Scope::Full] {
            let written = open(export(&part, scope).1);
            assert_eq!(value(&written, "", "7g7f"), Some(35));
            assert_eq!(values(&written, lines[0]), values(&part, lines[0]));
            assert!(written.checked().unwrap().propagated);
        }
    }
}
