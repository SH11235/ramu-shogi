use std::cell::Cell;
use std::io;
use std::rc::Rc;

use book_wasm::added::write_added;
use book_wasm::failure::{Code, Failure, Thrown};
use book_wasm::reader::Reader;
use book_wasm::wire::AheadRequest;
use rshogi_book_file::book::BookFile;
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::sort_db;

use crate::common::*;

fn refused(bytes: &[u8]) -> Failure {
    Reader::open(bytes.to_vec(), 1 << 20).unwrap_err()
}

#[test]
fn files_that_are_not_books_say_why() {
    let entries = [
        entry("", &[("7g7f", 0)]),
        entry("7g7f", &[("3c3d", 0)]),
        entry("2g2f", &[("3c3d", 0)]),
    ];
    assert_eq!(refused(b""), Code::NotBook.into());
    assert_eq!(refused(b"# comment\n"), Code::NotBook.into());
    assert_eq!(refused(&[0xff; 4096]), Code::NotBook.into());
    assert!(Reader::open(b"#YANEURAOU-DB2016 1.00\n".to_vec(), 0).is_ok());

    let ybb = bytes(YBB, &entries);
    assert_eq!(refused(&ybb[..20]), Code::Truncated.into());
    assert_eq!(refused(&ybb[..100]), Code::Truncated.into());
    let db = String::from_utf8(bytes(DB, &entries)).unwrap();
    let cut = db.rfind("sfen ").unwrap() + 20;
    assert_eq!(refused(&db.as_bytes()[..cut]), Code::Truncated.into());

    let losing = bytes(DB, &[entry("", &[("7g7f", 5), ("2g2f", -150)])]);
    let sign = losing.iter().rposition(|&c| c == b'-').unwrap();
    assert_eq!(refused(&losing[..=sign]), Code::Truncated.into());

    let (head, body) = db.split_at(db.find("sfen ").unwrap());
    let mut blocks: Vec<_> = body
        .split("sfen ")
        .skip(1)
        .map(|block| format!("sfen {block}"))
        .collect();
    blocks.reverse();
    let reversed = blocks.concat();
    let unsorted = format!("{head}{reversed}");
    assert_eq!(refused(unsorted.as_bytes()), Code::Unsorted.into());
    assert_eq!(sort_db(unsorted.as_bytes()).unwrap(), db.as_bytes());
}

#[test]
fn requests_with_broken_positions_are_refused() {
    let reader = open(bytes(DB, &[entry("", &[("7g7f", 0)])]));
    for sfen in [
        "",
        "9/9/9/9/9/9/9/9/9 b -",
        "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1 b -",
    ] {
        assert_eq!(reader.position(sfen), Err(Code::BadRequest.into()));
        assert_eq!(reader.parents(sfen), Err(Code::BadRequest.into()));
    }
}

#[test]
fn failures_are_told_without_the_contents() {
    let json = Failure::from(Code::TooLittleMemory).to_json().unwrap();
    let json: serde_json::Value = serde_json::from_str(&json).unwrap();
    assert_eq!(json["code"], "tooLittleMemory");
    assert!(json["message"].is_string() && json.get("position").is_none());

    let key = after("7g7f").key().unwrap();
    let error = rshogi_book_file::error::Error::MutualCheck {
        nodes: vec![0],
        keys: vec![key],
    };
    let json = Failure::from(error).to_json().unwrap();
    let json: serde_json::Value = serde_json::from_str(&json).unwrap();
    assert_eq!(
        (&json["code"], &json["position"]),
        (&"mutualCheck".into(), &sfen("7g7f").into())
    );

    let broken = reader_error(&["lnsgkgsnl/x b - 1"]);
    assert!(!broken.contains("lnsgkgsnl"), "{broken}");
}

fn reader_error(sfens: &[&str]) -> String {
    let rows = sfens
        .iter()
        .map(|sfen| format!("sfen {sfen}\n7g7f none 0 0 1\n"));
    refused(rows.collect::<String>().as_bytes())
        .to_json()
        .unwrap()
}

/// 途中から読めなくなる読み取り口。
struct Failing {
    bytes: Vec<u8>,
    is_gone: Rc<Cell<bool>>,
}

