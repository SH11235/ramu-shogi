use book_wasm::wire::{AheadRequest, End};
use serde_json::json;

use crate::common::*;

/// 1 手目の▲7六歩と▲2六歩が、3 手目で同じ局面になる定跡。
fn transposing() -> Memory {
    open(bytes(
        YBB,
        &[
            entry("", &[("7g7f", 50), ("2g2f", 40), ("1g1f", 0)]),
            entry("7g7f", &[("3c3d", -50), ("8c8d", -60)]),
            entry("7g7f 3c3d", &[("2g2f", 50)]),
            entry("2g2f", &[("3c3d", -40)]),
            entry("2g2f 3c3d", &[("7g7f", 40)]),
            entry("7g7f 3c3d 2g2f", &[("8c8d", -50)]),
            entry("7g7f 3c3d 2g2f 8c8d", &[("2f2e", 50)]),
        ],
    ))
}

fn ahead(reader: &Memory, played: &str, ply: u32, usi: &str) -> serde_json::Value {
    let request = json!({
        "sfen": sfen(&played.split(' ').take(ply as usize).collect::<Vec<_>>().join(" ")),
        "line": line(played),
        "ply": ply,
    });
    let request: AheadRequest = serde_json::from_value(request).unwrap();
    serde_json::to_value(reader.ahead(&request, usi).unwrap()).unwrap()
}

#[test]
fn ahead_counts_the_moves_the_book_has_after_the_candidate() {
    let reader = transposing();
    // ☖3四歩 ☗2六歩 ☖8四歩 ☗2五歩 で定跡を出る。
    let long = json!({
        "usi": "7g7f", "count": 4, "replies": ["3c3d", "2g2f", "8c8d"], "end": "stop",
    });
    assert_eq!(ahead(&reader, "", 0, "7g7f"), long);
    let outside = json!({ "usi": "1g1f", "count": 0, "replies": [], "end": "stop" });
    assert_eq!(ahead(&reader, "", 0, "1g1f"), outside);
    // 手順の次の手なら、手順の局面を通っても合流とみなさない。
    assert_eq!(ahead(&reader, "7g7f 3c3d 2g2f", 0, "7g7f"), long);
}

#[test]
fn ahead_stops_where_it_joins_the_line() {
    let reader = transposing();
    let joined = json!({
        "usi": "2g2f", "count": 2, "replies": ["3c3d", "7g7f"], "end": "merge", "mergePly": 3,
    });
    assert_eq!(ahead(&reader, "7g7f 3c3d 2g2f 8c8d", 0, "2g2f"), joined);
    // 手順がそこまで届いていなければ、最後まで数える。
    assert_eq!(ahead(&reader, "7g7f 3c3d", 0, "2g2f")["end"], "stop");
    assert_eq!(ahead(&reader, "7g7f 3c3d", 0, "2g2f")["count"], 4);
}

#[test]
fn ahead_finds_repetitions_and_the_limit() {
    let rook = "2h3h 8b7b 3h2h 7b8b";
    let entries = [
        entry("", &[("2h3h", 0)]),
        entry("2h3h", &[("8b7b", 0)]),
        entry("2h3h 8b7b", &[("3h2h", 0)]),
        entry("2h3h 8b7b 3h2h", &[("7b8b", 0)]),
    ];
    let reader = open(bytes(DB, &entries));
    let found = ahead(&reader, "", 0, "2h3h");
    assert_eq!(
        (&found["count"], &found["end"]),
        (&json!(3), &json!("repetition"))
    );
    // 手順の前のほうへ戻るのも千日手で、合流ではない。
    let found = ahead(&reader, rook, 2, "3h2h");
    assert_eq!(
        (&found["count"], &found["end"]),
        (&json!(1), &json!("repetition"))
    );

    let request = json!({ "sfen": sfen(""), "line": line(""), "ply": 0, "limit": 2 });
    let request: AheadRequest = serde_json::from_value(request).unwrap();
    let found = reader.ahead(&request, "2h3h").unwrap();
    assert_eq!((found.count, found.end), (2, End::Limit));
    assert!(reader.ahead(&request, "2h2c").is_err());
}

