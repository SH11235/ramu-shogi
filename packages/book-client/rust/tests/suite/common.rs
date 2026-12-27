//! 手順で書く小さな定跡。

use std::collections::HashSet;
use std::ops::ControlFlow;

use book_wasm::reader::Reader;
use book_wasm::wire::{AddedStep, BookLine};
use rshogi_book_file::book::{BookFile, DbStyle, Entry, Format, Row};
use rshogi_book_file::key::{Board, BookMove};
use rshogi_book_file::layer::Layer;
use rshogi_book_file::merge::{Method, merge};
use rshogi_book_file::write::write_entries;
use rshogi_core::movegen::{MoveList, generate_legal_all};
use rshogi_core::position::SFEN_HIRATE;

pub const DB: Format = Format::Db(DbStyle {
    crlf: false,
    count: true,
});
pub const YBB: Format = Format::Ybb { depth: true };

pub type Memory = Reader<Vec<u8>>;

/// 玉の三角移動で、平手の初期局面の手番だけが替わる手順。着くのは、平手の初期局面を反転した局面。
pub const LOSE_A_TEMPO: &str = "5i5h 8b7b 5h4h 7b8b 4h5i";

pub fn hirate() -> Board {
    Board::from_sfen(SFEN_HIRATE).unwrap().0
}

fn moves(line: &str) -> impl Iterator<Item = &str> {
    line.split_whitespace()
}

/// 平手から `line` の手を指した局面。
pub fn after(line: &str) -> Board {
    moves(line).fold(hirate(), |board, usi| {
        let mv = BookMove::from_usi(usi);
        assert!(mv.legal(&board.position().unwrap()).is_some(), "{usi}");
        board.play(mv).unwrap()
    })
}

pub fn sfen(line: &str) -> String {
    after(line).sfen()
}

pub fn line(played: &str) -> BookLine {
    BookLine {
        start: hirate().sfen(),
        start_ply: 0,
        moves: moves(played).map(str::to_string).collect(),
    }
}

/// 平手から `line` を指した局面と、その手 (USI と、手番側から見た値)。深さは 10。
pub fn entry(line: &str, rows: &[(&str, i32)]) -> Entry {
    let row = |&(usi, value): &(&str, i32)| Row {
        mv: BookMove::from_usi(usi),
        value,
        scored: true,
        depth: 10,
        count: 1,
    };
    Entry {
        key: after(line).key().unwrap(),
        ply: moves(line).count() as u16 + 1,
        rows: rows.iter().map(row).collect(),
    }
}

pub fn bytes(format: Format, entries: &[Entry]) -> Vec<u8> {
    write_entries(Vec::new(), format, &mut entries.to_vec()).unwrap()
}

/// 値の書かれていない手にする値。
pub const NONE: i32 = 31_234;

/// [`NONE`] の手に値を書いていない `.db`。
pub fn unscored(entries: &[Entry]) -> Vec<u8> {
    let text = String::from_utf8(bytes(DB, entries)).unwrap();
    text.replace(&format!(" {NONE} "), " none ").into_bytes()
}

/// 書き出した定跡の全局面。
pub fn entries_of(bytes: Vec<u8>) -> Vec<Entry> {
    let book = BookFile::open(bytes).unwrap();
    book.entries().map(Result::unwrap).collect()
}

/// 平手の初期局面を、値の違う両方の向きで載せた定跡。
pub fn both_ways(format: Format) -> Vec<u8> {
    let turned = [("3c3d", 10), ("8c8d", 5)];
    let entries = [
        entry("", &[("7g7f", 30), ("2g2f", 20)]),
        entry(LOSE_A_TEMPO, &turned),
    ];
    propagated(format, &entries)
}

/// [`both_ways`] の両方の向きに足す手と、その先の手。
pub fn steps_on_both_sides() -> [AddedStep; 5] {
    let turned = |usi: &str| format!("{LOSE_A_TEMPO} {usi}");
    [
        step("", "1g1f", None),
        step("1g1f", "8c8d", Some(-60)),
        // 1 つ目の手を反転した手。
        step(LOSE_A_TEMPO, "9c9d", Some(-70)),
        step(LOSE_A_TEMPO, "5c5d", None),
        step(&turned("5c5d"), "2g2f", Some(40)),
    ]
}

/// 評価値を伝播させた定跡。末端の手の値だけが、渡した値のまま残る。
pub fn propagated(format: Format, entries: &[Entry]) -> Vec<u8> {
    let book = BookFile::open(bytes(format, entries)).unwrap();
    let mut out = Vec::new();
    let go_on = &mut |_| ControlFlow::Continue(());
    merge(&book, &Layer::new(), 0, Method::Full, &mut out, go_on).unwrap();
    out
}

pub fn open(bytes: Vec<u8>) -> Memory {
    Reader::open(bytes, 1 << 20).unwrap()
}

pub fn step(line: &str, usi: &str, value: Option<i64>) -> AddedStep {
    AddedStep {
        sfen: sfen(line),
        ply: moves(line).count() as u32,
        usi: usi.to_string(),
        value,
        depth: 20,
        count: 1,
    }
}

/// 局面の手と評価値。
pub fn values(reader: &Memory, line: &str) -> Vec<(String, Option<i64>)> {
    let position = reader.position(&sfen(line)).unwrap();
    position
        .moves
        .into_iter()
        .map(|mv| (mv.usi, mv.value))
        .collect()
}

pub fn pairs(expected: &[(&str, Option<i64>)]) -> Vec<(String, Option<i64>)> {
    expected
        .iter()
        .map(|&(usi, value)| (usi.to_string(), value))
        .collect()
}

/// 平手から広げた `count` 局面。
pub fn spread(count: usize) -> Vec<Entry> {
    spread_from("", count)
}

/// 平手から `line` を指した局面から広げた `count` 局面。
pub fn spread_from(line: &str, count: usize) -> Vec<Entry> {
    let mut boards = vec![after(line)];
    let mut seen = HashSet::from([boards[0].key().unwrap()]);
    let mut entries = Vec::new();
    for i in 0..count {
        let board: Board = boards[i];
        let mut list = MoveList::new();
        generate_legal_all(&board.position().unwrap(), &mut list);
        let moves: Vec<BookMove> = list.iter().map(|mv| BookMove::from_move(*mv)).collect();
        for mv in &moves {
            let next = board.play(*mv).unwrap();
            let flipped = next.flipped().key().unwrap();
            if !seen.contains(&flipped) && seen.insert(next.key().unwrap()) {
                boards.push(next);
            }
        }
        let rows = moves.iter().map(|&mv| Row {
            mv,
            value: 0,
            scored: true,
            depth: 10,
            count: 1,
        });
        entries.push(Entry {
            key: board.key().unwrap(),
            ply: 1,
            rows: rows.collect(),
        });
    }
    entries
}
