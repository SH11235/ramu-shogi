use std::cell::RefCell;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

use book_wasm::failure::{Code, Failure, Result};
use book_wasm::wire::CutRequest;
use rshogi_book_file::key::BookMove;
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
fn the_way_to_the_start_keeps_only_the_played_moves() {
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
        assert_eq!(values(&part, ""), pairs(&[("7g7f", Some(50))]));
    }
    // 1 位でない手を通った道でも、通った手だけを、元の値で残す。
    let reader = open(bytes(YBB, &branching()));
    let (_, part) = cut(&reader, &request("7g7f 8c8d", 2, None, None));
    assert_eq!(values(&part, "7g7f"), pairs(&[("8c8d", Some(60))]));
}

#[test]
fn a_repetition_keeps_the_moves_followed_and_the_moves_played() {
    // 飛車を往復して、どちらの筋を通っても初めの局面に戻る。
    let entries = [
        entry("", &[("2h3h", 0), ("2h4h", -5), ("7g7f", -10)]),
        entry("2h3h", &[("8b7b", 0), ("3c3d", -5)]),
        entry("2h3h 8b7b", &[("3h2h", 0)]),
        entry("2h4h", &[("8b7b", 0)]),
        entry("2h4h 8b7b", &[("4h2h", 0)]),
        entry("2h4h 8b7b 4h2h", &[("7b8b", 0)]),
    ];
    let reader = open(bytes(DB, &entries));
    let best = [("2h3h", Some(0))];
    let (positions, part) = cut(&reader, &request("", 0, Some(0), Some(0)));
    assert_eq!((positions, values(&part, "")), (4, pairs(&best)));
    let back = "2h3h 8b7b 3h2h";
    assert_eq!(values(&part, back), pairs(&[("7b8b", Some(0))]));
    // 起点の先から道の局面に戻れば、道で通った手が、条件に合う手に加わる。
    let (positions, part) = cut(&reader, &request("2h4h", 1, Some(0), Some(0)));
    let played = [best[0], ("2h4h", Some(-5))];
    assert_eq!((positions, values(&part, "")), (6, pairs(&played)));
    // 道の中で戻っても、通った手はどれも残る。
    let twice = "2h3h 8b7b 3h2h 7b8b 2h4h 8b7b";
    let (positions, part) = cut(&reader, &request(twice, 6, Some(0), Some(0)));
    assert_eq!((positions, values(&part, "")), (6, pairs(&played)));
    assert_eq!(values(&part, "2h3h"), pairs(&[("8b7b", Some(0))]));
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
        // 広げた手だけが、元の順と値のまま残る。
        let gote_moves = [("3c3d", Some(50)), ("8c8d", Some(60))];
        let sente_moves = [("2g2f", Some(50)), ("6g6f", Some(45))];
        let count = |margin| if margin == Some(0) { 1 } else { 2 };
        assert_eq!(values(&part, "7g7f"), pairs(&gote_moves[..count(gote)]));
        let after = values(&part, "7g7f 3c3d");
        assert_eq!(after, pairs(&sente_moves[..count(sente)]));
    }
    let mut short = request("7g7f", 1, None, None);
    short.max_plies = Some(1);
    assert_eq!(cut(&reader, &short).0, 4);
    // 手数の上限で止めた局面にも、条件に合う手は残る。その先は無い。
    let mut short = request("7g7f", 1, Some(4), Some(0));
    short.max_plies = Some(1);
    let (positions, part) = cut(&reader, &short);
    assert_eq!(positions, 3);
    assert_eq!(values(&part, "7g7f 3c3d"), pairs(&[("2g2f", Some(50))]));
    short.margins.sente = Some(5);
    let (positions, part) = cut(&reader, &short);
    assert_eq!((positions, values(&part, "7g7f 3c3d").len()), (3, 2));
    assert_eq!(known(&part, &["7g7f 3c3d 6g6f"]), [false]);
}

