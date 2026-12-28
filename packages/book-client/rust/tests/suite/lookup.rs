use std::ops::ControlFlow;

use book_wasm::export::{Scope, Stage};
use book_wasm::wire::Origin;
use rshogi_book_file::book::Entry;
use rshogi_book_file::key::{Board, BookMove};
use serde_json::json;

use crate::common::*;

#[test]
fn values_are_positive_when_sente_is_better() {
    for format in [DB, YBB] {
        let entries = [
            entry("", &[("2g2f", 30), ("7g7f", 50), ("5g5f", -20)]),
            entry("7g7f", &[("8c8d", -70), ("3c3d", -50)]),
        ];
        let reader = open(bytes(format, &entries));
        let sente = reader.position(&sfen("")).unwrap();
        assert_eq!(
            serde_json::to_value(&sente).unwrap(),
            json!({
                "sfen": "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -",
                "turn": "sente",
                "known": true,
                "moves": [
                    { "usi": "7g7f", "value": 50, "loss": 0, "depth": 10, "origin": "book" },
                    { "usi": "2g2f", "value": 30, "loss": 20, "depth": 10, "origin": "book" },
                    { "usi": "5g5f", "value": -20, "loss": 70, "depth": 10, "origin": "book" },
                ],
            })
        );
        let gote = reader.position(&sfen("7g7f")).unwrap();
        assert_eq!(serde_json::to_value(gote.turn).unwrap(), json!("gote"));
        // 後手番の 1 位は、評価値が一番小さい手。
        assert_eq!(
            gote.moves
                .iter()
                .map(|mv| (mv.value, mv.loss))
                .collect::<Vec<_>>(),
            [(Some(50), Some(0)), (Some(70), Some(20))]
        );
        assert_eq!(gote.moves[0].usi, "3c3d");
    }
}

#[test]
fn positions_recorded_the_other_way_round_come_back_as_asked() {
    for format in [DB, YBB] {
        let reader = open(bytes(format, &[entry("", &[("7g7f", 50), ("2g2f", 30)])]));
        let position = reader.position(&sfen(LOSE_A_TEMPO)).unwrap();
        assert_eq!(position.sfen, sfen(LOSE_A_TEMPO));
        assert!(position.known);
        let moves: Vec<_> = position
            .moves
            .iter()
            .map(|mv| (&*mv.usi, mv.value, mv.loss))
            .collect();
        assert_eq!(
            moves,
            [("3c3d", Some(-50), Some(0)), ("8c8d", Some(-30), Some(20))]
        );
    }
}

#[test]
fn only_playable_moves_are_listed_once() {
    let rows = [
        ("2g2f", 10),
        ("resign", 500),
        ("7g7e", 400),
        ("7g7f", 10),
        ("2g2f", 5),
        ("P*5e", 300),
    ];
    let reader = open(bytes(
        DB,
        &[entry("", &rows), entry("7g7f", &[("resign", 0)])],
    ));
    // 同じ値なら、ファイルの順。
    assert_eq!(
        values(&reader, ""),
        pairs(&[("2g2f", Some(10)), ("7g7f", Some(10))])
    );
    let empty = reader.position(&sfen("7g7f")).unwrap();
    assert!(empty.known && empty.moves.is_empty());
    let unknown = reader.position(&sfen("2g2f")).unwrap();
    assert!(!unknown.known && unknown.moves.is_empty());
}

#[test]
fn moves_without_a_value_come_last() {
    let entries = [
        entry(
            "",
            &[("5g5f", NONE), ("7g7f", -30), ("1g1f", NONE), ("2g2f", -20)],
        ),
        entry("2g2f", &[("8c8d", NONE), ("3c3d", 40)]),
        entry("2g2f 3c3d", &[("6g6f", NONE), ("7g7f", NONE)]),
    ];
    let reader = open(unscored(&entries));
    let moves = reader.position(&sfen("")).unwrap().moves;
    let moves: Vec<_> = moves
        .iter()
        .map(|mv| (&*mv.usi, mv.value, mv.loss))
        .collect();
    let expected = [
        ("2g2f", Some(-20), Some(0)),
        ("7g7f", Some(-30), Some(10)),
        ("5g5f", None, None),
        ("1g1f", None, None),
    ];
    assert_eq!(moves, expected);
    // 全部の手に値が無ければ、ファイルの順。
    let unscored = [("6g6f", None), ("7g7f", None)];
    assert_eq!(values(&reader, "2g2f 3c3d"), pairs(&unscored));
    let ahead = reader.line(&line(""), 60).unwrap().positions;
    let ahead: Vec<_> = ahead
        .into_iter()
        .filter_map(|position| position.mv)
        .collect();
    assert_eq!(ahead, ["2g2f", "3c3d", "6g6f"]);
}

