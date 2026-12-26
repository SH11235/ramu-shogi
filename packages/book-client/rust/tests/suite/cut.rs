use std::cell::RefCell;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

use book_wasm::failure::{Code, Failure, Result};
use book_wasm::wire::CutRequest;
use serde_json::json;

use crate::common::*;

fn request(played: &str, ply: u32, sente: Option<u32>, gote: Option<u32>) -> CutRequest {
    let margins = json!({ "sente": sente, "gote": gote });
    let request = json!({ "line": line(played), "ply": ply, "margins": margins, "maxPlies": null });
    serde_json::from_value(request).unwrap()
}

fn branching() -> Vec<rshogi_book_file::book::Entry> {
    vec![
        entry("", &[("7g7f", 50), ("2g2f", 40)]),
        entry("7g7f", &[("3c3d", -50), ("8c8d", -60)]),
        entry("2g2f", &[("8c8d", -40)]),
        entry("7g7f 3c3d", &[("2g2f", 50), ("6g6f", 45)]),
        entry("7g7f 8c8d", &[("2g2f", 60)]),
        entry("7g7f 3c3d 6g6f", &[("8c8d", -45)]),
    ]
}

/// 待たせない `future` の結果。
fn finish<T>(future: impl Future<Output = T>) -> T {
    match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(output) => output,
        Poll::Pending => panic!("pending"),
    }
}

fn write(reader: &Memory, request: &CutRequest) -> Result<(u64, Vec<u8>)> {
    let mut out = Vec::new();
    let positions = finish(reader.cut(request, &mut out, async |_| Ok(())))?;
    Ok((positions, out))
}

fn cut(reader: &Memory, request: &CutRequest) -> (u64, Memory) {
    let (positions, out) = write(reader, request).unwrap();
    (positions, open(out))
}

fn known(reader: &Memory, lines: &[&str]) -> Vec<bool> {
    lines
        .iter()
        .map(|line| reader.position(&sfen(line)).unwrap().known)
        .collect()
}

#[test]
fn the_way_to_the_start_is_kept_with_all_its_moves() {
    let lines = [
        "",
        "7g7f",
        "2g2f",
        "7g7f 3c3d",
        "7g7f 8c8d",
        "7g7f 3c3d 6g6f",
    ];
    for format in [DB, YBB] {
        let reader = open(bytes(format, &branching()));
        let (positions, part) = cut(&reader, &request("7g7f 3c3d", 1, Some(0), Some(0)));
        assert_eq!(positions, 3);
        assert_eq!(part.info().format, reader.info().format);
        assert_eq!(
            known(&part, &lines),
            [true, true, false, true, false, false]
        );
        assert_eq!(values(&part, ""), values(&reader, ""));
    }
}

#[test]
fn margins_apply_to_each_side() {
    let lines = ["7g7f 8c8d", "7g7f 3c3d 6g6f"];
    let reader = open(bytes(YBB, &branching()));
    for (sente, gote, expected) in [
        (Some(5), Some(0), [false, true]),
        (Some(0), Some(10), [true, false]),
        (None, None, [true, true]),
    ] {
        let (_, part) = cut(&reader, &request("7g7f", 1, sente, gote));
        assert_eq!(known(&part, &lines), expected);
    }
    let mut short = request("7g7f", 1, None, None);
    short.max_plies = Some(1);
    assert_eq!(cut(&reader, &short).0, 4);
}

#[test]
fn positions_outside_the_book_on_the_way_are_not_written() {
    let reader = open(bytes(DB, &branching()));
    let other_way = "6g6f 3c3d 7g7f";
    let (positions, part) = cut(&reader, &request(other_way, 3, None, None));
    assert_eq!(positions, 2);
    assert_eq!(
        known(&part, &["", "6g6f", "6g6f 3c3d", other_way]),
        [true, false, false, true]
    );
}

