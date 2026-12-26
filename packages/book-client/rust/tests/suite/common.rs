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
    let mut boards = vec![hirate()];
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