#[test]
fn a_sample_tells_whether_a_move_out_of_the_book_has_no_value() {
    // 定跡の中へ進む手の値は、行き先から決まる。
    let after = entry("7g7f", &[("3c3d", 0)]);
    let inside = [entry("", &[("7g7f", NONE), ("2g2f", 0)]), after.clone()];
    let outside = [entry("", &[("7g7f", 0), ("2g2f", NONE)]), after];
    let counted = |entries: &[_]| open(unscored(entries)).checked().unwrap().unscored;
    assert_eq!((counted(&inside), counted(&outside)), (0, 1));
}

#[test]
fn info_counts_after_indexing_and_the_index_can_be_saved() {
    let entries = [
        entry("", &[("7g7f", 0), ("2g2f", 0)]),
        entry("7g7f", &[("3c3d", 0)]),
    ];
    for (format, name, positions) in [(DB, "db", None), (YBB, "ybb", Some(2))] {
        let mut reader = open(bytes(format, &entries));
        let info = reader.info();
        assert_eq!(
            (info.format, info.positions, info.moves),
            (name, positions, None)
        );
        assert!(!info.indexed && reader.save_index().is_none());
        while !reader.info().indexed {
            let progress = reader.index_step(1).unwrap();
            assert_eq!(progress.done >= progress.total, reader.info().indexed);
        }
        let info = serde_json::to_value(reader.info()).unwrap();
        let bytes_len = bytes(format, &entries).len();
        assert_eq!(
            info,
            json!({
                "format": name, "bytes": bytes_len, "positions": 2, "moves": 3, "indexed": true,
            })
        );
        let mut again = open(bytes(format, &entries));
        again.load_index(&reader.save_index().unwrap()).unwrap();
        assert_eq!(again.info(), reader.info());
        let mut other = open(bytes(format, &entries[..1]));
        assert!(other.load_index(&reader.save_index().unwrap()).is_err());
    }
}

#[test]
fn opening_is_hirate_or_the_root_of_the_first_position() {
    let deep = [
        entry("2g2f", &[("8c8d", 0)]),
        entry("2g2f 8c8d", &[("2f2e", 0)]),
    ];
    let with_hirate = [&deep[..], &[entry("", &[("2g2f", 0)])]].concat();
    let opening =
        |entries: &[_]| serde_json::to_value(open(bytes(YBB, entries)).opening().unwrap()).unwrap();
    let hirate = json!({ "start": sfen(""), "startPly": 0, "moves": [] });
    assert_eq!(opening(&with_hirate), hirate);
    assert_eq!(
        opening(&deep),
        json!({ "start": sfen("2g2f"), "startPly": 1, "moves": [] })
    );
    assert_eq!(opening(&[]), hirate);
    // 手数の偶奇が手番と合わなければ、書かれた手数を使わない。
    let mut later = entry("2g2f 8c8d", &[("2f2e", 0)]);
    later.ply = 25;
    assert_eq!(opening(&[later.clone()])["startPly"], 24);
    later.ply = 24;
    assert_eq!(opening(&[later])["startPly"], 0);
}

#[test]
fn opening_follows_the_only_way_to_where_the_book_branches() {
    let opening = |entries: &[_]| open(bytes(YBB, entries)).opening().unwrap().moves;
    let way = [
        // 先の無い手は、枝に数えない。
        entry("", &[("2g2f", 20), ("7g7f", 10)]),
        entry("2g2f", &[("8c8d", -20)]),
        entry("2g2f 8c8d", &[("7g7f", 20), ("2f2e", 10)]),
        entry("2g2f 8c8d 7g7f", &[("8d8e", -20)]),
    ];
    assert!(opening(&way).is_empty());
    let branch = entry("2g2f 8c8d 2f2e", &[("8d8e", -10)]);
    let branched = [&way[..], &[branch]].concat();
    assert_eq!(opening(&branched), ["2g2f", "8c8d"]);
    let both = [&branched[..], &[entry("7g7f", &[("3c3d", -10)])]].concat();
    assert!(opening(&both).is_empty());
}

#[test]
fn opening_leaves_a_circle_of_moves_for_the_root() {
    let root = "4k4/9/9/9/9/9/9/9/4K4 b G";
    let mut board = Board::from_sfen(root).unwrap().0;
    // 金を打った後は、玉が行き来して同じ局面へ戻る。
    let mut circle = Vec::new();
    for (ply, usi) in (1..).zip(["G*5e", "5a4a", "5i4i", "4a5a", "4i5i"]) {
        let key = board.key().unwrap();
        circle.push(Entry {
            key,
            ply,
            ..entry("", &[(usi, 0)])
        });
        board = board.play(BookMove::from_usi(usi)).unwrap();
    }
    assert_eq!(board.key().unwrap(), circle[1].key);
    for format in [DB, YBB] {
        let opening = open(bytes(format, &circle)).opening().unwrap();
        assert_eq!((&*opening.start, opening.start_ply), (root, 0));
    }
}