#[test]
fn nothing_is_written_when_the_start_is_outside_the_book() {
    let mut reader = open(bytes(DB, &branching()));
    let start = request("2g2f 3c3d", 2, None, None);
    assert_eq!(write(&reader, &start), Ok((0, Vec::new())));
    reader
        .set_added(&[step("2g2f 3c3d", "7g7f", Some(0))])
        .unwrap();
    assert_eq!(write(&reader, &start).unwrap().0, 3);
    // 手の無い局面でも、定跡にあれば道ごと切り出す。
    let bare = [entry("", &[("7g7f", 0)]), entry("7g7f", &[])];
    let reader = open(bytes(DB, &bare));
    assert_eq!(cut(&reader, &request("7g7f", 1, None, None)).0, 2);
}

#[test]
fn margins_leave_out_moves_without_a_value_beside_moves_with_one() {
    let entries = [
        entry("", &[("5g5f", NONE), ("7g7f", -300), ("2g2f", -320)]),
        entry("7g7f", &[("8c8d", NONE), ("3c3d", 300), ("1c1d", 260)]),
        entry("5g5f", &[("3c3d", 0)]),
        entry("2g2f", &[("3c3d", 320)]),
        entry("7g7f 3c3d", &[("6g6f", NONE), ("2g2f", NONE)]),
        entry("7g7f 8c8d", &[("2g2f", 0)]),
        entry("7g7f 1c1d", &[("2g2f", -260)]),
        entry("7g7f 3c3d 6g6f", &[("8c8d", 0)]),
        entry("7g7f 3c3d 2g2f", &[("8c8d", 0)]),
    ];
    let lines = [
        "5g5f",
        "2g2f",
        "7g7f 8c8d",
        "7g7f 1c1d",
        "7g7f 3c3d",
        "7g7f 3c3d 6g6f",
        "7g7f 3c3d 2g2f",
    ];
    let reader = open(unscored(&entries));
    for (margin, expected) in [
        // 全部の手に値が無ければ、どれも最善とみなす。
        (Some(0), [false, false, false, false, true, true, true]),
        (Some(20), [false, true, false, false, true, true, true]),
        (None, [true; 7]),
    ] {
        let (_, part) = cut(&reader, &request("", 0, margin, margin));
        assert_eq!(known(&part, &lines), expected);
    }
    let (_, part) = cut(&reader, &request("", 0, Some(0), Some(0)));
    let written = [
        ("5g5f", Some(0)),
        ("7g7f", Some(-300)),
        ("2g2f", Some(-320)),
    ];
    assert_eq!(values(&part, ""), pairs(&written));
}

#[test]
fn added_moves_and_their_values_are_written() {
    let mut reader = open(propagated(YBB, &branching()));
    let steps = [
        step("2g2f", "3c3d", None),
        step("2g2f 3c3d", "7g7f", Some(-90)),
    ];
    reader.set_added(&steps).unwrap();
    let preview = reader.preview(4000).unwrap();
    reader.set_values(&preview.values).unwrap();
    let (_, part) = cut(&reader, &request("", 0, None, None));
    for line in ["", "2g2f", "2g2f 3c3d"] {
        assert_eq!(values(&part, line), values(&reader, line));
    }
    assert_eq!(values(&part, "2g2f")[0], ("3c3d".to_string(), Some(-90)));
}

#[test]
fn a_start_off_the_line_is_refused() {
    let reader = open(bytes(DB, &branching()));
    for (played, ply) in [("7g7f", 2), ("7g7f 7g7f", 2)] {
        let off = request(played, ply, None, None);
        assert_eq!(write(&reader, &off), Err(Code::BadRequest.into()));
    }
}

