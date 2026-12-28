use std::ops::ControlFlow;

use book_wasm::added::{Added, read_added, write_added};
use book_wasm::export::Scope;
use book_wasm::failure::Code;
use book_wasm::reader::{PreviewResult, PreviewStatus};
use book_wasm::wire::{AddedStep, Origin};
use rshogi_book_file::book::{BookFile, Format};

use crate::common::*;

fn small(format: Format) -> Memory {
    open(propagated(
        format,
        &[
            entry("", &[("7g7f", 0), ("2g2f", 30)]),
            entry("7g7f", &[("3c3d", -50)]),
        ],
    ))
}

fn connected(preview: &PreviewResult) -> Vec<bool> {
    preview.steps.iter().map(|step| step.connected).collect()
}

fn step_values(preview: &PreviewResult) -> Vec<Option<i64>> {
    preview.steps.iter().map(|step| step.value).collect()
}

#[test]
fn added_moves_overlay_the_book() {
    let mut reader = small(DB);
    let steps = [
        step("", "1g1f", Some(10)),
        step("", "2g2f", Some(80)),
        // 行き先が定跡にある手の値は、行き先から決まる。
        step("", "7g7f", Some(999)),
        step("7g7f", "8c8d", Some(-30)),
        step("2g2f", "8c8d", Some(70)),
    ];
    reader.set_added(&steps).unwrap();
    let position = reader.position(&sfen("")).unwrap();
    let moves: Vec<_> = position
        .moves
        .iter()
        .map(|mv| (&*mv.usi, mv.value, mv.depth, mv.origin))
        .collect();
    assert_eq!(
        moves,
        [
            ("7g7f", Some(50), 10, Origin::Book),
            // この手の行き先は、足した手で定跡に入った。
            ("2g2f", Some(30), 10, Origin::Book),
            ("1g1f", Some(10), 20, Origin::Added),
        ]
    );
    assert_eq!(
        values(&reader, "7g7f"),
        pairs(&[("8c8d", Some(-30)), ("3c3d", Some(50))])
    );
    let new = reader.position(&sfen("2g2f")).unwrap();
    assert_eq!((new.known, new.moves[0].origin), (true, Origin::Added));

    reader.set_added(&steps[..2]).unwrap();
    let revised = &reader.position(&sfen("")).unwrap().moves[0];
    assert_eq!(
        (&*revised.usi, revised.value, revised.depth, revised.origin),
        ("2g2f", Some(80), 20, Origin::Revised)
    );
    reader.set_added(&[]).unwrap();
    assert_eq!(
        values(&reader, ""),
        pairs(&[("7g7f", Some(50)), ("2g2f", Some(30))])
    );
}

#[test]
fn previewed_values_reach_the_opening() {
    for format in [DB, YBB] {
        let mut reader = small(format);
        let steps = [
            step("7g7f", "8c8d", None),
            step("7g7f 8c8d", "2g2f", Some(-200)),
        ];
        reader.set_added(&steps).unwrap();
        // 途中の手は、伝え直すまで値が無く、最後に並ぶ。
        let before = [("3c3d", Some(50)), ("8c8d", None)];
        assert_eq!(values(&reader, "7g7f"), pairs(&before));

        let preview = reader.preview(4000).unwrap();
        assert_eq!(preview.status, PreviewStatus::Ready);
        assert_eq!(preview.changed_positions, Some(2));
        assert_eq!(connected(&preview), [true, true]);
        assert_eq!(step_values(&preview), [Some(-200), Some(-200)]);
        reader.set_values(&preview.values).unwrap();
        assert_eq!(
            values(&reader, ""),
            pairs(&[("2g2f", Some(30)), ("7g7f", Some(-200))])
        );
        assert_eq!(
            values(&reader, "7g7f"),
            pairs(&[("8c8d", Some(-200)), ("3c3d", Some(50))])
        );
        assert_eq!(
            reader.line(&line(""), 60).unwrap().positions[1]
                .mv
                .as_deref(),
            Some("2g2f")
        );
        let origins = |line: &str| {
            let moves = reader.position(&sfen(line)).unwrap().moves;
            moves.into_iter().map(|mv| mv.origin).collect::<Vec<_>>()
        };
        assert_eq!(origins(""), [Origin::Book, Origin::Book]);
        assert_eq!(origins("7g7f"), [Origin::Added, Origin::Book]);
        let replaced = |line: &str| {
            let moves = reader.position(&sfen(line)).unwrap().moves;
            moves.into_iter().map(|mv| mv.before).collect::<Vec<_>>()
        };
        assert_eq!(replaced(""), [None, Some(50)]);
        assert_eq!(replaced("7g7f"), [None, None]);

        // 先後を入れ替えた局面から引いても、その向きの値になる。
        let mirror = after("").flipped().sfen();
        let mirrored = reader.position(&mirror).unwrap().moves;
        assert_eq!(
            (mirrored[1].value, mirrored[1].before),
            (Some(200), Some(-50))
        );

        reader.set_values("").unwrap();
        assert_eq!(values(&reader, "7g7f"), pairs(&before));
    }
}

