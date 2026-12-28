use std::collections::HashSet;

use book_wasm::wire::{AheadMove, AheadRequest, BookLine, End};
use rshogi_book_file::book::{Entry, Row};
use rshogi_book_file::key::{Board, BookMove, MoveParts};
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

fn ahead_of(reader: &Memory, request: &AheadRequest, usi: &str) -> AheadMove {
    std::iter::repeat_with(|| reader.ahead(request, usi).unwrap())
        .find_map(|found| found)
        .unwrap()
}

fn whole_of(reader: &Memory, request: &AheadRequest, usi: &str) -> AheadMove {
    std::iter::repeat_with(|| reader.continuation(request, usi).unwrap())
        .find_map(|found| found)
        .unwrap()
}

fn ahead(reader: &Memory, played: &str, usi: &str) -> serde_json::Value {
    let request: AheadRequest = serde_json::from_value(json!({ "line": line(played) })).unwrap();
    serde_json::to_value(ahead_of(reader, &request, usi)).unwrap()
}

/// 並ぶ手ごとの、合流する相手の手と手数。
fn merges(reader: &Memory, line: &BookLine) -> Vec<(String, Option<(String, u32)>)> {
    let request = AheadRequest {
        line: line.clone(),
        limit: None,
    };
    let last = reader.line(line, 0).unwrap().positions.pop().unwrap();
    let rows = last.position.moves.into_iter().map(|mv| {
        let merge = ahead_of(reader, &request, &mv.usi).merge;
        (mv.usi, merge.map(|merge| (merge.usi, merge.ply)))
    });
    rows.collect()
}

fn expected(rows: &[(&str, Option<(&str, u32)>)]) -> Vec<(String, Option<(String, u32)>)> {
    let rows = rows.iter();
    rows.map(|(usi, merge)| {
        (
            usi.to_string(),
            merge.map(|(to, ply)| (to.to_string(), ply)),
        )
    })
    .collect()
}

const KINGS: &str = "4k4/9/9/9/9/9/9/9/4K4 b -";

fn from(start: &str) -> BookLine {
    BookLine {
        start: start.to_string(),
        start_ply: 0,
        moves: Vec::new(),
    }
}

/// `line` の後に `moves` を 1 手ずつ指した局面。
fn boards(line: &BookLine, moves: &[String]) -> Vec<Board> {
    let mut boards = vec![Board::from_sfen(&line.start).unwrap().0];
    for usi in line.moves.iter().chain(moves) {
        let board = boards[boards.len() - 1];
        let mv = BookMove::from_usi(usi);
        assert!(mv.legal(&board.position().unwrap()).is_some(), "{usi}");
        boards.push(board.play(mv).unwrap());
    }
    boards.split_off(line.moves.len() + 1)
}

/// `start` から `lines` の手順を進む定跡。同じ局面の手は、先に書いた手順のものほど上に並ぶ。
fn book_of(start: &str, lines: &[&str]) -> Vec<Entry> {
    let mut entries: Vec<Entry> = Vec::new();
    for (line, value) in lines.iter().zip((0..).map(|n: i32| -n)) {
        let moves: Vec<String> = line.split(' ').map(str::to_string).collect();
        let first = Board::from_sfen(start).unwrap().0;
        let reached = std::iter::once(first).chain(boards(&from(start), &moves));
        for (board, usi) in reached.zip(&moves) {
            let key = board.key().unwrap();
            let added = Entry {
                key,
                ..entry("", &[(usi, value)])
            };
            match entries.iter_mut().find(|entry| entry.key == key) {
                Some(entry) if entry.rows.iter().any(|row| row.mv.usi() == *usi) => {}
                Some(entry) => entry.rows.extend(added.rows),
                None => entries.push(added),
            }
        }
    }
    entries
}

