use book_wasm::route::Routes;
use book_wasm::wire::{BookLine, Route};

use crate::common::*;

fn found(played: &str, mirrored: bool) -> Route {
    Route {
        line: line(played),
        mirrored,
    }
}

#[test]
fn the_shortest_line_from_the_opening_is_found() {
    let long = "2g2f 8c8d 2f2e 8d8e 2e2d 2c2d 7g7f 2d2e";
    let entries = [
        entry("", &[("7g7f", 50), ("2g2f", 30)]),
        entry("7g7f", &[("8c8d", -40), ("3c3d", -50)]),
        entry("7g7f 3c3d", &[("2g2f", 40)]),
        entry("2g2f", &[("8c8d", -30), ("3c3d", -30)]),
        entry("2g2f 3c3d", &[("2f2e", 40), ("7g7f", 30)]),
        entry("7g7f 3c3d 2g2f", &[("8c8d", -30)]),
        entry(long, &[("6i7h", 10)]),
    ];
    for format in [DB, YBB] {
        let reader = open(bytes(format, &entries));
        let mut routes = Routes::default();
        for _ in 0..2 {
            // 同じ手数で来られるなら、順位の高い手で来る方。
            let target = sfen("7g7f 3c3d 2g2f 8c8d");
            let expected = found("7g7f 3c3d 2g2f 8c8d", false);
            assert_eq!(routes.find(&reader, &target).unwrap(), expected);
            let target = sfen("2g2f 3c3d");
            assert_eq!(
                routes.find(&reader, &target).unwrap(),
                found("2g2f 3c3d", false)
            );
            assert_eq!(routes.find(&reader, &sfen("")).unwrap(), found("", false));
        }
        // 定跡の中で前に来る局面が無い。
        let alone = routes.find(&reader, &sfen(long)).unwrap();
        assert_eq!((alone.line.start, alone.line.start_ply), (sfen(long), 8));
        assert!(alone.line.moves.is_empty() && !alone.mirrored);
    }
}

#[test]
fn a_capture_taken_back_at_once_is_shown_promoted() {
    let trade = |promotes: &str| format!("7g7f 3c3d 2g2f 2b8h{promotes}");
    let entries = [
        entry("", &[("7g7f", 50)]),
        entry("7g7f", &[("3c3d", -50)]),
        entry("7g7f 3c3d", &[("2g2f", 40)]),
        entry("7g7f 3c3d 2g2f", &[("2b8h+", -40), ("2b8h", -40)]),
        entry(&trade("+"), &[("7i8h", 40)]),
        entry(&trade(""), &[("7i8h", 40)]),
    ];
    let reader = open(bytes(YBB, &entries));
    let played = format!("{} 7i8h", trade("+"));
    assert_eq!(
        Routes::default().find(&reader, &sfen(&played)).unwrap(),
        found(&played, false)
    );
}

#[test]
fn a_turned_position_is_told_by_the_line_that_reaches_it() {
    let reader = open(bytes(
        YBB,
        &[
            entry("", &[("7g7f", 50)]),
            entry("7g7f", &[("3c3d", -50)]),
            entry("7g7f 3c3d", &[("2g2f", 40)]),
        ],
    ));
    for known in ["", "7g7f 3c3d 2g2f"] {
        let mut routes = Routes::default();
        routes.find(&reader, &sfen(known)).unwrap();
        for played in ["", "7g7f 3c3d", "7g7f 3c3d 2g2f"] {
            let turned = after(played).flipped().sfen();
            assert_eq!(routes.find(&reader, &turned).unwrap(), found(played, true));
        }
    }
}

#[test]
fn a_book_without_the_opening_starts_where_it_starts() {
    let start = "7g7f 3c3d 2g2f";
    let entries = [
        entry(start, &[("8c8d", 0)]),
        entry("7g7f 3c3d 2g2f 8c8d", &[("2f2e", 0)]),
    ];
    let reader = open(bytes(DB, &entries));
    let route = Routes::default().find(&reader, &sfen("7g7f 3c3d 2g2f 8c8d 2f2e"));
    let line = BookLine {
        start: sfen(start),
        start_ply: 3,
        moves: ["8c8d", "2f2e"].map(str::to_string).to_vec(),
    };
    assert_eq!(
        route.unwrap(),
        Route {
            line,
            mirrored: false
        }
    );
}

#[test]
fn a_repetition_does_not_hide_the_way_to_the_opening() {
    let mut entries = vec![
        entry("", &[("5i5h", 0)]),
        entry("5i5h", &[("5a5b", 0)]),
        entry("5i5h 5a5b", &[("5h5i", 0)]),
        entry("5i5h 5a5b 5h5i", &[("5b5a", 0)]),
    ];
    // どの局面も同じ手数として書かれていると、手数では輪を避けられない。
    for entry in &mut entries {
        entry.ply = 1;
    }
    let reader = open(bytes(DB, &entries));
    let route = Routes::default().find(&reader, &sfen("5i5h 5a5b 5h5i"));
    assert_eq!(route.unwrap(), found("5i5h 5a5b 5h5i", false));
}