/// 取り消した手が、値を替えたままに見えたり、替えていない手の値まで元へ戻って見えたりしない。
#[test]
fn values_stay_until_they_are_solved_again() {
    for format in [DB, YBB] {
        let entries = [
            entry("", &[("7g7f", 0), ("2g2f", 30)]),
            entry("7g7f", &[("3c3d", 0), ("8c8d", -45)]),
            entry("7g7f 3c3d", &[("2g2f", 50), ("6g6f", 20)]),
        ];
        let mut reader = open(propagated(format, &entries));
        let solve = |reader: &mut Memory| {
            let preview = reader.preview(4000).unwrap();
            reader.set_values(&preview.values).unwrap();
        };
        let steps = [
            step("7g7f 3c3d", "2g2f", Some(-10)),
            step("7g7f 3c3d", "1g1f", Some(-40)),
            step("7g7f", "9c9d", Some(70)),
        ];
        reader.set_added(&steps).unwrap();
        solve(&mut reader);
        let first = pairs(&[("2g2f", Some(30)), ("7g7f", Some(20))]);
        assert_eq!(values(&reader, ""), first);

        // 値を替え直した局面では、替えた手の値だけが、替えたものになる。
        let mut revised = steps.to_vec();
        revised.push(step("7g7f 3c3d", "6g6f", Some(5)));
        reader.set_added(&revised).unwrap();
        assert_eq!(values(&reader, ""), first);
        assert_eq!(
            values(&reader, "7g7f 3c3d"),
            pairs(&[("6g6f", Some(5)), ("2g2f", Some(-10)), ("1g1f", Some(-40))])
        );
        // 行き先が定跡にある手の値は、行き先から決まる。値を替えても、伝え直した値のままにする。
        let mut inside = steps.to_vec();
        inside.push(step("", "7g7f", Some(99)));
        reader.set_added(&inside).unwrap();
        assert_eq!(values(&reader, ""), first);
        reader.set_added(&revised).unwrap();
        solve(&mut reader);
        assert_eq!(
            values(&reader, ""),
            pairs(&[("2g2f", Some(30)), ("7g7f", Some(5))])
        );

        // 手が減っても、残った手の値を取り違えない。
        reader.set_added(&revised[2..]).unwrap();
        assert_eq!(
            values(&reader, "7g7f 3c3d"),
            pairs(&[("2g2f", Some(50)), ("6g6f", Some(5))])
        );
        assert_eq!(
            values(&reader, "7g7f"),
            pairs(&[("3c3d", Some(5)), ("8c8d", Some(45)), ("9c9d", Some(70))])
        );
        // 全部を取り消した後に足した手へ、取り消す前の値を持ち越さない。
        for steps in [&[][..], &[step("2g2f", "3c3d", Some(0))]] {
            reader.set_added(steps).unwrap();
            assert_eq!(
                values(&reader, ""),
                pairs(&[("7g7f", Some(45)), ("2g2f", Some(30))])
            );
        }
    }
}