#[test]
fn ahead_counts_the_moves_the_book_has_after_the_candidate() {
    let reader = transposing();
    // ☖3四歩 ☗2六歩 ☖8四歩 ☗2五歩 で定跡を出る。
    let long = json!({
        "usi": "7g7f", "count": 4, "replies": ["3c3d", "2g2f", "8c8d"], "end": "stop",
    });
    assert_eq!(ahead(&reader, "", "7g7f"), long);
    let outside = json!({ "usi": "1g1f", "count": 0, "replies": [], "end": "stop" });
    assert_eq!(ahead(&reader, "", "1g1f"), outside);
    // 1 位の手順と同じ局面を通っても、最後まで数える。
    let other = json!({
        "usi": "2g2f", "count": 4, "replies": ["3c3d", "7g7f", "8c8d"], "end": "stop",
        "merge": { "usi": "7g7f", "ply": 3, "count": 2 },
    });
    assert_eq!(ahead(&reader, "", "2g2f"), other);
}

#[test]
fn ahead_finds_repetitions_and_the_limit() {
    let entries = [
        entry("", &[("2h3h", 0)]),
        entry("2h3h", &[("8b7b", 0)]),
        entry("2h3h 8b7b", &[("3h2h", 0)]),
        entry("2h3h 8b7b 3h2h", &[("7b8b", 0)]),
    ];
    let reader = open(bytes(DB, &entries));
    let found = ahead(&reader, "", "2h3h");
    assert_eq!(
        (&found["count"], &found["end"]),
        (&json!(3), &json!("repetition"))
    );
    // 手順の前のほうへ戻るのも千日手。
    let found = ahead(&reader, "2h3h 8b7b", "3h2h");
    assert_eq!(
        (&found["count"], &found["end"]),
        (&json!(1), &json!("repetition"))
    );

    let request = json!({ "line": line(""), "limit": 2 });
    let request: AheadRequest = serde_json::from_value(request).unwrap();
    let limited = ahead_of(&reader, &request, "2h3h");
    assert_eq!((limited.count, limited.end), (2, End::Limit));
    assert!(reader.ahead(&request, "2h2c").is_err());
    let broken = AheadRequest {
        line: line("2h3h 2h3h"),
        limit: None,
    };
    assert!(reader.ahead(&broken, "8b7b").is_err());
}

#[test]
fn reaching_the_same_position_turned_round_is_a_repetition() {
    let tempo = "5i5h 8b7b 5h4h 7b8b 4h5i";
    let entries = [
        entry("", &[("5i5h", 0)]),
        entry("5i5h", &[("8b7b", 0)]),
        entry("5i5h 8b7b", &[("5h4h", 0)]),
        entry("5i5h 8b7b 5h4h", &[("7b8b", 0)]),
        entry("5i5h 8b7b 5h4h 7b8b", &[("4h5i", 0)]),
    ];
    let reader = open(bytes(YBB, &entries));
    let found = ahead(&reader, "", "5i5h");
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
        let found = ahead(&reader, "", usi);
        assert_eq!(
            (&found["count"], &found["end"]),
            (&json!(0), &json!("stop"))
        );
        assert_eq!(found.get("empty"), empty.then_some(&json!(true)));
    }
}

#[test]
fn a_line_merges_into_the_highest_row_it_meets() {
    // 3 つめは、3 手目で 2 つめと、5 手目で 1 つめと同じ局面になる。
    let lines = [
        "5i4h 5a5b 4h3g 5b5c 3g4f",
        "5i5h 5a5b 5h5g 5b5c 5g4f",
        "5i6h 5a5b 6h5g",
    ];
    for format in [DB, YBB] {
        let reader = open(bytes(format, &book_of(KINGS, &lines)));
        let top = Some(("5i4h", 5));
        let rows = [("5i4h", None), ("5i5h", top), ("5i6h", top)];
        assert_eq!(merges(&reader, &from(KINGS)), expected(&rows));
    }
}

