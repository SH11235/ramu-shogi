use std::cell::Cell;
use std::collections::{BTreeMap, HashSet, VecDeque};
use std::io;
use std::ops::ControlFlow;
use std::rc::Rc;

use book_wasm::export::Scope;
use book_wasm::reader::Reader;
use rshogi_book_file::book::{BookFile, Entry, Row};
use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::merge::sample;
use rshogi_book_file::source::ReadAt;
use rshogi_core::movegen::{MoveList, generate_legal_all};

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

/// SFEN の局面と、その手 (USI と、手番側から見た値)。
fn at(sfen: &str, rows: &[(&str, i32)]) -> Entry {
    let key = Board::from_sfen(sfen).unwrap().0.key().unwrap();
    Entry {
        key,
        ..entry("", rows)
    }
}

/// 玉だけの 4 局面の輪と、そこへ入る局面。輪から出るのは、先手が損をする手だけ。
fn ring_with_a_losing_exit() -> [Entry; 5] {
    [
        at("4k4/9/9/9/9/9/9/4K4/9 w -", &[("5a5b", 300)]),
        at("9/4k4/9/9/9/9/9/4K4/9 b -", &[("5h5i", -300)]),
        at("9/4k4/9/9/9/9/9/9/4K4 w -", &[("5b5a", 300)]),
        at(
            "4k4/9/9/9/9/9/9/9/4K4 b -",
            &[("5i4h", -300), ("5i5h", -300)],
        ),
        at("5k3/9/9/9/9/9/9/9/4K4 w -", &[("4a5a", 300), ("4a4b", 100)]),
    ]
}

/// 解いてある、抜き取りで調べる大きさの定跡。どの局面も、疎らな盤の局面より後ろに並ぶ。
fn large() -> Vec<u8> {
    let mut entries = spread(4_500);
    entries.retain(|entry| entry.key.sfen().unwrap().starts_with('l'));
    assert!(entries.len() > 4_000);
    // 手や、同じ値の手が多いと、調べるのに時間が掛かる。
    for (i, entry) in entries.iter_mut().enumerate() {
        entry.rows.truncate(4);
        for (row, value) in entry.rows.iter_mut().zip(i as i32 % 997..) {
            row.value = value;
        }
    }
    propagated(DB, &entries)
}

/// 疎らな盤の局面を、定跡 `rest` の前に足す。
fn before(entries: &[Entry], rest: &[u8]) -> Vec<u8> {
    let head = bytes(DB, &[]).len();
    [&bytes(DB, entries), &rest[head..]].concat()
}

fn solved(entries: &[Entry]) -> Vec<Entry> {
    entries_of(propagated(DB, entries))
}

fn judge(bytes: Vec<u8>) -> bool {
    open(bytes).checked().unwrap().propagated
}

#[test]
fn a_ring_is_unsolved_unless_every_value_comes_from_outside_of_it() {
    for format in [DB, YBB] {
        for value in [500, 32_000] {
            for (exit, expected) in [
                (None, false),
                // 後手は、出ずに千日手にするほうが良い。
                (Some(("5i5h", "8c8d", -value)), false),
                (Some(("5i5h 5a5b", "2g2f", value - 100)), false),
                (Some(("5i5h 5a5b", "2g2f", value - 1)), false),
                (Some(("5i5h 5a5b", "2g2f", value)), true),
            ] {
                let book = ring(value, exit);
                assert_eq!(judge(bytes(format, &book)), expected);
                assert!(judge(propagated(format, &book)));
            }
        }
        assert!(judge(bytes(format, &ring(0, None))));
        let losing = ring_with_a_losing_exit();
        assert!(!judge(bytes(format, &losing)));
        assert!(judge(propagated(format, &losing)));
    }
}

#[test]
fn a_ring_in_a_large_book_is_solved_on_its_own() {
    let rest = large();
    let ring = ring_with_a_losing_exit();
    assert!(!judge(before(&ring, &rest)));
    assert!(judge(before(&solved(&ring), &rest)));
}

/// 解いてある定跡と、輪の値が正しくない定跡を、それぞれ試す数。
const RANDOM_BOOKS: usize = 100;

struct Random(u64);

impl Random {
    /// `limit` より小さい数。
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % limit as u64) as usize
    }

    fn some<T: Copy>(&mut self, mut from: Vec<T>, count: usize) -> Vec<T> {
        let count = count.min(from.len());
        let mut pick = |_| from.swap_remove(self.below(from.len()));
        (0..count).map(&mut pick).collect()
    }
}