/// 値の並んだ手は、書き出しで 1 低く書かれる。見せる値は、行き先の値と合わせる。
#[test]
fn moves_of_the_same_value_are_shown_with_the_same_value() {
    for format in [DB, YBB] {
        let entries = [
            entry("", &[("7g7f", 0), ("2g2f", 0), ("5g5f", 20)]),
            entry("7g7f", &[("3c3d", -50)]),
            entry("2g2f", &[("8c8d", -40)]),
        ];
        let mut reader = open(propagated(format, &entries));
        let steps = [
            step("2g2f", "8c8d", Some(30)),
            step("7g7f", "3c3d", Some(30)),
            step("", "1g1f", Some(30)),
            step("", "9g9f", Some(29)),
        ];
        reader.set_added(&steps).unwrap();
        let preview = reader.preview(4000).unwrap();
        assert_eq!(
            step_values(&preview),
            [Some(30), Some(30), Some(30), Some(29)]
        );
        reader.set_values(&preview.values).unwrap();
        let mut shown = values(&reader, "");
        shown.sort();
        let expected = [
            ("1g1f", Some(30)),
            ("2g2f", Some(30)),
            ("5g5f", Some(20)),
            ("7g7f", Some(30)),
            ("9g9f", Some(29)),
        ];
        assert_eq!(shown, pairs(&expected));

        // 元の値へ戻った手に、替わった印を残さない。
        let back = [step("2g2f", "8c8d", Some(50))];
        reader.set_added(&back).unwrap();
        let preview = reader.preview(4000).unwrap();
        reader.set_values(&preview.values).unwrap();
        let moves = reader.position(&sfen("")).unwrap().moves;
        let before: Vec<_> = moves
            .iter()
            .map(|mv| (&*mv.usi, mv.value, mv.before))
            .collect();
        assert_eq!(
            before,
            [
                ("7g7f", Some(50), None),
                ("2g2f", Some(50), Some(40)),
                ("5g5f", Some(20), None),
            ]
        );

        // 書き出した定跡を開いても、同じに見える。
        let mut out = Vec::new();
        let go_on = &mut |_, _, _| ControlFlow::Continue(());
        reader
            .export(Scope::Partial, &mut out, go_on)
            .unwrap()
            .unwrap();
        assert_eq!(values(&open(out), ""), values(&reader, ""));
    }
}

/// 値の並んだ手を両方とも替えたら、替える前の値も、並んだ同じ値で見せる。
#[test]
fn replaced_values_of_the_same_value_are_shown_with_the_same_value() {
    for format in [DB, YBB] {
        let entries = [
            entry("", &[("7g7f", 0), ("2g2f", 0)]),
            entry("7g7f", &[("3c3d", -50)]),
            entry("2g2f", &[("8c8d", -50)]),
        ];
        let mut reader = open(propagated(format, &entries));
        reader
            .set_added(&[
                step("7g7f", "3c3d", Some(30)),
                step("2g2f", "8c8d", Some(20)),
            ])
            .unwrap();
        let preview = reader.preview(4000).unwrap();
        reader.set_values(&preview.values).unwrap();
        let moves = reader.position(&sfen("")).unwrap().moves;
        let shown: Vec<_> = moves.iter().map(|mv| (mv.value, mv.before)).collect();
        assert_eq!(shown, [(Some(30), Some(50)), (Some(20), Some(50))]);
    }
}

/// 値の無い手の先を足して、その手の値がちょうど 0 に決まったら、値の無い手と見せない。
#[test]
fn a_solved_zero_is_not_shown_as_a_missing_value() {
    let book = format!(
        "#YANEURAOU-DB2016 1.00\nsfen {}\n7g7f none none\n2g2f none -5\n",
        sfen("")
    );
    let mut reader = open(book.into_bytes());
    assert_eq!(
        values(&reader, ""),
        pairs(&[("2g2f", Some(-5)), ("7g7f", None)])
    );
    reader.set_added(&[step("7g7f", "3c3d", Some(0))]).unwrap();
    let preview = reader.preview(4000).unwrap();
    reader.set_values(&preview.values).unwrap();
    assert_eq!(
        values(&reader, ""),
        pairs(&[("7g7f", Some(0)), ("2g2f", Some(-5))])
    );
}