#[test]
fn a_merge_is_told_by_the_ply_of_its_own_row() {
    // 遠回りした玉が、5 手目で、まっすぐ上がった 1 手目と同じ局面になる。
    let (long, short) = ("5i4h 5a4a 4h4i 4a5a 4i5h", "5i5h");
    let after = |lines: &[&str]| merges(&open(bytes(YBB, &book_of(KINGS, lines))), &from(KINGS));
    let rows = [("5i4h", None), ("5i5h", Some(("5i4h", 1)))];
    assert_eq!(after(&[long, short]), expected(&rows));
    let rows = [("5i5h", None), ("5i4h", Some(("5i5h", 5)))];
    assert_eq!(after(&[short, long]), expected(&rows));
}

#[test]
fn the_same_board_with_other_hands_or_the_other_turn_is_not_a_merge() {
    let start = "4k4/9/7r1/9/9/9/9/9/4K4 b P";
    let lines = ["P*2e 2c2e 5i4i 2e2c", "5i5h 2c3c 5h4i 3c2c"];
    let ends = lines.map(|line| {
        let moves: Vec<_> = line.split(' ').map(str::to_string).collect();
        boards(&from(start), &moves).pop().unwrap()
    });
    assert_eq!(ends[0].squares, ends[1].squares);
    let apart = [("P*2e", None), ("5i5h", None)];
    // 先後を入れ替えて盤を回すと同じになる局面へ、手番の違う形で着く。
    let turned = "4k4/9/9/9/9/9/9/4K4/9 b -";
    let turned_lines = ["5h5i 5a4b", "5h4h 5a4a 4h5i 4a5a"];
    let turned_apart = [("5h5i", None), ("5h4h", None)];
    for format in [DB, YBB] {
        let reader = open(bytes(format, &book_of(start, &lines)));
        assert_eq!(merges(&reader, &from(start)), expected(&apart));
        let reader = open(bytes(format, &book_of(turned, &turned_lines)));
        assert_eq!(merges(&reader, &from(turned)), expected(&turned_apart));
        let request = AheadRequest {
            line: from(turned),
            limit: None,
        };
        // 反転した向きで載っている局面から、もう 1 手進む。
        let replies = whole_of(&reader, &request, "5h4h").replies;
        assert_eq!(replies, ["5a4a", "4h5i", "4a5a", "5i6h"]);
    }
}

#[test]
fn lines_that_circle_back_only_merge_where_they_meet_on_the_way() {
    let lines = [
        "2h3h 8b7b 3h2h 7b8b",
        "2h4h 8b6b 4h2h 6b8b",
        "2h5h 8b7b 5h2h",
    ];
    let reader = open(bytes(YBB, &book_of(&sfen(""), &lines)));
    let rows = [("2h3h", None), ("2h4h", None), ("2h5h", Some(("2h3h", 3)))];
    assert_eq!(merges(&reader, &line("")), expected(&rows));
    let request = AheadRequest {
        line: line(""),
        limit: None,
    };
    for (usi, _) in rows {
        let found = whole_of(&reader, &request, usi);
        assert_eq!(
            (found.count, found.replies.len(), found.end),
            (3, 3, End::Repetition)
        );
    }
}

#[test]
fn added_moves_and_new_values_change_what_a_line_merges_into() {
    let entries = [
        entry("", &[("7g7f", 50), ("2g2f", 40)]),
        entry("7g7f", &[("3c3d", -50)]),
        entry("7g7f 3c3d", &[("2g2f", 50)]),
        entry("7g7f 3c3d 2g2f", &[("8c8d", -50)]),
        entry("2g2f", &[("3c3d", -40)]),
        entry("2g2f 3c3d", &[("6g6f", 40)]),
    ];
    for format in [DB, YBB] {
        let mut reader = open(propagated(format, &entries));
        let apart = [("7g7f", None), ("2g2f", None)];
        assert_eq!(merges(&reader, &line("")), expected(&apart));

        // 定跡の中へ進む手の値は、伝え直すと行き先から決まり、1 位が替わる。
        let step = step("2g2f 3c3d", "7g7f", Some(0));
        reader.set_added(&[step]).unwrap();
        assert_eq!(merges(&reader, &line("")), expected(&apart));
        let values = reader.preview(1000).unwrap().values;
        reader.set_values(&values).unwrap();
        let joined = [("7g7f", None), ("2g2f", Some(("7g7f", 3)))];
        assert_eq!(merges(&reader, &line("")), expected(&joined));

        reader.set_added(&[]).unwrap();
        assert_eq!(merges(&reader, &line("")), expected(&apart));
    }
}