/// 輪と連続王手の多い、16 局面までの定跡。どの手の値も行き先と合うが、輪の中の値には出どころが無いことがある。
fn random_book(random: &mut Random) -> Option<Vec<Entry>> {
    let starts = [
        "4k4/9/9/9/9/9/9/9/4K4 b -",
        "4k4/9/9/9/4R4/9/9/9/4K4 w -",
        "4k4/9/9/3r5/4R4/9/9/9/4K4 b -",
        "4k4/4+B4/9/9/9/9/9/4r4/4K4 w -",
    ];
    let start = Board::from_sfen(starts[random.below(starts.len())])
        .unwrap()
        .0;
    let size = 4 + random.below(13);
    let mut book: BTreeMap<Key, Vec<(BookMove, Key)>> = BTreeMap::new();
    let mut queue = VecDeque::from([start]);
    while let Some(board) = queue.pop_front() {
        let key = board.key().unwrap();
        if book.len() == size || book.contains_key(&key) {
            continue;
        }
        let mut list = MoveList::new();
        generate_legal_all(&board.position().unwrap(), &mut list);
        // 行き先の升を絞ると、元の局面へ戻りやすい。
        let is_near = |mv: &BookMove| "5a 5b 4a 4b 5e 4e 5h 5i 4i".contains(&mv.usi()[2..4]);
        let moves = list.iter().map(|mv| BookMove::from_move(*mv));
        let (back, away): (Vec<_>, Vec<_>) = moves
            .filter(is_near)
            .map(|mv| (mv, board.play(mv).unwrap()))
            .partition(|(_, next)| book.contains_key(&next.key().unwrap()) || queue.contains(next));
        let mut rows = Vec::new();
        for (moves, most) in [(back, 3), (away, 2)] {
            let count = random.below(most) + 1;
            for (mv, next) in random.some(moves, count) {
                rows.push((mv, next.key().unwrap()));
                if random.below(5) > 0 {
                    queue.push_back(next);
                }
            }
        }
        book.insert(key, rows);
    }
    let find = |key: &Key| {
        let either = [*key, key.flipped().unwrap()];
        either.into_iter().find(|key| book.contains_key(key))
    };
    let mut value = |_: &_| (random.below(5) as i32 - 2) * 100;
    let outside: BTreeMap<_, _> = book
        .iter()
        .flat_map(|(key, rows)| rows.iter().map(|(mv, _)| (*key, *mv)))
        .map(|id| (id, value(&id.0)))
        .collect();
    let mut values: BTreeMap<Key, i32> = book.keys().map(|key| (*key, value(key))).collect();
    let row_value = |values: &BTreeMap<Key, i32>, key: &Key, (mv, next): &(BookMove, Key)| {
        find(next).map_or_else(|| outside[&(*key, *mv)], |next| -values[&next])
    };
    // 手の値と行き先の値が合うまで写す。
    for _ in 0..200 {
        let mut moved = false;
        for (key, rows) in &book {
            let best = rows.iter().map(|row| row_value(&values, key, row)).max();
            let best = best.unwrap_or(0);
            moved |= values.insert(*key, best) != Some(best);
        }
        if !moved {
            let entry = |(key, rows): (&Key, &Vec<(BookMove, Key)>)| Entry {
                key: *key,
                ply: 1,
                rows: rows
                    .iter()
                    .map(|row| Row {
                        mv: row.0,
                        value: row_value(&values, key, row),
                        scored: true,
                        depth: 10,
                        count: 1,
                    })
                    .collect(),
            };
            return Some(book.iter().map(entry).collect());
        }
    }
    None
}

#[test]
fn small_and_large_books_are_judged_by_whether_solving_them_changes_a_value() {
    let rest = large();
    let mut random = Random(0x9E37_79B9_7F4A_7C15);
    let mut rest_of = [RANDOM_BOOKS; 2];
    while rest_of != [0; 2] {
        let Some(book) = random_book(&mut random) else {
            continue;
        };
        // 書いた順に並べ直して比べる。
        let book = entries_of(bytes(DB, &book));
        let after = solved(&book);
        let best = |entry: &Entry| entry.rows.iter().map(|row| row.value).max();
        let is_solved = book.iter().map(best).eq(after.iter().map(best));
        let rest_of = &mut rest_of[usize::from(is_solved)];
        if *rest_of == 0 {
            continue;
        }
        *rest_of -= 1;
        for (entries, expected) in [(&book, is_solved), (&after, true)] {
            for bytes in [bytes(DB, entries), before(entries, &rest)] {
                assert_eq!(judge(bytes), expected);
            }
        }
    }
}

