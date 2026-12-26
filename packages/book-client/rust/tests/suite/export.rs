use std::collections::HashSet;
use std::ops::ControlFlow;

use book_wasm::export::{Scope, Stage};
use book_wasm::failure::Failure;
use book_wasm::wire::AddedStep;
use rshogi_book_file::book::{BookFile, Entry, Row};
use rshogi_book_file::key::{Board, BookMove};
use rshogi_book_file::layer::Layer;
use rshogi_book_file::merge::{Method, Outcome, merge};
use rshogi_core::movegen::{MoveList, generate_legal_all};

use crate::common::*;

fn entries() -> Vec<Entry> {
    vec![
        entry("", &[("7g7f", 0), ("2g2f", 30)]),
        entry("7g7f", &[("3c3d", -50), ("8c8d", -70)]),
        entry("7g7f 3c3d", &[("2g2f", 50)]),
    ]
}

fn steps() -> [AddedStep; 3] {
    [
        step("7g7f", "4a3b", None),
        step("7g7f 4a3b", "2g2f", Some(-300)),
        step("7g7f 3c3d", "6g6f", Some(20)),
    ]
}

/// [`steps`] を、手番側から見た値で作ったもの。
fn layer() -> Layer {
    let mut layer = Layer::new();
    for (line, usi, value) in [
        ("7g7f", "4a3b", 0),
        ("7g7f 4a3b", "2g2f", -300),
        ("7g7f 3c3d", "6g6f", 20),
    ] {
        let row = Row {
            mv: BookMove::from_usi(usi),
            value,
            depth: 20,
            count: 1,
        };
        let ply = line.split(' ').count() as u16 + 1;
        layer.add(&after(line).key().unwrap(), ply, &[row]).unwrap();
    }
    layer
}

#[test]
fn exports_are_the_same_bytes_as_a_merge() {
    for format in [DB, YBB] {
        let original = propagated(format, &entries());
        let mut reader = open(original.clone());
        reader.set_added(&steps()).unwrap();
        let book = BookFile::open(original).unwrap();
        for (scope, method) in [
            (Scope::Partial, Method::Partial { limit: 1000 }),
            (Scope::Full, Method::Full),
        ] {
            let mut expected = Vec::new();
            let go_on = &mut |_| ControlFlow::Continue(());
            let Outcome::Done(summary) =
                merge(&book, &layer(), 0, method, &mut expected, go_on).unwrap()
            else {
                panic!("too wide");
            };
            let mut out = Vec::new();
            let mut stages = Vec::new();
            let exported = reader
                .export(scope, 0, &mut out, &mut |stage, done, total| {
                    assert!(total == 0 || done <= total);
                    stages.push(stage);
                    ControlFlow::Continue(())
                })
                .unwrap();
            assert!(out == expected, "{format:?} {scope:?}");
            stages.dedup();
            assert_eq!(stages, [Stage::Merge, Stage::Solve, Stage::Save]);
            assert_eq!(
                (exported.method, exported.positions, exported.moves),
                (scope, 4, 8)
            );
            assert_eq!(exported.changed_values, summary.changed_values);
            assert_eq!((exported.changed_values, exported.changed_moves), (2, 2));

            // 書き出した定跡は、伝え直した値を重ねて見せたものと同じ。
            reader
                .set_values(&reader.preview(4000).unwrap().values)
                .unwrap();
            let written = open(out);
            for line in ["", "7g7f", "7g7f 4a3b", "7g7f 3c3d"] {
                assert_eq!(values(&written, line), values(&reader, line));
            }
        }
    }
}

#[test]
fn a_book_that_is_not_propagated_is_solved_as_a_whole() {
    let mut reader = open(bytes(DB, &entries()));
    reader.set_added(&steps()).unwrap();
    assert_eq!(reader.estimate_export(0).unwrap().method, Scope::Full);
    let go_on = &mut |_, _, _| ControlFlow::Continue(());
    let mut full = Vec::new();
    reader.export(Scope::Full, 0, &mut full, go_on).unwrap();
    let mut out = Vec::new();
    let exported = reader.export(Scope::Partial, 0, &mut out, go_on).unwrap();
    assert_eq!(exported.method, Scope::Full);
    assert!(out == full);
}

#[test]
fn estimates_match_the_written_file() {
    for format in [DB, YBB] {
        let mut reader = open(propagated(format, &entries()));
        assert_eq!(reader.estimate_export(0).unwrap().method, Scope::Full);
        reader.set_added(&steps()).unwrap();
        let cost = reader.estimate_export(0).unwrap();
        assert_eq!((cost.method, cost.positions), (Scope::Partial, 4));
        assert!(cost.memory_bytes > 4 << 20);
        let mut out = Vec::new();
        let go_on = &mut |_, _, _| ControlFlow::Continue(());
        reader.export(cost.method, 0, &mut out, go_on).unwrap();
        if format == YBB {
            assert_eq!(cost.bytes, out.len() as u64);
        } else {
            // 足した局面の sfen 行を、元の定跡にある局面でも数える。
            let over = cost.bytes - out.len() as u64;
            assert!(over < 200, "{over}");
        }
    }
}

/// 平手から広げた `count` 局面。
fn spread(count: usize) -> Vec<Entry> {
    let mut boards = vec![hirate()];
    let mut seen = HashSet::from([boards[0].key().unwrap()]);
    let mut entries = Vec::new();
    for i in 0..count {
        let board: Board = boards[i];
        let mut list = MoveList::new();
        generate_legal_all(&board.position().unwrap(), &mut list);
        let moves: Vec<BookMove> = list.iter().map(|mv| BookMove::from_move(*mv)).collect();
        for mv in &moves {
            let next = board.play(*mv).unwrap();
            let flipped = next.flipped().key().unwrap();
            if !seen.contains(&flipped) && seen.insert(next.key().unwrap()) {
                boards.push(next);
            }
        }
        let rows = moves.iter().map(|&mv| Row {
            mv,
            value: 0,
            depth: 10,
            count: 1,
        });
        entries.push(Entry {
            key: board.key().unwrap(),
            ply: 1,
            rows: rows.collect(),
        });
    }
    entries
}

#[test]
fn a_few_added_moves_do_not_ask_for_the_memory_of_the_widest_range() {
    let mut reader = open(propagated(YBB, &spread(2000)));
    let full = reader.estimate_export(0).unwrap();
    assert_eq!(full.method, Scope::Full);
    let outside = "7g7f 3c3d 2g2f 8c8d 2f2e";
    assert!(!reader.position(&sfen(outside)).unwrap().known);
    reader
        .set_added(&[step(outside, "8d8e", Some(-50))])
        .unwrap();
    let cost = reader.estimate_export(0).unwrap();
    assert_eq!(cost.method, Scope::Partial);
    assert!(cost.memory_bytes < 20 << 20, "{}", cost.memory_bytes);
}

#[test]
fn stopping_the_progress_stops_the_export() {
    let reader = open(propagated(DB, &entries()));
    let stopped = reader.export(Scope::Full, 0, Vec::new(), &mut |_, _, _| {
        ControlFlow::Break(())
    });
    assert_eq!(stopped, Err(Failure::Thrown));
}
