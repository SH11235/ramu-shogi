//! JavaScript から呼ぶ口。結果は JSON の文字列で返し、失敗は `{ code, message, position? }` の JSON を
//! 文字列で投げる。渡された読み取り口などが投げたものは、そのまま投げ直す。

use std::cell::RefCell;
use std::io::{self, Write};
use std::ops::ControlFlow;

use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write;
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::export::{self, Scope, Stage};
use crate::failure::{BAD_REQUEST, Failure, Thrown};
use crate::reader::Reader;
use crate::route::Routes;
use crate::wire::parse;
use crate::{added, placed, similar};

#[wasm_bindgen]
extern "C" {
    /// 定跡の中身。`target` は Wasm のメモリを指すので、呼ばれた中で書き終える。
    #[wasm_bindgen(
        typescript_type = "{ size(): number; read(offset: number, target: Uint8Array): void }"
    )]
    pub type JsSource;
    #[wasm_bindgen(method, catch)]
    fn size(this: &JsSource) -> Result<f64, JsValue>;
    #[wasm_bindgen(method, catch)]
    fn read(this: &JsSource, offset: f64, target: &mut [u8]) -> Result<(), JsValue>;

    /// 書き出す先。`bytes` は Wasm のメモリを指すので、呼ばれた中で使い終わる。
    #[wasm_bindgen(typescript_type = "{ write(bytes: Uint8Array): void }")]
    pub type JsSink;
    #[wasm_bindgen(method, catch)]
    fn write(this: &JsSink, bytes: &[u8]) -> Result<(), JsValue>;

    #[wasm_bindgen(
        typescript_type = "(phase: \"read\" | \"link\" | \"solve\" | \"save\", done: number, total: number) => void"
    )]
    pub type JsProgress;
    #[wasm_bindgen(method, catch)]
    fn call(
        this: &JsProgress,
        context: &JsValue,
        phase: &str,
        done: f64,
        total: f64,
    ) -> Result<(), JsValue>;

    #[wasm_bindgen(typescript_type = "(positions: number) => Promise<void>")]
    pub type JsPause;
    #[wasm_bindgen(method, catch)]
    async fn call(this: &JsPause, context: &JsValue, positions: f64) -> Result<(), JsValue>;
}

thread_local! {
    /// JavaScript の側が最初に投げた値。定跡の処理を抜けるまで置いておく。
    static THROWN: RefCell<Option<JsValue>> = const { RefCell::new(None) };
}

fn keep_thrown(value: JsValue) -> Thrown {
    THROWN.with_borrow_mut(|thrown| {
        thrown.get_or_insert(value);
    });
    Thrown
}

/// 結果を返すか、失敗を投げる値にする。
fn finish<T>(result: Result<T, Failure>) -> Result<T, JsValue> {
    let thrown = THROWN.take();
    result.map_err(|failure| match failure.to_json() {
        Some(json) => json.into(),
        None => thrown.unwrap_or(JsValue::UNDEFINED),
    })
}

fn json<T: Serialize>(result: Result<T, Failure>) -> Result<String, JsValue> {
    finish(result.and_then(|value| serde_json::to_string(&value).map_err(|_| BAD_REQUEST)))
}

/// 実行環境に panic の場所を伝える。中身の文には局面や手が入りうるので出さない。
#[wasm_bindgen(start)]
fn start() {
    std::panic::set_hook(Box::new(|info| {
        let place = info
            .location()
            .map_or(String::new(), |at| format!("{}:{}", at.file(), at.line()));
        wasm_bindgen::throw_str(&format!("book-wasm panicked at {place}"));
    }));
}

struct Source {
    source: JsSource,
    size: u64,
}

impl ReadAt for Source {
    fn size(&self) -> u64 {
        self.size
    }

    fn read_at(&self, offset: u64, target: &mut [u8]) -> io::Result<()> {
        let end = offset.checked_add(target.len() as u64);
        if end.is_none_or(|end| end > self.size) {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        Ok(self
            .source
            .read(offset as f64, target)
            .map_err(keep_thrown)?)
    }
}

struct Sink(JsSink);

impl Write for Sink {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.write(bytes).map_err(keep_thrown)?;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// 開いた定跡。
#[wasm_bindgen]
pub struct Book(Reader<Source>);

#[wasm_bindgen]
impl Book {
    #[wasm_bindgen(constructor)]
    pub fn new(source: JsSource, cache_bytes: u32) -> Result<Book, JsValue> {
        // 小数から整数への変換は範囲の端で止まる。
        let size = source.size()? as u64;
        finish(Reader::open(Source { source, size }, cache_bytes)).map(Self)
    }