impl ReadAt for Failing {
    fn size(&self) -> u64 {
        self.bytes.size()
    }

    fn read_at(&self, offset: u64, target: &mut [u8]) -> io::Result<()> {
        if self.is_gone.get() {
            return Err(Thrown.into());
        }
        self.bytes.read_at(offset, target)
    }
}

#[test]
fn what_the_source_throws_is_passed_on() {
    let is_gone = Rc::new(Cell::new(false));
    let source = Failing {
        bytes: bytes(YBB, &[entry("", &[("7g7f", 0)])]),
        is_gone: Rc::clone(&is_gone),
    };
    let mut reader = Reader::open(source, 0).unwrap();
    is_gone.set(true);
    assert_eq!(reader.position(&sfen("")), Err(Failure::Thrown));
    assert_eq!(reader.index_step(1), Err(Failure::Thrown));
    assert_eq!(Failure::Thrown.to_json(), None);
    is_gone.set(false);
    assert!(reader.position(&sfen("")).unwrap().known);
}

/// 決めた回数だけ読むと読めなくなる読み取り口。
struct RunningOut {
    bytes: Vec<u8>,
    left: Rc<Cell<u32>>,
}

impl ReadAt for RunningOut {
    fn size(&self) -> u64 {
        self.bytes.size()
    }

    fn read_at(&self, offset: u64, target: &mut [u8]) -> io::Result<()> {
        let left = self.left.get().checked_sub(1).ok_or(Thrown)?;
        self.left.set(left);
        self.bytes.read_at(offset, target)
    }
}

#[test]
fn looking_ahead_starts_over_after_a_reading_stops_halfway() {
    let mut entries = vec![
        entry("", &[("7g7f", 50), ("2g2f", 40)]),
        entry("7g7f", &[("3c3d", -50)]),
        entry("7g7f 3c3d", &[("2g2f", 50)]),
        entry("2g2f", &[("3c3d", -40)]),
        entry("2g2f 3c3d", &[("7g7f", 40)]),
    ];
    // 1 回の読み取りに全部が入らない大きさにする。
    let wide = spread(400).into_iter();
    let wide = wide.filter(|wide| entries.iter().all(|entry| entry.key != wide.key));
    entries.extend(wide.collect::<Vec<_>>());
    let request = AheadRequest {
        line: line(""),
        limit: None,
    };
    for format in [DB, YBB] {
        let bytes = bytes(format, &entries);
        let left = Rc::new(Cell::new(u32::MAX));
        let look = |reader: &Reader<RunningOut>| loop {
            if let Some(found) = reader.continuation(&request, "2g2f").transpose() {
                return found;
            }
        };
        let open = || {
            left.set(u32::MAX);
            let (bytes, left) = (bytes.clone(), Rc::clone(&left));
            Reader::open(RunningOut { bytes, left }, 0).unwrap()
        };
        let expected = look(&open()).unwrap();
        assert_eq!(expected.replies, ["3c3d", "7g7f"]);
        assert_eq!(expected.merge.as_ref().unwrap().count, 2);
        let mut stopped = 0;
        for reads in 0.. {
            let reader = open();
            left.set(reads);
            let Err(failure) = look(&reader) else {
                break;
            };
            assert_eq!(failure, Failure::Thrown);
            stopped += 1;
            left.set(u32::MAX);
            assert_eq!(look(&reader).as_ref(), Ok(&expected));
        }
        assert!(stopped > 0);
    }
}

/// 定跡のファイルが動かされた後でも、足した手は保存できる。
#[test]
fn added_moves_are_written_without_reading_the_book() {
    let is_gone = Rc::new(Cell::new(false));
    let source = Failing {
        bytes: bytes(YBB, &[entry("", &[("7g7f", 0)])]),
        is_gone: Rc::clone(&is_gone),
    };
    let book = BookFile::open(source).unwrap();
    is_gone.set(true);
    let steps = [step("", "9g9f", None), step("7g7f", "3c3d", Some(5))];
    let written = write_added(&book, &steps).unwrap();
    let nothing = BookFile::open(bytes(DB, &[])).unwrap();
    assert_eq!(written, write_added(&nothing, &steps).unwrap());
}
