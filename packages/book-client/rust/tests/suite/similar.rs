use book_wasm::similar::Similar;
use book_wasm::wire::{SimilarPosition, SimilarQuery};
use rshogi_book_file::key::Board;
use serde_json::json;

use crate::common::*;

fn at(line: &str) -> SimilarQuery {
    SimilarQuery::Position { sfen: sfen(line) }
}

fn search(reader: &Memory, query: &SimilarQuery, count: u32, max: u32) -> Vec<SimilarPosition> {
    let mut similar = Similar::new(reader, query, count, max).unwrap();
    let mut found = Vec::new();
    loop {
        let step = similar.step(reader, 1).unwrap();
        found.extend(step.found);
        assert!(step.done <= step.total);
        if step.finished {
            assert!(similar.step(reader, 1).unwrap().found.is_empty());
            return found;
        }
    }
}

fn sfens(found: &[SimilarPosition]) -> Vec<&str> {
    found.iter().map(|position| &*position.sfen).collect()
}

#[test]
fn the_nearest_positions_come_first_and_the_asked_one_is_left_out() {
    let near = "7g7f 3c3d 2g2f 8c8d";
    let next = "7g7f 3c3d 2g2f 8c8d 2f2e 8d8e 6i7h 4a3b";
    let far = "7g7f 3c3d 6i7h 4a3b 7i6h 3a4b 5i6i 5a4a";
    let entries = [
        entry("7g7f 3c3d", &[("2g2f", 50)]),
        entry(near, &[("2f2e", 40)]),
        entry(next, &[("3i4h", 60)]),
        entry(far, &[("2g2f", 0)]),
    ];
    for format in [DB, YBB] {
        let mut reader = open(bytes(format, &entries));
        let query = at("7g7f 3c3d");
        for _ in 0..2 {
            let nearest = [near, next, far].map(sfen);
            assert_eq!(sfens(&search(&reader, &query, 3, 100)), nearest.each_ref());
            assert_eq!(sfens(&search(&reader, &query, 1, 100)), [&nearest[0]]);
            // 玉と金銀まで違う局面は、違う所が多い。
            assert_eq!(
                sfens(&search(&reader, &query, 3, 8)),
                [&nearest[0], &nearest[1]]
            );
            assert!(search(&reader, &query, 3, 3).is_empty());
            assert!(search(&reader, &query, 0, 8).is_empty());
            // 索引ができた後も、同じ順で見つかる。
            while !reader.info().indexed {
                reader.index_step(1 << 20).unwrap();
            }
        }
    }
}

#[test]
fn differences_are_told_by_piece() {
    let reader = open(bytes(DB, &[entry("7g7f 3c3d 8h2b+ 3a2b", &[("6i7h", 20)])]));
    let query = at("7g7f 3c3d 6i7h 4a3b");
    let found = serde_json::to_value(search(&reader, &query, 3, 20)).unwrap();
    assert_eq!(
        found,
        json!([{
            "sfen": "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b Bb",
            "turn": "sente",
            "differences": [
                { "kind": "missing", "square": "2b", "piece": "b" },
                { "kind": "missing", "square": "8h", "piece": "B" },
                {
                    "kind": "moved", "from": "3a", "to": "2b", "piece": "s", "foundPiece": "s",
                },
                {
                    "kind": "moved", "from": "3b", "to": "4a", "piece": "g", "foundPiece": "g",
                },
                {
                    "kind": "moved", "from": "7h", "to": "6i", "piece": "G", "foundPiece": "G",
                },
                { "kind": "hand", "side": "sente", "piece": "B", "count": 0, "foundCount": 1 },
                { "kind": "hand", "side": "gote", "piece": "b", "count": 0, "foundCount": 1 },
            ],
            "changes": 7,
            "places": 9,
            "squares": ["2b", "8h", "3a", "3b", "4a", "7h", "6i"],
            // 探した局面では、金がもう上がっている。
            "best": { "usi": "6i7h", "value": 20, "playable": false },
        }])
    );
}

#[test]
fn a_pawn_exchange_counts_its_squares_and_hands() {
    let traded = "2g2f 8c8d 2f2e 8d8e 2e2d 2c2d 2h2d";
    let reader = open(bytes(DB, &[entry(traded, &[("P*2c", -10)])]));
    let query = at("2g2f 8c8d 2f2e 8d8e 9g9f");
    let found = search(&reader, &query, 1, 8);
    assert_eq!(found[0].sfen, sfen(traded));
    let kinds = serde_json::to_value(&found[0].differences).unwrap();
    let kinds: Vec<_> = kinds
        .as_array()
        .unwrap()
        .iter()
        .map(|at| at["kind"].clone())
        .collect();
    assert_eq!(kinds.len(), found[0].changes);
    assert!(kinds.contains(&json!("pawnsTraded")), "{kinds:?}");
    // 飛車と 9 筋の歩の 2 升ずつ、交換した歩の 2 升と、持ち駒の 2 枚。
    assert_eq!((found[0].places, found[0].squares.len()), (8, 6));
    // 後手番の 1 位の手も、評価値はプラスが先手良し。
    assert_eq!(
        found[0]
            .best
            .as_ref()
            .map(|best| (best.value, best.playable)),
        Some((Some(10), false))
    );
}

