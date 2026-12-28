use book_wasm::placed::{Placed, Step};
use rshogi_book_file::key::Board;
use rshogi_core::types::Color;
use serde_json::json;

use crate::common::*;

fn search(reader: &Memory, placement: &str) -> Step {
    let mut placed = Placed::new(placement).unwrap();
    loop {
        let step = placed.step(reader, 1).unwrap();
        assert!(step.done <= step.total);
        if step.finished {
            return step;
        }
        assert!(step.found.is_empty());
    }
}

fn placement_of(line: &str) -> String {
    sfen(line).split(' ').next().unwrap().to_string()
}

fn turned(placement: &str) -> String {
    let board = Board::from_placement(placement, Color::Black).unwrap();
    board
        .flipped()
        .sfen()
        .split(' ')
        .next()
        .unwrap()
        .to_string()
}

/// 見つかった局面までの手順と、先後が逆か。
fn found(step: &Step) -> Vec<(String, bool)> {
    let route = step.found.iter().map(|placed| &placed.route);
    route
        .map(|route| (route.line.moves.join(" "), route.mirrored))
        .collect()
}

fn entries() -> [rshogi_book_file::book::Entry; 5] {
    [
        entry("", &[("7g7f", 30), ("2g2f", 20)]),
        entry("7g7f", &[("3c3d", -30)]),
        entry("7g7f 3c3d", &[("6i7h", 30)]),
        entry("7g7f 3c3d 6i7h", &[("4a3b", -30)]),
        entry("7g7f 3c3d 6i7h 4a3b", &[("2g2f", 30)]),
    ]
}

/// 7八に先手の金。
const GOLD: &str = "9/9/9/9/9/9/9/2G6/9";

#[test]
fn every_position_holding_the_pieces_is_counted_and_the_nearest_to_the_start_comes_first() {
    for format in [DB, YBB] {
        let mut reader = open(bytes(format, &entries()));
        for _ in 0..2 {
            let step = search(&reader, GOLD);
            assert_eq!(step.matched, 2);
            let lines = ["7g7f 3c3d 6i7h", "7g7f 3c3d 6i7h 4a3b"];
            let as_placed = lines.map(|line| (line.to_string(), false));
            assert_eq!(found(&step), as_placed);
            assert_eq!(step.found[0].position.sfen, sfen(lines[0]));
            // 後手の金として置いても、定跡の向きの局面で返す。
            let step = search(&reader, &turned(GOLD));
            assert_eq!(step.matched, 2);
            // 先後を入れ替えずに当てはまる局面が先。
            let both = [(lines[1].to_string(), false), (lines[0].to_string(), true)];
            assert_eq!(found(&step), both);
            assert_eq!(step.found[1].position.sfen, sfen(lines[0]));
            while !reader.info().indexed {
                reader.index_step(1 << 20).unwrap();
            }
        }
    }
}

#[test]
fn the_found_position_is_told_with_its_first_move_and_line() {
    let reader = open(bytes(DB, &entries()));
    let step = search(&reader, &placement_of("7g7f"));
    assert_eq!(
        serde_json::to_value(&step.found).unwrap(),
        json!([{
            "sfen": sfen("7g7f"),
            "turn": "gote",
            "differences": [],
            "changes": 0,
            "places": 0,
            "squares": [],
            "best": { "usi": "3c3d", "value": 30 },
            "line": { "start": sfen(""), "startPly": 0, "moves": ["7g7f"] },
            "mirrored": false,
        }])
    );
}

#[test]
fn the_nearest_positions_are_shown_when_none_holds_the_pieces() {
    let reader = open(bytes(YBB, &entries()));
    // 7八に先手の銀、5九に先手の玉。
    let step = search(&reader, "9/9/9/9/9/9/9/2S6/4K4");
    assert_eq!(step.matched, 0);
    let first = &step.found[0];
    assert_eq!((first.position.places, first.position.changes), (1, 1));
    let step = search(&reader, &turned("9/9/9/9/9/9/9/2S6/4K4"));
    let first = &step.found[0];
    assert_eq!(first.position.places, 1);
    // 局面は定跡の向き、違いは置いた盤の向き。
    assert_eq!(first.route.mirrored, first.position.squares == ["7h"]);
    assert_eq!(
        serde_json::to_value(&first.position.differences).unwrap()[0]["square"],
        json!("3b")
    );
}

/// 似た局面としては、玉が近くにいる方が先になる 2 つ。札に書く違いの数は、初期局面の方が少ない。
#[test]
fn near_positions_are_in_the_order_of_the_number_of_differences() {
    let line = "5g5f 3c3d 5i5h 8c8d 5h5g";
    let reader = open(bytes(
        YBB,
        &[entry("", &[("5g5f", 0)]), entry(line, &[("1c1d", 0)])],
    ));
    let start = "lnsgkgsnl/1r5b1/ppppppppp/9/4K4/9/PPPPPPPPP/1B5R1/LNSG1GSNL";
    let step = search(&reader, start);
    let changes = step.found.iter().map(|placed| placed.position.changes);
    assert_eq!(changes.collect::<Vec<_>>(), [1, 4]);
}

#[test]
fn pawns_left_on_another_square_of_the_file_are_not_told_as_a_trade() {
    let told = |entries: &[_], placement| {
        let step = search(&open(bytes(YBB, entries)), placement);
        serde_json::to_value(&step.found[0].position.differences).unwrap()
    };
    // 9四と 9六の歩。
    let edge = "9/9/9/p8/9/P8/9/9/9";
    assert_eq!(
        told(&[entry("7g7f", &[("3c3d", 0)])], edge),
        json!([
            { "kind": "missing", "square": "9f", "piece": "P" },
            { "kind": "missing", "square": "9d", "piece": "p" },
        ])
    );
    let traded = "2g2f 8c8d 2f2e 8d8e 2e2d 2c2d 2h2d";
    // 8筋の歩で、先後の向きを決める。
    let second = "9/9/7p1/9/1p7/9/1P5P1/9/9";
    assert_eq!(
        told(&[entry(traded, &[("8e8f", 0)])], second),
        json!([{ "kind": "pawnsTraded", "squares": ["2g", "2c"], "traded": true }])
    );
}

#[test]
fn added_positions_are_found_once() {
    let mut reader = open(bytes(YBB, &entries()));
    let steps = [
        step("7g7f 3c3d 6i7h 4a3b", "2g2f", Some(5)),
        step("7g7f 3c3d 6i7h 4a3b 2g2f", "8c8d", Some(5)),
    ];
    reader.set_added(&steps).unwrap();
    let step = search(&reader, GOLD);
    assert_eq!(step.matched, 3);
    assert_eq!(found(&step)[2].0, "7g7f 3c3d 6i7h 4a3b 2g2f");
}

#[test]
fn a_broken_board_is_refused() {
    assert!(Placed::new("9/9").is_err());
}
