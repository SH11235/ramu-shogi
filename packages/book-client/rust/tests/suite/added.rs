use book_wasm::added::{read_added, write_added};
use book_wasm::failure::Code;
use book_wasm::reader::PreviewStatus;
use book_wasm::wire::Origin;
use rshogi_book_file::book::Format;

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
        assert_eq!(preview.connected, [true, true]);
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

        reader.set_values("").unwrap();
        assert_eq!(values(&reader, "7g7f"), pairs(&before));
        reader.set_values(&preview.values).unwrap();
        reader.set_added(&steps).unwrap();
        assert_eq!(values(&reader, "7g7f"), pairs(&before));
    }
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
        r#"{"status":"skipped","changedPositions":null,"values":"","connected":[true]}"#
    );
    // 値が伝わっていない定跡。
    let entries = [entry("", &[("7g7f", 0)]), entry("7g7f", &[("3c3d", -50)])];
    let mut reader = open(bytes(DB, &entries));
    assert!(!reader.propagated().unwrap());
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
    let connected = reader.preview(4000).unwrap().connected;
    assert_eq!(connected, [true, true, true, true, false, false, true]);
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
        assert_eq!(set(YBB, value), Ok(()));
        // 丸めると、`.db` で違う値だった手が同じ値になる。
        let over = value + value.signum();
        assert_eq!(set(YBB, over), Err(Code::OutOfRange.into()));
        assert_eq!(set(DB, over), Ok(()));
    }
}

#[test]
fn added_moves_survive_a_file() {
    let steps = [
        step("", "2g2f", Some(12)),
        step("2g2f", "8c8d", Some(-34)),
        step("2g2f 8c8d", "2f2e", Some(-56)),
    ];
    let file = write_added(&steps).unwrap();
    assert_eq!(read_added(&file).unwrap(), steps);
    let unsettled = step("2g2f", "8c8d", None);
    let file = write_added(std::slice::from_ref(&unsettled)).unwrap();
    assert_eq!(read_added(&file).unwrap()[0].value, Some(0));
    assert!(read_added(&write_added(&[]).unwrap()).unwrap().is_empty());
    for other in [&b""[..], b"not a book", &bytes(YBB, &[])] {
        assert_eq!(read_added(other), Err(Code::NotBook.into()));
    }
}