#[test]
fn margins_follow_the_side_to_move_even_where_the_book_is_turned() {
    // 起点の次の局面を、先後を逆にした向きで載せる。
    let turned = entry("7g7f", &[("3c3d", -50), ("8c8d", -60)]);
    let entries = [
        entry("", &[("7g7f", 50), ("2g2f", 40)]),
        turned.flipped().unwrap(),
        entry("7g7f 3c3d", &[("2g2f", 50), ("6g6f", 45)]),
    ];
    let reader = open(bytes(YBB, &entries));
    let gote_moves = [("3c3d", Some(50)), ("8c8d", Some(60))];
    for (sente, gote, moves) in [(Some(0), None, 2), (None, Some(0), 1)] {
        let (_, part) = cut(&reader, &request("", 0, sente, gote));
        assert_eq!(values(&part, "7g7f"), pairs(&gote_moves[..moves]));
        assert_eq!(values(&part, "").len(), 3 - moves);
    }
    // 道の局面でも同じ。
    let (_, part) = cut(&reader, &request("7g7f 3c3d", 2, None, None));
    assert_eq!(values(&part, "7g7f"), pairs(&gote_moves[..1]));
}

#[test]
fn positions_on_the_way_without_the_played_move_are_not_written() {
    let reader = open(bytes(DB, &branching()));
    let other_way = "6g6f 3c3d 7g7f";
    let (positions, part) = cut(&reader, &request(other_way, 3, None, None));
    assert_eq!(positions, 1);
    assert_eq!(
        known(&part, &["", "6g6f", "6g6f 3c3d", other_way]),
        [false, false, false, true]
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
    assert_eq!(write(&reader, &start).unwrap().0, 2);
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
    // 書き出すときに、値の無い手は 0 になる。
    let written = [
        ("5g5f", Some(0)),
        ("7g7f", Some(-300)),
        ("2g2f", Some(-320)),
    ];
    for (margin, kept) in [(Some(0), 1..2), (Some(20), 1..3), (None, 0..3)] {
        let (_, part) = cut(&reader, &request("", 0, margin, margin));
        assert_eq!(values(&part, ""), pairs(&written[kept]));
        assert_eq!(values(&part, "7g7f 3c3d").len(), 2);
    }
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
        let kept = if expected[0] {
            ("9g9f", Some(last))
        } else {
            ("7g7f", Some(-50))
        };
        assert_eq!(values(&part, ""), pairs(&[kept]));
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
        let mut steps = steps_on_both_sides().to_vec();
        steps.push(step("", "5i5h", Some(15)));
        reader.set_added(&steps).unwrap();
        for is_settled in [false, true] {
            if is_settled {
                let preview = reader.preview(4000).unwrap();
                reader.set_values(&preview.values).unwrap();
            }
            let (_, part) = cut(&reader, &request(LOSE_A_TEMPO, 5, None, None));
            assert_eq!(values(&part, ""), pairs(&[("5i5h", Some(15))]));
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

#[test]
fn a_drop_marked_as_a_promotion_is_the_same_move() {
    let before = "7g7f 3c3d 8h2b+ 3a2b";
    let dropped = format!("{before} B*4e");
    let mut entries = vec![
        entry("", &[("7g7f", 10)]),
        entry("7g7f", &[("3c3d", -10)]),
        entry("7g7f 3c3d", &[("8h2b+", 10)]),
        entry("7g7f 3c3d 8h2b+", &[("3a2b", -10)]),
        entry(before, &[("B*4e", 10), ("2g2f", 5)]),
        entry(&dropped, &[("8c8d", -10)]),
    ];
    let plain = write(
        &open(bytes(YBB, &entries)),
        &request(&dropped, 5, None, None),
    )
    .unwrap();
    let mv = &mut entries[4].rows[0].mv;
    *mv = BookMove::from_raw(mv.raw() | 1 << 15);
    let marked = write(
        &open(bytes(YBB, &entries)),
        &request(&dropped, 5, None, None),
    )
    .unwrap();
    assert_eq!((plain.0, marked.0), (6, 6));
    let marked = open(marked.1);
    assert_eq!(values(&marked, before), pairs(&[("B*4e", Some(10))]));
    assert_eq!(values(&marked, &dropped), values(&open(plain.1), &dropped));
}