#[test]
fn a_move_out_of_the_book_can_merge_into_any_row() {
    let reader = open(bytes(
        YBB,
        &book_of(KINGS, &["5i4h 5a4a 4h4i 4a5a 4i5h", "5i6h"]),
    ));
    let request = AheadRequest {
        line: from(KINGS),
        limit: None,
    };
    let merge = ahead_of(&reader, &request, "5i5h").merge.unwrap();
    assert_eq!((&*merge.usi, merge.ply, merge.count), ("5i4h", 1, 0));
    assert_eq!(ahead_of(&reader, &request, "5i4i").merge, None);
}

#[test]
fn each_call_walks_one_row_and_yields() {
    let reader = transposing();
    let request = AheadRequest {
        line: line(""),
        limit: None,
    };
    // 上の 2 手をたどる間に、ほかの要求を受け取れる。
    for _ in 0..2 {
        assert!(reader.ahead(&request, "1g1f").unwrap().is_none());
    }
    assert!(reader.ahead(&request, "1g1f").unwrap().is_some());
    assert!(reader.ahead(&request, "2g2f").unwrap().is_some());
}

#[test]
fn a_dropped_piece_is_the_same_move_with_or_without_the_promotion_mark() {
    let start = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
    let mut entries = book_of(start, &["5i5h", "G*5e 5a4a"]);
    let rows = entries.iter_mut().flat_map(|entry| &mut entry.rows);
    let marked = rows.filter(|row| matches!(row.mv.parts(), Some(MoveParts::Drop { .. })));
    for Row { mv, .. } in marked {
        *mv = BookMove::from_raw(mv.raw() | 1 << 15);
    }
    let reader = open(bytes(YBB, &entries));
    // 別の手とみなすと、並んでいる自分自身に合流する。
    let rows = [("5i5h", None), ("G*5e", None)];
    assert_eq!(merges(&reader, &from(start)), expected(&rows));
}

#[test]
fn the_whole_continuation_goes_past_the_limit_but_merges_the_same() {
    let reader = transposing();
    for (limit, merges) in [(2, true), (1, false)] {
        let request = AheadRequest {
            line: line(""),
            limit: Some(limit),
        };
        let short = ahead_of(&reader, &request, "2g2f");
        assert_eq!((short.count, short.end), (limit, End::Limit));
        let all = whole_of(&reader, &request, "2g2f");
        assert_eq!((all.count, all.end), (4, End::Stop));
        assert_eq!(all.replies, ["3c3d", "7g7f", "8c8d", "2f2e"]);
        assert_eq!((short.merge.is_some(), &short.merge), (merges, &all.merge));
    }

    // 省いたときの上限を超える 1 本道。
    let mut board = hirate();
    let mut seen = HashSet::new();
    let mut path: Vec<String> = Vec::new();
    while path.len() < 70 {
        seen.extend([board.sfen(), board.flipped().sfen()]);
        let spread = spread_from(board, 1);
        let mut moves = spread[0].rows.iter().map(|row| row.mv);
        let next = moves.find(|mv| !seen.contains(&board.play(*mv).unwrap().sfen()));
        path.push(next.unwrap().usi());
        board = board.play(next.unwrap()).unwrap();
    }
    let reader = open(bytes(YBB, &book_of(&sfen(""), &[&path.join(" ")])));
    let request = AheadRequest {
        line: line(""),
        limit: None,
    };
    let short = ahead_of(&reader, &request, &path[0]);
    assert_eq!((short.count, short.end), (60, End::Limit));
    let all = whole_of(&reader, &request, &path[0]);
    assert_eq!((all.count, all.end), (69, End::Stop));
    assert_eq!(
        (&all.replies[..], &all.replies[..3]),
        (&path[1..], &short.replies[..])
    );
}