#[test]
fn progress_counts_the_found_positions_and_can_stop_the_cut() {
    let reader = open(bytes(YBB, &spread(1000)));
    let all = request("", 0, None, None);
    let counts = RefCell::new(Vec::new());
    let positions = finish(reader.cut(&all, Vec::new(), async |found| {
        counts.borrow_mut().push(found);
        Ok(())
    }));
    assert_eq!(positions, Ok(1000));
    let counts = counts.take();
    assert!(counts.is_sorted() && counts.iter().any(|found| (1..1000).contains(found)));
    let mut out = Vec::new();
    let stopped = finish(reader.cut(&all, &mut out, async |_| Err(Failure::Thrown)));
    assert_eq!((stopped, out.len()), (Err(Failure::Thrown), 0));
}

#[test]
fn moves_without_a_value_are_weighed_by_what_follows() {
    // 値が伝わっていない定跡では、足した手の値も伝え直さない。
    let entries = [
        entry("", &[("7g7f", -50), ("2g2f", -80)]),
        entry("7g7f", &[("3c3d", 70)]),
        entry("2g2f", &[("8c8d", 90)]),
    ];
    let after_added = ["9g9f", "9g9f 8c8d", "9g9f 8c8d 9f9e"];
    for (format, last, expected) in [
        (DB, -400, [false, false, false]),
        (YBB, 300, [true, true, true]),
    ] {
        let mut reader = open(bytes(format, &entries));
        let steps = [
            step("", "9g9f", None),
            step("9g9f", "8c8d", None),
            step("9g9f 8c8d", "9f9e", None),
            step("9g9f 8c8d 9f9e", "8d8e", Some(last)),
        ];
        reader.set_added(&steps).unwrap();
        assert_eq!(values(&reader, "")[2], ("9g9f".to_string(), None));
        let (_, part) = cut(&reader, &request("", 0, Some(0), Some(0)));
        assert_eq!(known(&part, &after_added), expected);
        assert_eq!(known(&part, &["7g7f"]), [!expected[0]]);
        let written = values(&part, "");
        assert!(written.contains(&("9g9f".to_string(), Some(last))));
    }
}

#[test]
fn moves_without_a_value_in_a_circle_do_not_stop_the_cut() {
    let mut reader = open(bytes(DB, &[entry("", &[("7g7f", -50)])]));
    let around = ["5i5h", "5a5b", "5h5i", "5b5a"];
    let lines = ["", "5i5h", "5i5h 5a5b", "5i5h 5a5b 5h5i"];
    let mut steps: Vec<_> = lines
        .iter()
        .zip(around)
        .map(|(line, usi)| step(line, usi, None))
        .collect();
    steps.push(step("", "2g2f", Some(20)));
    reader.set_added(&steps).unwrap();
    let (positions, _) = cut(&reader, &request("", 0, None, None));
    assert_eq!(positions, 4);
}

#[test]
fn both_sides_of_a_position_on_the_way_are_written_apart() {
    for format in [DB, YBB] {
        let mut reader = open(both_ways(format));
        reader.set_added(&steps_on_both_sides()).unwrap();
        for is_settled in [false, true] {
            if is_settled {
                let preview = reader.preview(4000).unwrap();
                reader.set_values(&preview.values).unwrap();
            }
            let (_, part) = cut(&reader, &request(LOSE_A_TEMPO, 5, None, None));
            let front = [("7g7f", Some(30)), ("2g2f", Some(20)), ("1g1f", Some(-60))];
            assert_eq!(values(&part, ""), pairs(&front));
            // 伝え直していなければ、値のある手は渡した値のまま。
            let mut back = [
                ("9c9d", Some(-70)),
                ("3c3d", Some(-10)),
                ("8c8d", Some(-5)),
                ("5c5d", Some(40)),
            ];
            if is_settled {
                back = [
                    ("3c3d", Some(-10)),
                    ("8c8d", Some(-5)),
                    ("5c5d", Some(40)),
                    ("9c9d", Some(60)),
                ];
            }
            assert_eq!(values(&part, LOSE_A_TEMPO), pairs(&back));
        }
    }
}
