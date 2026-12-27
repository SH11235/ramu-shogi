use std::ops::ControlFlow;

use book_wasm::export::{Scope, Stage};
use book_wasm::failure::Failure;
use book_wasm::wire::AddedStep;
use rshogi_book_file::book::{BookFile, Entry, Row};
use rshogi_book_file::key::BookMove;
use rshogi_book_file::layer::Layer;
use rshogi_book_file::merge::{Method, Outcome, merge};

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
fn layer(book: &BookFile<Vec<u8>>) -> Layer {
    let mut layer = Layer::new();
    for (line, usi, value) in [
        ("7g7f", "4a3b", 0),
        ("7g7f 4a3b", "2g2f", -300),
        ("7g7f 3c3d", "6g6f", 20),
    ] {
        let row = Row {
            mv: BookMove::from_usi(usi),
            value,
            scored: true,
            depth: 20,
            count: 1,
        };
        let ply = line.split(' ').count() as u16 + 1;
        let key = after(line).key().unwrap();
        layer.add(book, &key, ply, &[row]).unwrap();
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
                merge(&book, &layer(&book), 0, method, &mut expected, go_on).unwrap()
            else {
                panic!("too wide");
            };
            let mut out = Vec::new();
            let mut stages = Vec::new();
            let exported = reader
                .export(scope, &mut out, &mut |stage, done, total| {
                    assert!(total == 0 || done <= total);
                    stages.push(stage);
                    ControlFlow::Continue(())
                })
                .unwrap()
                .unwrap();
            assert!(out == expected, "{format:?} {scope:?}");
            stages.dedup();
            assert_eq!(
                stages,
                [Stage::Read, Stage::Link, Stage::Solve, Stage::Save]
            );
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
    assert_eq!(reader.estimate_export(false).unwrap().method, Scope::Full);
    let mut out = Vec::new();
    let go_on = &mut |_, _, _| ControlFlow::Continue(());
    let solved = reader.export(Scope::Partial, &mut out, go_on).unwrap();
    assert_eq!((solved, out.len()), (None, 0));
    // 足した局面が多すぎて、影響する所だけを解くのに向かない。
    let book = propagated(DB, &[entry("", &[("7g7f", 0)])]);
    let mut reader = open(book);
    let wide: Vec<_> = spread(1001)
        .iter()
        .map(|entry| AddedStep {
            sfen: entry.key.sfen().unwrap(),
            ply: 0,
            usi: entry.rows[0].mv.usi(),
            value: Some(0),
            depth: 1,
            count: 1,
        })
        .collect();
    reader.set_added(&wide).unwrap();
    assert_eq!(
        reader.estimate_export(false).unwrap().method,
        Scope::Partial
    );
    assert_eq!(reader.export(Scope::Partial, &mut out, go_on), Ok(None));
    let full = reader.estimate_export(true).unwrap();
    assert_eq!((full.method, full.positions), (Scope::Full, 1001));
    let written = reader.export(full.method, &mut out, go_on).unwrap();
    assert_eq!(written.map(|written| written.positions), Some(1001));
}

#[test]
fn estimates_match_the_written_file() {
    for format in [DB, YBB] {
        let mut reader = open(propagated(format, &entries()));
        assert_eq!(reader.estimate_export(false).unwrap().method, Scope::Full);
        reader.set_added(&steps()).unwrap();
        let cost = reader.estimate_export(false).unwrap();
        assert_eq!((cost.method, cost.positions), (Scope::Partial, 4));
        assert!(cost.memory_bytes > 4 << 20);
        let mut out = Vec::new();
        let go_on = &mut |_, _, _| ControlFlow::Continue(());
        reader.export(cost.method, &mut out, go_on).unwrap();
        if format == YBB {
            assert_eq!(cost.bytes, out.len() as u64);
        } else {
            // 足した局面の sfen 行を、元の定跡にある局面でも数える。
            let over = cost.bytes - out.len() as u64;
            assert!(over < 200, "{over}");
        }
    }
}

#[test]
fn a_few_added_moves_do_not_ask_for_the_memory_of_the_widest_range() {
    let mut reader = open(propagated(YBB, &spread(2000)));
    let full = reader.estimate_export(false).unwrap();
    assert_eq!(full.method, Scope::Full);
    let outside = "7g7f 3c3d 2g2f 8c8d 2f2e";
    assert!(!reader.position(&sfen(outside)).unwrap().known);
    reader
        .set_added(&[step(outside, "8d8e", Some(-50))])
        .unwrap();
    let cost = reader.estimate_export(false).unwrap();
    assert_eq!(cost.method, Scope::Partial);
    assert!(cost.memory_bytes < 20 << 20, "{}", cost.memory_bytes);
}

#[test]
fn stopping_the_progress_stops_the_export() {
    let reader = open(propagated(DB, &entries()));
    let stopped = reader.export(Scope::Full, Vec::new(), &mut |_, _, _| {
        ControlFlow::Break(())
    });
    assert_eq!(stopped, Err(Failure::Thrown));
}

#[test]
fn both_sides_of_a_position_are_written_apart() {
    let edits = [
        step("", "7g7f", Some(80)),
        step(LOSE_A_TEMPO, "3c3d", Some(-110)),
    ];
    let both = steps_on_both_sides();
    for (format, steps) in [DB, YBB]
        .into_iter()
        .flat_map(|format| [(format, &edits[..]), (format, &both[..])])
    {
        let mut reader = open(both_ways(format));
        reader.set_added(steps).unwrap();
        let mut written = Vec::new();
        for scope in [Scope::Partial, Scope::Full] {
            let mut out = Vec::new();
            let go_on = &mut |_, _, _| ControlFlow::Continue(());
            reader.export(scope, &mut out, go_on).unwrap().unwrap();
            written.push(open(out));
        }
        reader
            .set_values(&reader.preview(4000).unwrap().values)
            .unwrap();
        for line in ["", LOSE_A_TEMPO, "1g1f"] {
            for written in &written {
                assert_eq!(values(written, line), values(&reader, line));
            }
        }
        if steps == edits {
            let best = |line| values(&reader, line)[0].clone();
            assert_eq!(best(""), ("7g7f".to_string(), Some(80)));
            assert_eq!(best(LOSE_A_TEMPO), ("3c3d".to_string(), Some(-110)));
        }
    }
}