#[test]
fn parents_list_every_way_into_the_position() {
    let entries = [
        entry("7g7f 3c3d", &[("2g2f", 40), ("6g6f", 10)]),
        entry("2g2f 3c3d", &[("7g7f", 40)]),
        entry("7g7f", &[("3c3d", -40)]),
    ];
    let mut reader = open(bytes(DB, &entries));
    reader
        .set_added(&[step("2g2f 3c3d 7g7f 8c8d", "2f2e", Some(0))])
        .unwrap();
    let parents = reader.parents(&sfen("7g7f 3c3d 2g2f")).unwrap();
    let mut found: Vec<_> = parents
        .iter()
        .map(|parent| (parent.position.sfen.clone(), parent.mv.clone()))
        .collect();
    found.sort();
    let mut expected = [
        (sfen("7g7f 3c3d"), "2g2f".to_string()),
        (sfen("2g2f 3c3d"), "7g7f".to_string()),
    ];
    expected.sort();
    assert_eq!(found, expected);
    let position = &parents
        .iter()
        .find(|parent| parent.mv == "2g2f")
        .unwrap()
        .position;
    assert_eq!(position.moves.len(), 2);
    assert!(position.moves.iter().all(|mv| mv.origin == Origin::Book));
}

#[test]
fn a_parent_is_listed_once_when_both_sides_have_the_move() {
    for format in [DB, YBB] {
        let mut reader = open(both_ways(format));
        let both = [
            step("", "1g1f", Some(0)),
            step(LOSE_A_TEMPO, "9c9d", Some(0)),
        ];
        reader.set_added(&both).unwrap();
        for (line, usi) in [("", "1g1f"), (LOSE_A_TEMPO, "9c9d")] {
            let parents = reader.parents(&sfen(&format!("{line} {usi}"))).unwrap();
            let found: Vec<_> = parents
                .iter()
                .map(|parent| (&*parent.position.sfen, &*parent.mv))
                .collect();
            assert_eq!(found, [(&*sfen(line), usi)]);
        }
    }
}

#[test]
fn boards_match_whatever_the_turn_and_hands() {
    let entries = [entry("", &[("7g7f", 0)]), entry("7g7f", &[("3c3d", 0)])];
    let mut reader = open(bytes(YBB, &entries));
    let placement = |line: &str| sfen(line).split(' ').next().unwrap().to_string();
    assert_eq!(reader.with_board(&placement("")).unwrap(), [sfen("")]);
    assert!(reader.with_board(&placement("2g2f")).unwrap().is_empty());
    reader.set_added(&[step("2g2f", "8c8d", Some(0))]).unwrap();
    assert_eq!(
        reader.with_board(&placement("2g2f")).unwrap(),
        [sfen("2g2f")]
    );
    // 反転しても同じ形の盤に手を足しても、局面は 1 つ。
    for (line, usi) in [("", "5g5f"), (LOSE_A_TEMPO, "5c5d")] {
        reader.set_added(&[step(line, usi, Some(0))]).unwrap();
        assert_eq!(reader.with_board(&placement("")).unwrap(), [sfen("")]);
    }
    // 玉の足りない盤は、どの局面とも違う。
    assert!(reader.with_board("9/9/9/9/4K4/9/9/9/9").unwrap().is_empty());
    assert!(reader.with_board("9/9").is_err());
}

#[test]
fn a_position_recorded_both_ways_takes_added_moves_as_the_export_writes_them() {
    let turned = Entry {
        key: after(LOSE_A_TEMPO).key().unwrap(),
        ..entry("", &[("8c8d", 10)])
    };
    for format in [DB, YBB] {
        let entries = [entry("", &[("7g7f", 30)]), turned.clone()];
        let mut reader = open(bytes(format, &entries));
        reader.set_added(&[step("", "5g5f", Some(100))]).unwrap();
        let mut out = Vec::new();
        let go_on = &mut |_: Stage, _, _| ControlFlow::Continue(());
        reader.export(Scope::Full, &mut out, go_on).unwrap();
        let written = open(out);
        for line in ["", LOSE_A_TEMPO] {
            assert_eq!(values(&reader, line), values(&written, line));
        }
        assert_eq!(values(&reader, "").len(), 2);
    }
}