#[test]
fn reaching_the_same_position_turned_round_is_a_repetition_and_not_a_merge() {
    let tempo = "5i5h 8b7b 5h4h 7b8b 4h5i";
    let entries = [
        entry("", &[("5i5h", 0)]),
        entry("5i5h", &[("8b7b", 0)]),
        entry("5i5h 8b7b", &[("5h4h", 0)]),
        entry("5i5h 8b7b 5h4h", &[("7b8b", 0)]),
        entry("5i5h 8b7b 5h4h 7b8b", &[("4h5i", 0)]),
    ];
    let reader = open(bytes(YBB, &entries));
    let found = ahead(&reader, "", 0, "5i5h");
    assert_eq!(
        (&found["count"], &found["end"]),
        (&json!(4), &json!("repetition"))
    );
    let result = reader.line(&line("5i5h"), 60).unwrap();
    assert_eq!(
        (result.positions.len(), result.end),
        (6, Some(End::Repetition))
    );
    assert_eq!(result.positions[5].position.sfen, sfen(tempo));
}

#[test]
fn lines_extend_with_the_best_moves() {
    let reader = transposing();
    let result = reader.line(&line("7g7f"), 60).unwrap();
    let usis: Vec<_> = result.positions.iter().map(|at| at.mv.as_deref()).collect();
    let played = ["7g7f", "3c3d", "2g2f", "8c8d", "2f2e"].map(Some);
    assert_eq!(usis, [&[None][..], &played].concat());
    assert_eq!(
        result.positions.iter().map(|at| at.ply).collect::<Vec<_>>(),
        [0, 1, 2, 3, 4, 5]
    );
    // 最後は、定跡に載っていない行き先。
    let known: Vec<_> = result
        .positions
        .iter()
        .map(|at| at.position.known)
        .collect();
    assert_eq!(known, [true, true, true, true, true, false]);
    assert_eq!((result.end, result.broken_at), (Some(End::Stop), None));

    let result = reader.line(&line("7g7f"), 2).unwrap();
    assert_eq!((result.positions.len(), result.end), (4, Some(End::Limit)));
    let result = reader.line(&line("7g7f"), 0).unwrap();
    assert_eq!((result.positions.len(), result.end), (2, None));
    let mut later = line("7g7f 3c3d");
    later.start = sfen("2g2f 8c8d");
    later.start_ply = 24;
    let result = serde_json::to_value(reader.line(&later, 0).unwrap()).unwrap();
    assert_eq!(result["positions"][2]["ply"], 26);
    assert_eq!(result["positions"][2]["move"], "3c3d");
    assert_eq!(result["positions"][2]["turn"], "sente");
}

#[test]
fn lines_stop_before_an_unplayable_move() {
    let reader = transposing();
    let result = reader.line(&line("7g7f 3c3d 7g7f 8c8d"), 60).unwrap();
    assert_eq!(result.positions.len(), 3);
    assert_eq!((result.broken_at, result.end), (Some(3), None));
}

#[test]
fn a_recorded_position_without_moves_is_told_from_one_outside_the_book() {
    let entries = [
        entry("", &[("7g7f", 0), ("2g2f", 0), ("5g5f", 0)]),
        entry("7g7f", &[]),
        entry("2g2f", &[("resign", 0)]),
    ];
    let reader = open(bytes(DB, &entries));
    for (usi, empty) in [("7g7f", true), ("2g2f", true), ("5g5f", false)] {
        let found = ahead(&reader, "", 0, usi);
        assert_eq!(
            (&found["count"], &found["end"]),
            (&json!(0), &json!("stop"))
        );
        assert_eq!(found.get("empty"), empty.then_some(&json!(true)));
    }
}
