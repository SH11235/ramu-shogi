use std::ops::ControlFlow;

use book_wasm::export::Scope;
use rshogi_book_file::book::Entry;

use crate::common::*;

/// 4 手で元の局面に戻る輪。先手の手はどれも `value`、後手の手はその符号違い。`exit` は輪から出る手。
fn ring(value: i32, exit: Option<(&str, &str, i32)>) -> Vec<Entry> {
    let around = [
        ("", "5i5h", value),
        ("5i5h", "5a5b", -value),
        ("5i5h 5a5b", "5h5i", value),
        ("5i5h 5a5b 5h5i", "5b5a", -value),
    ];
    let mut entries = Vec::new();
    for (line, usi, value) in around {
        let exit = exit.filter(|exit| exit.0 == line);
        let rows = [Some((usi, value)), exit.map(|(_, usi, value)| (usi, value))];
        entries.push(entry(line, &rows.into_iter().flatten().collect::<Vec<_>>()));
    }
    entries
}

#[test]
fn a_ring_needs_a_way_out_for_the_better_side_unless_it_is_a_draw() {
    for format in [DB, YBB] {
        for (exit, expected) in [
            (None, false),
            // 後手は、出ずに千日手にするほうが良い。
            (Some(("5i5h", "8c8d", -500)), false),
            (Some(("5i5h 5a5b", "2g2f", 400)), false),
            (Some(("5i5h 5a5b", "2g2f", 500)), true),
            (Some(("5i5h 5a5b", "2g2f", 499)), true),
        ] {
            let book = ring(500, exit);
            assert_eq!(open(bytes(format, &book)).propagated(), Ok(expected));
            assert_eq!(open(propagated(format, &book)).propagated(), Ok(true));
        }
        assert_eq!(open(bytes(format, &ring(0, None))).propagated(), Ok(true));
    }
}

#[test]
fn an_unsolved_ring_is_solved_as_a_whole_when_exported() {
    for format in [DB, YBB] {
        let mut reader = open(bytes(format, &ring(500, None)));
        reader.set_added(&[step("", "2g2f", Some(100))]).unwrap();
        let cost = reader.estimate_export(false).unwrap();
        assert_eq!(cost.method, Scope::Full);
        let mut out = Vec::new();
        let go_on = &mut |_, _, _| ControlFlow::Continue(());
        reader.export(cost.method, &mut out, go_on).unwrap();
        let expected = [("2g2f", Some(100)), ("5i5h", Some(99))];
        assert_eq!(values(&open(out), ""), pairs(&expected));
    }
}

#[test]
fn a_sample_without_moves_into_the_book_tells_nothing_unless_it_is_the_whole_book() {
    // 2 手目の後の局面だけなので、どの手も定跡の外へ進む。
    let apart = spread(140).split_off(31);
    for (entries, expected) in [(&apart[..], false), (&apart[..40], true)] {
        let reader = open(bytes(YBB, entries));
        assert_eq!(reader.propagated(), Ok(expected));
    }
}