#[test]
fn preview_is_skipped_when_the_book_cannot_be_solved_in_part() {
    let mut reader = small(DB);
    reader
        .set_added(&[step("7g7f", "8c8d", Some(-200))])
        .unwrap();
    let skipped = reader.preview(0).unwrap();
    assert_eq!(
        serde_json::to_string(&skipped).unwrap(),
        r#"{"status":"skipped","changedPositions":null,"values":"","steps":[{"connected":true,"value":-200,"known":true,"before":null}]}"#
    );
    // 値が伝わっていない定跡。
    let entries = [entry("", &[("7g7f", 0)]), entry("7g7f", &[("3c3d", -50)])];
    let mut reader = open(bytes(DB, &entries));
    assert!(!reader.checked().unwrap().propagated);
    reader
        .set_added(&[step("7g7f", "8c8d", Some(-200))])
        .unwrap();
    assert_eq!(reader.preview(4000).unwrap().status, PreviewStatus::Skipped);
    // 足した手が無ければ、変わる局面も無い。
    reader.set_added(&[]).unwrap();
    assert_eq!(reader.preview(4000).unwrap().changed_positions, Some(0));
}

#[test]
fn connected_follows_added_moves_from_the_book() {
    let mut reader = small(YBB);
    let steps = [
        // 途中の手だけで元の定跡とつながる先。
        step("7g7f 8c8d 2g2f", "8d8e", Some(0)),
        step("7g7f", "8c8d", None),
        step("7g7f 8c8d", "2g2f", None),
        // 定跡の手の行き先。
        step("2g2f", "3c3d", Some(0)),
        // どこからもつながらない局面と、その先。
        step("1g1f 1c1d", "9g9f", None),
        step("1g1f 1c1d 9g9f", "9c9d", Some(0)),
        // 元の定跡を反転した局面。
        step("5i5h 8b7b 5h4h 7b8b 4h5i", "5c5d", Some(0)),
    ];
    reader.set_added(&steps).unwrap();
    let preview = reader.preview(4000).unwrap();
    assert_eq!(
        connected(&preview),
        [true, true, true, true, false, false, true]
    );
}

/// 値の向きは、足した手と同じくプラスが先手良し。
#[test]
fn a_step_tells_what_the_book_had_before() {
    for format in [DB, YBB] {
        let mut reader = small(format);
        let steps = [
            step("", "2g2f", Some(80)),
            step("", "1g1f", Some(10)),
            step("7g7f", "3c3d", Some(90)),
            step("2g2f", "8c8d", Some(70)),
            // `2g2f` を反転した手。
            step(LOSE_A_TEMPO, "8c8d", Some(-15)),
        ];
        reader.set_added(&steps).unwrap();
        let preview = reader.preview(4000).unwrap();
        let had: Vec<_> = preview
            .steps
            .iter()
            .map(|step| (step.known, step.before.map(|mv| mv.value)))
            .collect();
        let expected = [
            (true, Some(Some(30))),
            (true, None),
            (true, Some(Some(50))),
            (false, None),
            (true, Some(Some(-30))),
        ];
        assert_eq!(had, expected);
    }
}

#[test]
fn unplayable_steps_are_refused_and_keep_what_was_there() {
    let mut reader = small(DB);
    reader.set_added(&[step("", "1g1f", Some(10))]).unwrap();
    let mut wrong = step("", "1g1f", Some(0));
    wrong.usi = "1g1e".to_string();
    assert_eq!(reader.set_added(&[wrong]), Err(Code::BadRequest.into()));
    let far = step("7g7f", "8c8d", Some(i64::from(i32::MIN)));
    assert_eq!(reader.set_added(&[far]), Err(Code::BadRequest.into()));
    assert_eq!(reader.set_values("[[1]]"), Err(Code::BadRequest.into()));
    assert_eq!(reader.position(&sfen("")).unwrap().moves.len(), 3);
}