    /// `{ format, bytes, positions, moves, indexed }`
    pub fn info(&self) -> Result<String, JsValue> {
        json(Ok(self.0.info()))
    }

    /// 索引を `max_bytes` ほど先まで作る。`BookProgress`
    pub fn index_step(&mut self, max_bytes: f64) -> Result<String, JsValue> {
        json(self.0.index_step(max_bytes as u64))
    }

    /// 完成した索引。作りかけなら無い。
    pub fn save_index(&self) -> Option<Vec<u8>> {
        self.0.save_index()
    }

    pub fn load_index(&mut self, bytes: &[u8]) -> Result<(), JsValue> {
        finish(self.0.load_index(bytes))
    }

    /// 足した手の全部を置き換える。重ねてあった値は外れる。`steps` は足した順の `AddedStep[]`。使われるかの
    /// `boolean[]` を同じ順で返す。
    pub fn set_added(&mut self, steps: &str) -> Result<String, JsValue> {
        json(parse::<Vec<_>>(steps).and_then(|steps| self.0.set_added(&steps)))
    }

    /// `preview` が返した値を重ねる。空の文字列なら外す。
    pub fn set_values(&mut self, values: &str) -> Result<(), JsValue> {
        finish(self.0.set_values(values))
    }

    /// `BookLine`
    pub fn opening(&self) -> Result<String, JsValue> {
        json(self.0.opening())
    }

    /// `BookPosition`
    pub fn position(&self, sfen: &str) -> Result<String, JsValue> {
        json(self.0.position(sfen))
    }

    /// `LineResult`。最後の局面から、1 位の手で `extend` 手まで延ばす。
    pub fn line(&self, line: &str, extend: u32) -> Result<String, JsValue> {
        json(parse(line).and_then(|line| self.0.line(&line, extend)))
    }

    /// 1 手ぶんの `AheadMove`。上に並ぶ手の先が残っていれば、1 つだけたどって `null`。`request` は `AheadRequest`
    /// から `moves` を除いたもの。
    pub fn ahead(&self, request: &str, usi: &str) -> Result<String, JsValue> {
        json(parse(request).and_then(|request| self.0.ahead(&request, usi)))
    }

    /// `ahead` と同じで、`replies` が続きの全部。
    pub fn continuation(&self, request: &str, usi: &str) -> Result<String, JsValue> {
        json(parse(request).and_then(|request| self.0.continuation(&request, usi)))
    }

    /// `ParentPosition[]`
    pub fn parents(&self, sfen: &str) -> Result<String, JsValue> {
        json(self.0.parents(sfen))
    }

    /// `BookRoute`
    pub fn route(&self, sfen: &str) -> Result<String, JsValue> {
        json(Routes::default().find(&self.0, sfen))
    }

    /// `PositionSfen[]`
    pub fn with_board(&self, board: &str) -> Result<String, JsValue> {
        json(self.0.with_board(board))
    }

    /// 評価値が伝播済みかを、1 局面を引くだけ進めて調べる。`Checked`。まだ決まらなければ `null`。
    pub fn check_step(&self) -> Result<String, JsValue> {
        json(self.0.check_step())
    }

    /// 同じ定跡で調べた `Checked` を使う。`null` なら、調べた結果を捨てる。
    pub fn set_checked(&self, checked: &str) -> Result<(), JsValue> {
        finish(parse(checked).map(|checked| self.0.set_checked(checked)))
    }

    /// `{ status, changedPositions, values, steps }`。`steps` は `set_added` の順の `{ connected, value }`
    pub fn preview(&self, limit: u32) -> Result<String, JsValue> {
        json(self.0.preview(limit))
    }
}

/// 似た局面を探している途中の状態。
#[wasm_bindgen]
pub struct Similar(similar::Similar);

#[wasm_bindgen]
impl Similar {
    #[wasm_bindgen(constructor)]
    pub fn new(book: &Book, query: &str, count: u32, max_places: u32) -> Result<Similar, JsValue> {
        let query = finish(parse(query))?;
        finish(similar::Similar::new(&book.0, &query, count, max_places)).map(Self)
    }