#[test]
fn added_positions_are_mixed_in_by_distance() {
    let near = "7g7f 8c8d";
    let added = "7g7f 8c8d 2g2f 3c3d";
    let far = "7g7f 8c8d 2g2f 3c3d 2f2e 8d8e 6i7h 4a3b";
    let entries = [entry(near, &[("2g2f", 60)]), entry(far, &[("3i4h", 40)])];
    let mut reader = open(bytes(YBB, &entries));
    // 元の定跡にもある局面は、2 度出さない。
    let steps = [step(added, "6g6f", Some(5)), step(near, "1g1f", Some(0))];
    reader.set_added(&steps).unwrap();
    let found = search(&reader, &at("7g7f 8c8d 1g1f 1c1d"), 3, 100);
    assert_eq!(
        sfens(&found),
        [sfen(near), sfen(added), sfen(far)].each_ref()
    );
    let best = found[1].best.as_ref().unwrap();
    assert_eq!(
        (&*best.usi, best.value, best.playable),
        ("6g6f", Some(5), true)
    );
}

#[test]
fn a_bare_board_ignores_turn_and_hands_and_may_lack_kings() {
    let reader = open(bytes(DB, &[entry("7g7f 3c3d 8h2b+ 3a2b", &[("6i7h", 20)])]));
    let board = "lnsg1g1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL".to_string();
    let found = search(&reader, &SimilarQuery::Board { board }, 3, 8);
    assert_eq!(
        serde_json::to_value(&found[0].differences).unwrap(),
        json!([{ "kind": "added", "square": "5a", "piece": "k" }])
    );
    assert!(!found[0].best.as_ref().unwrap().playable);
    let same = "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL".to_string();
    assert!(search(&reader, &SimilarQuery::Board { board: same }, 3, 8).is_empty());
}

#[test]
fn only_what_really_differs_is_counted() {
    // 3 筋の歩を交換した後で、手に入れた歩を後手だけが打ってある。
    let found = "lnsgkgsnl/1r5b1/pppppp1pp/9/8p/9/PPPPPP1P1/1B5R1/LNSGKGSNL b P";
    let key = Board::from_sfen(found).unwrap().0.key().unwrap();
    let mut book = entry("", &[("2g2f", 0)]);
    book.key = key;
    let reader = open(bytes(DB, &[book]));
    let sfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPP1/1B5R1/LNSGKGSNL b -".to_string();
    let hits = search(
        &reader,
        &SimilarQuery::Position { sfen: sfen.clone() },
        1,
        4,
    );
    assert_eq!((hits[0].places, hits[0].changes), (4, 2));
    assert_eq!(
        serde_json::to_value(&hits[0].differences).unwrap(),
        json!([
            { "kind": "pawnsTraded", "squares": ["3g", "3c"], "traded": true },
            { "kind": "added", "square": "1e", "piece": "p" },
        ])
    );
    // 盤だけで探したときは、持ち駒の違いは分からない。
    let board = sfen.split(' ').next().unwrap().to_string();
    let hits = search(&reader, &SimilarQuery::Board { board }, 1, 3);
    assert_eq!((hits[0].places, hits[0].changes), (3, 2));
}

#[test]
fn a_drop_by_the_other_side_cannot_be_played() {
    // どちらも歩を持っているので、手番を見なければ同じ歩を打てる。
    let mut book = entry("", &[("P*5e", 20)]);
    let recorded = "3k5/9/9/9/9/9/9/9/4K4 b Pp";
    book.key = Board::from_sfen(recorded).unwrap().0.key().unwrap();
    let reader = open(bytes(DB, &[book]));
    for (asked, playable) in [
        ("3k5/9/9/9/9/9/9/9/4K4 w Pp", false),
        ("3k5/9/9/9/9/9/9/9/3K5 b Pp", true),
    ] {
        let query = SimilarQuery::Position {
            sfen: asked.to_string(),
        };
        let found = search(&reader, &query, 1, 8);
        assert_eq!(found[0].sfen, recorded);
        let best = found[0].best.as_ref().unwrap();
        assert_eq!((best.value, best.playable), (Some(20), playable));
    }
}

#[test]
fn a_position_without_values_still_has_a_first_move() {
    let entries = [
        entry("7g7f", &[("3c3d", 0)]),
        entry("2g2f", &[("8c8d", NONE), ("3c3d", NONE)]),
        entry("5g5f", &[("8c8d", NONE), ("3c3d", 70)]),
    ];
    let reader = open(unscored(&entries));
    let found = search(&reader, &at("7g7f"), 2, 100);
    let mut best: Vec<_> = found
        .iter()
        .map(|position| position.best.as_ref().map(|best| (&*best.usi, best.value)))
        .collect();
    best.sort();
    assert_eq!(best, [Some(("3c3d", Some(-70))), Some(("8c8d", None))]);
}