#[test]
fn values_that_do_not_fit_the_format_are_refused() {
    let edge = i64::from(i16::MAX);
    let set = |format, value| {
        let mut reader = small(format);
        reader.set_added(&[step("", "1g1f", Some(value))])
    };
    for value in [-edge, edge] {
        assert_eq!(set(YBB, value), Ok(vec![true]));
        // 丸めると、`.db` で違う値だった手が同じ値になる。
        let over = value + value.signum();
        assert_eq!(set(YBB, over), Err(Code::OutOfRange.into()));
        assert_eq!(set(DB, over), Ok(vec![true]));
    }
}

#[test]
fn added_moves_survive_a_file() {
    let steps = [
        step("", "2g2f", Some(12)),
        step("2g2f", "8c8d", Some(-34)),
        step("2g2f 8c8d", "2f2e", Some(-56)),
    ];
    let book = BookFile::open(bytes(DB, &[])).unwrap();
    let file = write_added(&book, &steps).unwrap();
    assert_eq!(read_added(&book, &file).unwrap(), steps);
    // 値の決まらない手は、線の途中でも最後でも、値の無いまま戻る。
    let unsettled = [
        step("", "9g9f", None),
        step("9g9f", "8c8d", Some(-300)),
        step("9g9f 8c8d", "9f9e", None),
    ];
    let file = write_added(&book, &unsettled).unwrap();
    assert_eq!(read_added(&book, &file).unwrap(), unsettled);
    let lines = String::from_utf8(file.clone()).unwrap();
    let row = lines.lines().find(|line| line.starts_with("9g9f"));
    assert_eq!(row, Some("9g9f none none 20 1"));
    // 定跡としても開け、値のある手だけのファイルは、定跡を書く道具と同じ中身になる。
    assert_eq!(values(&open(file), ""), pairs(&[("9g9f", None)]));
    let file = write_added(&book, &steps).unwrap();
    let mut entries = [
        entry("", &[("2g2f", 12)]),
        entry("2g2f", &[("8c8d", 34)]),
        entry("2g2f 8c8d", &[("2f2e", -56)]),
    ];
    for entry in &mut entries {
        entry.rows[0].depth = 20;
    }
    assert_eq!(file, bytes(DB, &entries));
    let nothing = write_added(&book, &[]).unwrap();
    assert!(read_added(&book, &nothing).unwrap().is_empty());
    for other in [&b""[..], b"not a book", &bytes(YBB, &[])] {
        assert_eq!(read_added(&book, other), Err(Code::NotBook.into()));
    }
}

/// 値の無い手で終わる、利用者の持ってきた `.db`。
#[test]
fn moves_without_a_value_never_hide_a_value() {
    let file = |rows: &str| {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {} 1\n{rows}", sfen(""));
        text.into_bytes()
    };
    let book = || bytes(DB, &[entry("", &[("7g7f", 50), ("2g2f", 30)])]);
    let read = |rows: &str| read_added(&BookFile::open(book()).unwrap(), &file(rows)).unwrap();
    let steps = read("1g1f none none 7 3\n9g9f none 40 8 4\n9g9f none none 9 5\n");
    let kept = |step: &AddedStep| (step.value, step.depth, step.count);
    let kept: Vec<_> = steps.iter().map(kept).collect();
    assert_eq!(kept, [(None, 7, 3), (Some(40), 8, 4)]);
    let again = write_added(&BookFile::open(book()).unwrap(), &steps).unwrap();
    let lines = String::from_utf8(again).unwrap();
    let rows: Vec<_> = lines.lines().skip(3).collect();
    assert_eq!(rows, ["1g1f none none 7 3", "9g9f none 40 8 4"]);

    let mut reader = open(book());
    reader.set_added(&steps).unwrap();
    let expected = [("7g7f", Some(50)), ("9g9f", Some(40)), ("2g2f", Some(30))];
    assert_eq!(values(&reader, "")[..3], pairs(&expected));
    assert_eq!(values(&reader, "")[3..], pairs(&[("1g1f", None)]));
    // 元の定跡にある手の値も隠さない。
    reader.set_added(&read("7g7f none none 7 3\n")).unwrap();
    let expected = [("7g7f", Some(50)), ("2g2f", Some(30))];
    assert_eq!(values(&reader, ""), pairs(&expected));
}