/// 全部の行の、長さ・合流・全部の続き・延ばした手順が食い違わないことを確かめる。
fn check_rows(reader: &Memory, line: &BookLine) -> Vec<AheadMove> {
    let request = AheadRequest {
        line: line.clone(),
        limit: None,
    };
    let last = reader.line(line, 0).unwrap().positions.pop().unwrap();
    let mut above: Vec<(String, HashSet<String>)> = Vec::new();
    let mut found_all = Vec::new();
    for mv in last.position.moves {
        let all = whole_of(reader, &request, &mv.usi);
        let short = ahead_of(reader, &request, &mv.usi);
        let first = all.replies.iter().take(3).cloned().collect();
        assert_eq!(all.replies.len() as u32, all.count);
        assert_eq!(
            short,
            AheadMove {
                replies: first,
                ..all.clone()
            }
        );

        let mut longer = line.clone();
        longer.moves.push(mv.usi.clone());
        if (all.count, all.end) != (0, End::Repetition) {
            let extended = reader.line(&longer, 1000).unwrap();
            let moves = extended.positions.into_iter().skip(longer.moves.len() + 1);
            let moves: Vec<_> = moves.filter_map(|at| at.mv).collect();
            assert_eq!((moves, extended.end), (all.replies.clone(), Some(all.end)));
        }

        let moves = [std::slice::from_ref(&mv.usi), &all.replies].concat();
        let mut reached: Vec<_> = boards(line, &moves).iter().map(Board::sfen).collect();
        if all.end == End::Repetition {
            reached.pop();
        }
        let expected = above.iter().find_map(|(usi, met)| {
            let count = reached.iter().position(|sfen| met.contains(sfen))? as u32;
            let ply = line.start_ply + line.moves.len() as u32 + 1 + count;
            Some((usi.clone(), ply, count))
        });
        let merge = all.merge.clone();
        assert_eq!(merge.map(|at| (at.usi, at.ply, at.count)), expected);
        above.push((mv.usi, reached.into_iter().collect()));
        found_all.push(all);
    }
    found_all
}

#[test]
fn lengths_merges_and_whole_continuations_never_disagree() {
    let mut entries = spread_from(Board::from_sfen(KINGS).unwrap().0, 1500);
    let mut seed = 7u32;
    for row in entries.iter_mut().flat_map(|entry| &mut entry.rows) {
        seed = seed.wrapping_mul(48_271) % 0x7fff_ffff;
        row.value = (seed % 201) as i32 - 100;
    }
    let mut found = Vec::new();
    for format in [DB, YBB] {
        let mut reader = open(bytes(format, &entries));
        for is_added in [false, true] {
            if is_added {
                let steps = ["5i4h", "5i5h", "5i6h"].map(|usi| {
                    let board = boards(&from(KINGS), &[usi.to_string()])[0];
                    let mv = spread_from(board, 1)[0].rows[0].mv;
                    book_wasm::wire::AddedStep {
                        sfen: board.sfen(),
                        ply: 1,
                        usi: mv.usi(),
                        ..step("", "7g7f", Some(-200))
                    }
                });
                reader.set_added(&steps).unwrap();
            }
            for moves in [
                vec![],
                vec!["5i4h", "5a5b"],
                vec!["5i5h", "5a4a", "5h5g", "4a4b"],
            ] {
                let mut line = from(KINGS);
                line.start_ply = 6;
                line.moves = moves.into_iter().map(str::to_string).collect();
                found.extend(check_rows(&reader, &line));
            }
        }
    }
    let count = |is: fn(&AheadMove) -> bool| found.iter().filter(|found| is(found)).count();
    let circles = count(|found| found.end == End::Repetition);
    let merged = count(|found| found.merge.is_some());
    assert!(
        circles > 0 && merged > 0 && merged < found.len(),
        "{circles} {merged}"
    );
}