#[test]
fn an_unsolved_ring_is_solved_as_a_whole_when_exported() {
    let export = |entries: Vec<u8>, step, expected| {
        let mut reader = open(entries);
        reader.set_added(&[step]).unwrap();
        let method = reader.estimate_export(false).unwrap().method;
        assert_eq!(method, expected);
        let [chosen, whole] = [method, Scope::Full].map(|method| {
            let mut out = Vec::new();
            let go_on = &mut |_, _, _| ControlFlow::Continue(());
            reader.export(method, &mut out, go_on).unwrap().unwrap();
            entries_of(out)
        });
        assert_eq!(chosen, whole);
        chosen
    };
    for format in [DB, YBB] {
        let added = || step("", "2g2f", Some(100));
        let out = export(bytes(format, &ring(500, None)), added(), Scope::Full);
        assert_eq!(
            values(&open(bytes(DB, &out)), ""),
            pairs(&[("2g2f", Some(100)), ("5i5h", Some(100))])
        );
        let nearly = ring(500, Some(("5i5h 5a5b", "2g2f", 499)));
        export(bytes(format, &nearly), added(), Scope::Full);
        export(propagated(format, &nearly), added(), Scope::Partial);
    }
}

#[test]
fn a_sample_without_moves_into_the_book_tells_nothing_unless_it_is_the_whole_book() {
    let mut apart = spread(4_100);
    let either = |entry: &Entry| [entry.key, entry.key.flipped().unwrap()];
    let keys: HashSet<Key> = apart.iter().flat_map(either).collect();
    for entry in &mut apart {
        let board = entry.key.board().unwrap();
        let next = |row: &Row| board.play(row.mv).unwrap().key().unwrap();
        entry.rows.retain(|row| !keys.contains(&next(row)));
    }
    for (entries, expected) in [(&apart[..], false), (&apart[..100], true)] {
        assert_eq!(judge(bytes(YBB, entries)), expected);
    }
}

/// 読み取った回数を数え、`broken` の間は読めないファイル。
#[derive(Clone)]
struct Watched {
    bytes: Rc<Vec<u8>>,
    reads: Rc<Cell<usize>>,
    broken: Rc<Cell<bool>>,
}

impl Watched {
    fn new(bytes: Vec<u8>) -> Self {
        Self {
            bytes: Rc::new(bytes),
            reads: Rc::default(),
            broken: Rc::default(),
        }
    }

    /// 塊をほとんど持ち越さずに開く。
    fn open(&self) -> Reader<Self> {
        Reader::open(self.clone(), 0).unwrap()
    }
}

impl ReadAt for Watched {
    fn size(&self) -> u64 {
        self.bytes.size()
    }

    fn read_at(&self, offset: u64, target: &mut [u8]) -> io::Result<()> {
        self.reads.set(self.reads.get() + 1);
        if self.broken.get() {
            return Err(io::ErrorKind::NotFound.into());
        }
        self.bytes.read_at(offset, target)
    }
}

#[test]
fn a_large_book_is_checked_in_small_steps() {
    for bytes in [large(), before(&ring_with_a_losing_exit(), &large())] {
        let file = Watched::new(bytes.clone());
        let reader = file.open();
        let expected = open(bytes.clone()).checked().unwrap();
        let mut steps = 0;
        let checked = loop {
            file.reads.set(0);
            let checked = reader.check_step().unwrap();
            // 1 局面を両方の向きで引く分。最初の一歩は、局面の数と抜き取る局面を読む。
            assert!(file.reads.get() <= 40, "{}", file.reads.get());
            steps += 1;
            if let Some(checked) = checked {
                break checked;
            }
        };
        assert_eq!(checked, expected);
        assert!(steps > 64, "{steps}");

        let book = BookFile::open(bytes).unwrap();
        let sampled = sample(&book, 0, 64, &mut |_| ControlFlow::Continue(())).unwrap();
        let expected = (sampled.rows, sampled.inside, sampled.unscored);
        assert_eq!((checked.rows, checked.inside, checked.unscored), expected);
    }
}

#[test]
fn a_result_is_used_by_other_readers_until_it_is_dropped() {
    let file = Watched::new(before(&ring_with_a_losing_exit(), &large()));
    let checked = file.open().checked().unwrap();
    assert!(!checked.propagated);
    let other = file.open();
    // 途中まで調べていても、渡された結果に替わる。
    for _ in 0..10 {
        assert_eq!(other.check_step(), Ok(None));
    }
    other.set_checked(Some(checked));
    file.reads.set(0);
    assert_eq!(other.checked(), Ok(checked));
    assert_eq!(file.reads.get(), 0);

    let wrong = book_wasm::propagated::Checked {
        propagated: true,
        ..checked
    };
    other.set_checked(Some(wrong));
    assert_eq!(other.checked(), Ok(wrong));
    other.set_checked(None);
    assert_eq!(other.checked(), Ok(checked));
}

#[test]
fn a_check_that_failed_to_read_starts_over() {
    let file = Watched::new(before(&ring_with_a_losing_exit(), &large()));
    let expected = file.open().checked();
    let reader = file.open();
    for _ in 0..70 {
        assert_eq!(reader.check_step(), Ok(None));
    }
    file.broken.set(true);
    assert!(reader.checked().is_err());
    file.broken.set(false);
    assert_eq!(reader.checked(), expected);
}