/// 元の定跡にもある手を、値の無いまま足す。
#[test]
fn moves_without_a_value_never_replace_the_moves_of_the_book() {
    for format in [DB, YBB] {
        let mut reader = small(format);
        let shown = |reader: &Memory| ["", "7g7f"].map(|line| values(reader, line));
        let before = shown(&reader);
        let steps = [
            step("7g7f", "3c3d", None),
            step("", "7g7f", None),
            // `2g2f` を反転した手。
            step(LOSE_A_TEMPO, "8c8d", None),
        ];
        let used = reader.set_added(&steps);
        assert_eq!(shown(&reader), before);
        assert_eq!(used, Ok(vec![false; 3]));
        let preview = reader.preview(4000).unwrap();
        assert_eq!(preview.changed_positions, Some(0));
        assert_eq!(connected(&preview), [true; 3]);
        assert_eq!(step_values(&preview), [Some(50), Some(50), Some(-30)]);

        // 先に足した手が続けば、値はそこから決まる。
        let [first, second, third] = steps;
        let last = step("7g7f 3c3d", "2g2f", Some(-5));
        let steps = [first, second, third, last];
        assert_eq!(reader.set_added(&steps), Ok(vec![true, true, false, true]));
        let preview = reader.preview(4000).unwrap();
        assert_eq!(
            step_values(&preview),
            [Some(-5), Some(-5), Some(-30), Some(-5)]
        );
    }
}

/// 元の定跡にある手をたどる、値の無い `.db`。
#[test]
fn a_line_without_values_is_read_only_where_it_leaves_the_book() {
    let circle = ["5i5h", "5a5b", "5h5i", "5b5a"];
    let played = |plies: usize| circle[..plies].join(" ");
    let mut entries: Vec<_> = (0..4)
        .map(|plies| entry(&played(plies), &[(circle[plies], 0)]))
        .collect();
    entries[0].rows.extend(entry("", &[("7g7f", 0)]).rows);
    entries.push(entry("7g7f", &[("3c3d", -50)]));
    let book = BookFile::open(bytes(DB, &entries)).unwrap();
    let read = |steps: &[AddedStep]| {
        let file = write_added(&book, steps).unwrap();
        read_added(&book, &file).unwrap()
    };
    let line = [
        step("", "7g7f", None),
        step("7g7f", "3c3d", None),
        step("7g7f 3c3d", "2g2f", None),
    ];
    assert_eq!(read(&line[..2]), []);
    assert_eq!(read(&line), line);
    // 元の定跡の中だけを回る手順は、先が続いても、足す手が無い。
    let around: Vec<_> = (0..4)
        .map(|plies| step(&played(plies), circle[plies], None))
        .collect();
    assert_eq!(read(&around), []);
}

#[test]
fn values_changed_on_both_sides_of_a_position_stay_apart() {
    let mut steps = [
        step("", "7g7f", Some(80)),
        step(LOSE_A_TEMPO, "3c3d", Some(-110)),
    ];
    for _ in 0..2 {
        steps.reverse();
        for format in [DB, YBB] {
            let mut reader = open(both_ways(format));
            reader.set_added(&steps).unwrap();
            let preview = reader.preview(4000).unwrap();
            assert_eq!(preview.changed_positions, Some(2));
            for values_of_preview in ["", &preview.values] {
                reader.set_values(values_of_preview).unwrap();
                let expected = pairs(&[("7g7f", Some(80)), ("2g2f", Some(20))]);
                assert_eq!(values(&reader, ""), expected);
                let expected = pairs(&[("3c3d", Some(-110)), ("8c8d", Some(-5))]);
                assert_eq!(values(&reader, LOSE_A_TEMPO), expected);
            }
            for line in ["", LOSE_A_TEMPO] {
                let moves = reader.position(&sfen(line)).unwrap().moves;
                let origins: Vec<_> = moves.iter().map(|mv| mv.origin).collect();
                assert_eq!(origins, [Origin::Revised, Origin::Book]);
            }
        }
    }
}