    /// `{ done, total, finished, found }`。`found` は新しく決まった `SimilarPosition[]`
    pub fn step(&mut self, book: &Book, max_bytes: f64) -> Result<String, JsValue> {
        json(self.0.step(&book.0, max_bytes as u64))
    }
}

/// 盤に置いた駒を含む局面を探している途中の状態。
#[wasm_bindgen]
pub struct Placed(placed::Placed);

#[wasm_bindgen]
impl Placed {
    /// `placement` は SFEN の盤の部分。
    #[wasm_bindgen(constructor)]
    pub fn new(placement: &str) -> Result<Placed, JsValue> {
        finish(placed::Placed::new(placement)).map(Self)
    }

    /// `{ done, total, finished, matched, found }`。`found` は、終わったときに渡す `PlacedPosition[]`
    pub fn step(&mut self, book: &Book, max_bytes: f64) -> Result<String, JsValue> {
        json(self.0.step(&book.0, max_bytes as u64))
    }
}

/// 切り出して書いた局面の数。`pause` は、たどって見つけた局面の数を受け取る。投げれば止まる。
#[wasm_bindgen]
pub async fn cut(
    book: &Book,
    request: String,
    sink: JsSink,
    pause: JsPause,
) -> Result<f64, JsValue> {
    let pause = async |found: u64| {
        let passed = pause.call(&JsValue::NULL, found as f64).await;
        passed.map_err(|value| {
            keep_thrown(value);
            Failure::Thrown
        })
    };
    let positions = match parse(&request) {
        Ok(request) => book.0.cut(&request, Sink(sink), pause).await,
        Err(failure) => Err(failure),
    };
    finish(positions.map(|positions| positions as f64))
}

/// `ExportEstimate` のうち `method`・`positions`・`memoryBytes` と、書き出すファイルの見込みの `bytes`。
/// `full` なら、全体を解く見積もりにする。
#[wasm_bindgen]
pub fn estimate_export(book: &Book, full: bool) -> Result<String, JsValue> {
    json(book.0.estimate_export(full))
}

/// `bytes` を確保できるかを試して返す。
#[wasm_bindgen]
pub fn reserve(bytes: f64) -> Result<(), JsValue> {
    finish(export::reserve(bytes as u64))
}

/// `ExportResult` のうち `file`・`stamp`・`seconds` を除いたもの。影響する所だけでは解けなければ、書かずに `null`。
#[wasm_bindgen]
pub fn export_book(
    book: &Book,
    method: &str,
    sink: JsSink,
    progress: JsProgress,
) -> Result<String, JsValue> {
    let scope = match method {
        "partial" => Scope::Partial,
        "full" => Scope::Full,
        _ => return finish(Err(BAD_REQUEST)),
    };
    let on_progress = &mut |stage: Stage, done: u64, total: u64| {
        let (done, total) = (done as f64, total as f64);
        match progress.call(&JsValue::NULL, stage.name(), done, total) {
            Ok(()) => ControlFlow::Continue(()),
            Err(value) => {
                keep_thrown(value);
                ControlFlow::Break(())
            }
        }
    };
    json(book.0.export(scope, Sink(sink), on_progress))
}

/// 並びの崩れた小さい `.db` を並べ直したもの。
#[wasm_bindgen]
pub fn sort_db(bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
    finish(write::sort_db(bytes).map_err(Failure::from))
}

/// `book` に足した手だけの `.db`。`steps` は `AddedStep[]`
#[wasm_bindgen]
pub fn write_added(book: &Book, steps: &str) -> Result<Vec<u8>, JsValue> {
    finish(parse::<Vec<_>>(steps).and_then(|steps| added::write_added(&book.0.file, &steps)))
}

/// 足した手だけの `.db` の中身。`book` に足すための、手数の順の `AddedStep[]`
#[wasm_bindgen]
pub fn read_added(book: &Book, bytes: &[u8]) -> Result<String, JsValue> {
    json(added::read_added(&book.0.file, bytes))
}