#[test]
fn moves_added_to_both_sides_are_settled_on_their_own_side() {
    let steps = steps_on_both_sides();
    for format in [DB, YBB] {
        let mut reader = open(both_ways(format));
        reader.set_added(&steps).unwrap();
        let side = |reader: &Memory, line, usi| {
            let found = values(reader, line).into_iter().find(|(mv, _)| mv == usi);
            found.unwrap().1
        };
        let all = |reader: &Memory| {
            [("", "1g1f"), (LOSE_A_TEMPO, "9c9d"), (LOSE_A_TEMPO, "5c5d")]
                .map(|(line, usi)| side(reader, line, usi))
        };
        assert_eq!(all(&reader), [None, Some(-70), None]);
        let preview = reader.preview(4000).unwrap();
        assert_eq!(connected(&preview), [true; 5]);
        let expected = [Some(-60), Some(-60), Some(60), Some(40), Some(40)];
        assert_eq!(step_values(&preview), expected);
        reader.set_values(&preview.values).unwrap();
        // 反転した 2 つの手は同じ局面へ進む。
        assert_eq!(all(&reader), [Some(-60), Some(60), Some(40)]);

        // 伝え直さないときは、値の無い手だけを埋める。
        let book = BookFile::open(both_ways(format)).unwrap();
        let filled = Added::new(&book, &steps).unwrap().filled(&book).unwrap();
        let rows = |line| {
            let found = filled.find_either(&book, &after(line).key().unwrap());
            let rows = found.unwrap().unwrap().entry.rows;
            let rows = rows.iter().map(|row| (row.mv.usi(), row.value));
            rows.collect::<Vec<_>>()
        };
        // 手番側から見た値。
        assert_eq!(rows(""), [("1g1f".to_string(), -60)]);
        assert_eq!(
            rows(LOSE_A_TEMPO),
            [("9c9d".to_string(), 70), ("5c5d".to_string(), -40)]
        );
    }
}

#[test]
fn a_file_of_added_moves_keeps_both_sides() {
    let steps = steps_on_both_sides();
    let sorted = |steps: &[AddedStep]| {
        let mut steps = steps.to_vec();
        steps.sort_by_key(|step| (step.sfen.clone(), step.usi.clone()));
        steps
    };
    let book = BookFile::open(both_ways(DB)).unwrap();
    let file = write_added(&book, &steps).unwrap();
    let read = read_added(&book, &file).unwrap();
    assert_eq!(sorted(&read), sorted(&steps));
    let show = |bytes: Vec<u8>, steps: &[AddedStep]| {
        let mut reader = open(bytes);
        reader.set_added(steps).unwrap();
        ["", LOSE_A_TEMPO, "1g1f"].map(|line| values(&reader, line))
    };
    assert_eq!(show(both_ways(DB), &read), show(both_ways(DB), &steps));

    // 片方の向きしか無い定跡に足せば、1 つの局面にまとまる。
    let one_way = || propagated(DB, &[entry("", &[("7g7f", 30)])]);
    let [front, back, _] = show(one_way(), &read);
    let expected = ["7g7f", "1g1f", "5g5f"];
    assert!(
        front.len() == 3
            && expected
                .iter()
                .all(|usi| front.iter().any(|(mv, _)| mv == usi))
    );
    assert_eq!(back.len(), 3);
}

#[test]
fn a_move_written_twice_in_a_file_has_the_last_value() {
    let sfen = after("").sfen();
    let text = format!(
        "#YANEURAOU-DB2016 1.00\nsfen {sfen} 3\n7g7f none 10 1 1\n2g2f none 5 1 1\n\
         sfen {} 2\n3c3d none 7 1 1\nsfen {sfen} 1\n7g7f none 20 2 1\n",
        after("7g7f").sfen()
    );
    let nothing = BookFile::open(bytes(DB, &[])).unwrap();
    let found = read_added(&nothing, text.as_bytes()).unwrap();
    let found: Vec<_> = found
        .iter()
        .map(|step| (&*step.usi, step.ply, step.value, step.depth))
        .collect();
    assert_eq!(
        found,
        [
            ("3c3d", 1, Some(-7), 1),
            ("7g7f", 2, Some(20), 2),
            ("2g2f", 2, Some(5), 1),
        ]
    );
}

#[test]
fn only_the_last_of_the_same_moves_is_used() {
    let turned = |usi: &str| step(LOSE_A_TEMPO, usi, Some(-20));
    let steps = [
        step("", "1g1f", None),
        step("", "2g2f", Some(10)),
        // 1 つ目の手を反転した手。
        turned("9c9d"),
        step("", "1g1f", None),
        step("", "2g2f", None),
        turned("8c8d"),
    ];
    let one_way = propagated(DB, &[entry("", &[("7g7f", 30)])]);
    let used = open(one_way).set_added(&steps);
    assert_eq!(used, Ok(vec![false, false, true, false, false, true]));
    // 両方の向きが別々に載っていれば、反転した手は別の手。
    let used = open(both_ways(DB)).set_added(&steps);
    assert_eq!(used, Ok(vec![true, true, true, false, false, true]));
}

#[test]
fn the_value_of_a_step_is_the_one_the_export_writes() {
    for format in [DB, YBB] {
        let steps = [
            // 行き先が定跡にある手の値は、行き先から決まる。
            step("7g7f 3c3d", "2g2f", Some(999)),
            step("", "1g1f", Some(10)),
            step("7g7f", "8c8d", Some(-30)),
            step("7g7f", "8c8d", Some(20)),
            step("", "9g9f", None),
            // `2g2f` を反転した手。
            step(LOSE_A_TEMPO, "8c8d", Some(-15)),
        ];
        let entries = [
            entry("", &[("7g7f", 0), ("2g2f", 30)]),
            entry("7g7f", &[("3c3d", -50)]),
            entry("7g7f 3c3d 2g2f", &[("8c8d", -70)]),
        ];
        let mut reader = open(propagated(format, &entries));
        reader.set_added(&steps).unwrap();
        let preview = reader.preview(4000).unwrap();
        let expected = [Some(70), Some(10), Some(20), Some(20), None, Some(-15)];
        assert_eq!(step_values(&preview), expected);

        let mut out = Vec::new();
        let go_on = &mut |_, _, _| ControlFlow::Continue(());
        let written = reader.export(Scope::Partial, &mut out, go_on);
        assert_eq!(written.unwrap().unwrap().unscored, 1);
        let written = open(out);
        for (step, value) in steps.iter().zip(expected) {
            let moves = written.position(&step.sfen).unwrap().moves;
            let found = moves.iter().find(|mv| mv.usi == step.usi).unwrap();
            // 値の無い手は、0 として書く。
            assert_eq!(found.value, value.or(Some(0)));
        }

        let skipped = reader.preview(0).unwrap();
        assert_eq!(skipped.status, PreviewStatus::Skipped);
        let expected = [None, Some(10), Some(20), Some(20), None, Some(-15)];
        assert_eq!(step_values(&skipped), expected);
    }
}

#[test]
fn a_file_is_read_as_it_would_be_merged_into_the_book() {
    let text = format!(
        "#YANEURAOU-DB2016 1.00\nsfen {} 9\n7g7f none 50 1 1\n5g5f none none 1 1\n\
         sfen {} 2\n3c3d none 20 1 1\n",
        sfen(""),
        sfen(LOSE_A_TEMPO)
    );
    let read = |book: Vec<u8>| {
        let mut reader = open(book.clone());
        let book = BookFile::open(book).unwrap();
        let steps = read_added(&book, text.as_bytes()).unwrap();
        reader.set_added(&steps).unwrap();
        let shown = ["", LOSE_A_TEMPO].map(|line| values(&reader, line)[0].clone());
        let unscored = steps.iter().filter(|step| step.value.is_none()).count();
        (steps.len(), unscored, shown)
    };
    let value = |usi: &str, value| (usi.to_string(), Some(value));
    let one_way = propagated(DB, &[entry("", &[("2g2f", 5)])]);
    let expected = [value("7g7f", 20), value("3c3d", -20)];
    assert_eq!(read(one_way), (2, 1, expected));
    let expected = [value("7g7f", 50), value("3c3d", -20)];
    assert_eq!(read(both_ways(DB)), (3, 1, expected));
}
