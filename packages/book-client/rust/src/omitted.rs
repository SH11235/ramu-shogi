//! 切り出した定跡に書かれていない手。
//!
//! 起点までの道の局面には、通った手しか残さない。手前の手の値は、残さなかった手から決まっていることがあるので、
//! それをほかのソフトが読み飛ばす所に控えておく。値を伝え直すときは、控えた手を書き足した定跡を解き、外に出す値と
//! ファイルからは除く。

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{self, Write};
use std::ops::{ControlFlow, Range};
use std::rc::Rc;

use rshogi_book_file::book::{BookFile, Entry, Format, Layout, Options, Row};
use rshogi_book_file::error::Error;
use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::layer::Layer;
use rshogi_book_file::merge::{Outcome, Preview, preview};
use rshogi_book_file::source::ReadAt;

use crate::export::{DRAW, YBB_POSITION_BYTES};
use crate::failure::{BAD_REQUEST, Result};
use crate::reader::{Reader, recorded};
use crate::wire::is_same;

const YBB_HEADER_BYTES: usize = 32;
/// 控えの行の頭。`.db` ではコメントになり、最初の局面の前に並べる。
const MARK: &str = "# OMITTED: ";
/// `.ybb` では、控えの行の後ろに、その長さ (u32) とこの印を続けて、手の領域の後ろに置く。
const YBB_MARK: &[u8; 16] = b"OMITTED-MOVES-1\0";
/// 控えを探して読む量の上限。
const MAX_NOTE_BYTES: u64 = 1 << 20;

/// 書かれていない手。定跡に書かれた向きの局面ごと。
pub(crate) type Omitted = BTreeMap<Key, Vec<Row>>;
/// 書き足した手。定跡に書かれた向きの局面ごと。
type Written = BTreeMap<Key, Filled>;

struct Filled {
    /// 書き足した最初の行の番号。
    first: usize,
    rows: Vec<Row>,
    /// 書き足さないときに並ぶ行の、書き足したときの番号。
    shown: Vec<usize>,
}

impl Filled {
    /// 外に出さない手と、その行の番号。残りは、同じ手を足してある。
    fn hidden(&self) -> impl Iterator<Item = (usize, &Row)> {
        let rows = (self.first..).zip(&self.rows);
        rows.filter(|(i, _)| !self.shown.contains(i))
    }
}

/// 書かれていない手を書き足した定跡。
pub(crate) struct Completed<S> {
    pub book: BookFile<Spliced<S>>,
    written: Written,
}

/// `omitted` の控え。無ければ空。
pub(crate) fn note(format: Format, omitted: &Omitted) -> Result<Vec<u8>> {
    let mut text = String::new();
    for (key, rows) in omitted {
        text += MARK;
        text += &key.sfen()?;
        for row in rows {
            text += &format!(" {} {} {}", row.mv.usi(), row.value, row.depth);
        }
        text += match format {
            Format::Db(style) if style.crlf => "\r\n",
            _ => "\n",
        };
    }
    let mut note = text.into_bytes();
    if !note.is_empty() && matches!(format, Format::Ybb { .. }) {
        note.extend((note.len() as u32).to_le_bytes());
        note.extend(YBB_MARK);
    }
    Ok(note)
}

fn parse(line: &str) -> Option<(Key, Vec<Row>)> {
    let mut words = line.strip_prefix(MARK)?.split_ascii_whitespace();
    let sfen = [words.next()?, words.next()?, words.next()?].join(" ");
    let (board, _) = Board::from_sfen(&sfen).ok()?;
    let mut rows = Vec::new();
    while let Some(usi) = words.next() {
        rows.push(Row {
            mv: BookMove::from_usi(usi),
            value: words.next()?.parse().ok()?,
            scored: true,
            depth: words.next()?.parse().ok()?,
            count: 0,
        });
    }
    Some((board.key().ok()?, rows))
}

/// 最初の局面の前に `note` を挟んで、`.db` を書く。
pub(crate) struct Noted<W> {
    pub out: W,
    pub note: Vec<u8>,
}

impl<W: Write> Write for Noted<W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.starts_with(b"sfen ") {
            self.out.write_all(&std::mem::take(&mut self.note))?;
        }
        self.out.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.out.flush()
    }
}

impl<S: ReadAt> Reader<S> {
    pub(crate) fn omitted(&self) -> Result<&Omitted> {
        if let Some(omitted) = self.omitted.get() {
            return Ok(omitted);
        }
        let read = self.read_omitted()?;
        Ok(self.omitted.get_or_init(|| read))
    }

    fn read_omitted(&self) -> Result<Omitted> {
        let note = self.read_note()?;
        let mut omitted = Omitted::new();
        for (key, mut rows) in String::from_utf8_lossy(&note).lines().filter_map(parse) {
            let Some(entry) = self.file.find(&key)? else {
                continue;
            };
            let position = key.board()?.position()?;
            // 控えた後で足して書き出した手は、もう書かれている。
            rows.retain(|omitted| {
                let is_written = entry.rows.iter().any(|row| is_same(row.mv, omitted.mv));
                !is_written && omitted.mv.legal(&position).is_some()
            });
            if !rows.is_empty() {
                omitted.insert(key, rows);
            }
        }
        // 先の局面も書かれている手の値は、書き出したときに変わっていることがある。
        let mut updated = omitted.clone();
        for (key, rows) in &mut updated {
            let board = key.board()?;
            for row in rows {
                let next = board.play(row.mv).ok_or(BAD_REQUEST)?.key()?;
                let Some(next) = self.file.find_either(&next)? else {
                    continue;
                };
                let next = recorded(next)?;
                let best = best_legal(&next)?.max(highest(omitted.get(&next.key)));
                let value = best.unwrap_or(DRAW).saturating_neg();
                let value = match self.file.format() {
                    Format::Ybb { .. } => value.min(i16::MAX.into()),
                    Format::Db(_) => value,
                };
                // 同じ値の手が並ぶと、選ばれなかった手は 1 低く書かれる。
                if !(value.saturating_sub(1)..=value).contains(&row.value) {
                    row.value = value;
                }
            }
        }
        Ok(updated)
    }

    fn read_note(&self) -> Result<Vec<u8>> {
        let (source, size) = (self.file.source(), self.file.size());
        let range = match self.file.layout() {
            Layout::Db(layout) => 0..layout.entries_start.min(MAX_NOTE_BYTES),
            Layout::Ybb(layout) => {
                let mut tail = [0; 4 + YBB_MARK.len()];
                let end = size - layout.rows_start;
                let Some(end) = end.checked_sub(tail.len() as u64) else {
                    return Ok(Vec::new());
                };
                source.read_at(layout.rows_start + end, &mut tail)?;
                let [a, b, c, d, mark @ ..] = tail;
                let len = u64::from(u32::from_le_bytes([a, b, c, d]));
                if mark != *YBB_MARK || len > end.min(MAX_NOTE_BYTES) {
                    return Ok(Vec::new());
                }
                let end = layout.rows_start + end;
                end - len..end
            }
        };
        let mut note = vec![0; (range.end - range.start) as usize];
        source.read_at(range.start, &mut note)?;
        Ok(note)
    }

    /// `layer` を足して解くための、書かれていない手を書き足した定跡。書き足すものが無ければ `None`。
    pub(crate) fn completed(&self, layer: &Layer) -> Result<Option<Completed<S>>> {
        let mut written = Written::new();
        for (key, rows) in self.omitted()? {
            let entry = self.file.find(key)?.ok_or(BAD_REQUEST)?;
            let first = entry.rows.len();
            let mut next = first + rows.len();
            // 足した手は、元からある手と同じならその行に重なり、ほかは後ろに並ぶ。
            let added = layer.find_either(&self.file, key)?;
            let added = added.map_or(Vec::new(), |found| found.entry.rows);
            let place = |added: &Row| {
                let is_added = |row: &Row| is_same(row.mv, added.mv);
                if entry.rows.iter().any(is_added) {
                    return None;
                }
                Some(rows.iter().position(is_added).map_or_else(
                    || {
                        next += 1;
                        next - 1
                    },
                    |i| first + i,
                ))
            };
            let shown = (0..first).chain(added.iter().filter_map(place)).collect();
            let rows = rows.clone();
            written.insert(*key, Filled { first, rows, shown });
        }
        if written.is_empty() {
            return Ok(None);
        }
        let options = Options {
            cache_bytes: self.cache_bytes as usize,
            ..Options::default()
        };
        let source = Spliced {
            source: Rc::clone(&self.file.source().source),
            splices: self.splices(&written)?,
        };
        let book = BookFile::open_with(source, options)?;
        Ok(Some(Completed { book, written }))
    }

    fn splices(&self, written: &Written) -> Result<Vec<Splice>> {
        let size = self.file.size();
        let mut splices = Vec::new();
        // `.ybb` の手の場所はファイルの順でなくてよいので、行を足す局面の手を全部、後ろに写す。
        let mut tail = Vec::new();
        for (key, Filled { rows: added, .. }) in written {
            let span = self.file.locate(key)?.span;
            match self.file.layout() {
                Layout::Db(_) => {
                    let mut last = [0];
                    self.file.source().read_at(span.end - 1, &mut last)?;
                    let newline = if last == *b"\n" { "" } else { "\n" };
                    let line = |row: &Row| {
                        let Row {
                            mv, value, depth, ..
                        } = row;
                        format!("{} none {value} {depth}\n", mv.usi())
                    };
                    let lines: String = added.iter().map(line).collect();
                    splices.push(Splice {
                        range: span.end..span.end,
                        bytes: format!("{newline}{lines}").into_bytes(),
                    });
                }
                Layout::Ybb(layout) => {
                    let index = YBB_HEADER_BYTES as u64;
                    let at = index + span.start * YBB_POSITION_BYTES;
                    let mut record = Record([0; YBB_POSITION_BYTES as usize]);
                    self.file.source().read_at(at, &mut record.0)?;
                    let start = tail.len();
                    let rows = record.count() * layout.row_bytes;
                    tail.resize(start + rows as usize, 0);
                    let from = layout.rows_start + record.offset();
                    self.file.source().read_at(from, &mut tail[start..])?;
                    for row in added {
                        let end = tail.len() + layout.row_bytes as usize;
                        tail.extend(row.mv.raw().to_le_bytes());
                        tail.extend((row.value as i16).to_le_bytes());
                        tail.extend((row.depth as u16).to_le_bytes());
                        tail.truncate(end);
                    }
                    let count = record.count() + added.len() as u64;
                    record.set_rows(size - layout.rows_start + start as u64, count);
                    splices.push(Splice {
                        range: at..at + YBB_POSITION_BYTES,
                        bytes: record.0.to_vec(),
                    });
                }
            }
        }
        if !tail.is_empty() {
            splices.push(Splice {
                range: size..size,
                bytes: tail,
            });
        }
        splices.sort_by_key(|splice| splice.range.start);
        Ok(splices)
    }

    /// 足した手の値を伝え直す。解けないときの理由は、呼ぶ側で見分ける。
    pub(crate) fn solved(
        &self,
        limit: usize,
    ) -> Result<std::result::Result<Outcome<Preview>, Error>> {
        let layer = &self.added.layer;
        let go_on = &mut |_| ControlFlow::Continue(());
        let Some(Completed { book, written }) = self.completed(layer)? else {
            return Ok(preview(&self.file, layer, DRAW, limit, go_on));
        };
        let mut solved = preview(&book, layer, DRAW, limit, go_on);
        if let Ok(Outcome::Done(Preview { values, .. })) = &mut solved {
            for (key, Filled { shown, .. }) in &written {
                if let Some(values) = values.get_mut(key) {
                    *values = shown.iter().map(|&i| values[i]).collect();
                }
            }
        }
        Ok(solved)
    }
}

impl<S> Completed<S> {
    /// 外に出さない手の数。
    pub(crate) fn hidden(&self) -> u64 {
        self.written
            .values()
            .map(|filled| filled.hidden().count() as u64)
            .sum()
    }
}

/// 書かれていない手のうち、いちばん高い値。
pub(crate) fn highest(omitted: Option<&Vec<Row>>) -> Option<i32> {
    omitted.into_iter().flatten().map(|row| row.value).max()
}

/// 指せる手のうち、いちばん高い値。
pub(crate) fn best_legal(entry: &Entry) -> Result<Option<i32>> {
    let position = entry.key.board()?.position()?;
    let rows = entry.rows.iter();
    let legal = rows.filter(|row| row.mv.legal(&position).is_some());
    Ok(legal.map(|row| row.value).max())
}

/// `.ybb` の 1 局面の記録。
struct Record([u8; YBB_POSITION_BYTES as usize]);

impl Record {
    fn key(&self) -> Option<Key> {
        self.0.first_chunk().map(|bytes| Key::from_bytes(*bytes))
    }

    /// 手の領域の先頭からの位置。
    fn offset(&self) -> u64 {
        let [.., a, b, c, d, e, f, g, h, _, _, _, _] = self.0;
        u64::from_le_bytes([a, b, c, d, e, f, g, h])
    }

    fn count(&self) -> u64 {
        let [.., low, high] = self.0;
        u16::from_le_bytes([low, high]).into()
    }

    fn set_rows(&mut self, offset: u64, count: u64) {
        self.0[32..40].copy_from_slice(&offset.to_le_bytes());
        self.0[42..].copy_from_slice(&(count as u16).to_le_bytes());
    }
}

/// 元の範囲の代わりに読ませるもの。
#[derive(Debug)]
struct Splice {
    range: Range<u64>,
    bytes: Vec<u8>,
}

/// 一部を差し替えて読ませるファイル。
#[derive(Debug)]
pub(crate) struct Spliced<S> {
    source: Rc<S>,
    /// 前から順で、重ならない。
    splices: Vec<Splice>,
}

impl<S> Spliced<S> {
    pub(crate) fn whole(source: S) -> Self {
        Self {
            source: Rc::new(source),
            splices: Vec::new(),
        }
    }
}

impl<S: ReadAt> ReadAt for Spliced<S> {
    fn size(&self) -> u64 {
        let changed = |size, Splice { range, bytes }: &Splice| {
            size - (range.end - range.start) + bytes.len() as u64
        };
        self.splices.iter().fold(self.source.size(), changed)
    }

    fn read_at(&self, offset: u64, target: &mut [u8]) -> io::Result<()> {
        let wanted = offset..offset.saturating_add(target.len() as u64);
        // `start` から `len` バイトのうち、読む所の、そこでの範囲と `target` での範囲。
        let part = |start: u64, len: u64| {
            let from = wanted.start.max(start);
            let to = wanted.end.min(start + len);
            (from < to).then(|| {
                let inner = (from - start) as usize..(to - start) as usize;
                let outer = (from - offset) as usize..(to - offset) as usize;
                (inner, outer)
            })
        };
        // 差し替えた後での位置と、元のファイルでの位置。
        let (mut at, mut from) = (0, 0);
        for Splice { range, bytes } in &self.splices {
            let len = range.start - from;
            if let Some((inner, outer)) = part(at, len) {
                let start = from + inner.start as u64;
                self.source.read_at(start, &mut target[outer])?;
            }
            at += len;
            if let Some((inner, outer)) = part(at, bytes.len() as u64) {
                target[outer].copy_from_slice(&bytes[inner]);
            }
            at += bytes.len() as u64;
            from = range.end;
        }
        let rest = self.source.size() - from;
        if wanted.end > at + rest {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        if let Some((inner, outer)) = part(at, rest) {
            let start = from + inner.start as u64;
            self.source.read_at(start, &mut target[outer])?;
        }
        Ok(())
    }
}

/// 外に出さない手を除いて `out` に書く。`.ybb` には、最後に控えを付け直す。
pub(crate) struct Without<'a, W> {
    out: W,
    written: &'a Written,
    form: Form,
}

enum Form {
    Db {
        /// 局面の SFEN ごとの、除く手。
        moves: HashMap<Vec<u8>, Vec<String>>,
        /// 今の局面の SFEN。
        current: Vec<u8>,
        /// 改行がまだ届いていない行。
        line: Vec<u8>,
    },
    Ybb {
        format: Format,
        /// 揃っていない header か、局面の記録。
        head: Vec<u8>,
        /// 受け取った量。
        at: u64,
        /// 手の領域の始まり。header を読むまで `None`。
        rows_start: Option<u64>,
        row_bytes: u64,
        /// ここまでの局面の手の数と、そのうち除く数。
        rows: u64,
        cut_rows: u64,
        /// 除く範囲。前から順。
        cuts: VecDeque<Range<u64>>,
    },
}

impl<'a, W: Write> Without<'a, W> {
    pub(crate) fn new<S>(out: W, completed: &'a Completed<S>, format: Format) -> Result<Self> {
        let written = &completed.written;
        let form = match format {
            Format::Db(_) => {
                let moves = written.iter().map(|(key, filled)| {
                    let moves = filled.hidden().map(|(_, row)| row.mv.usi()).collect();
                    Ok((format.sort_key(key)?, moves))
                });
                Form::Db {
                    moves: moves.collect::<Result<_>>()?,
                    current: Vec::new(),
                    line: Vec::new(),
                }
            }
            Format::Ybb { .. } => Form::Ybb {
                format,
                head: Vec::with_capacity(YBB_POSITION_BYTES as usize),
                at: 0,
                rows_start: None,
                row_bytes: 0,
                rows: 0,
                cut_rows: 0,
                cuts: VecDeque::new(),
            },
        };
        Ok(Self { out, written, form })
    }

    pub(crate) fn finish(mut self) -> Result<W> {
        match &self.form {
            // 改行で終わらない最後の行。
            Form::Db { line, .. } => self.out.write_all(line)?,
            Form::Ybb { format, .. } => {
                let mut omitted = Omitted::new();
                for (key, filled) in self.written {
                    let rows: Vec<_> = filled.hidden().map(|(_, row)| *row).collect();
                    if !rows.is_empty() {
                        omitted.insert(*key, rows);
                    }
                }
                self.out.write_all(&note(*format, &omitted)?)?;
            }
        }
        Ok(self.out)
    }
}

impl<W: Write> Write for Without<'_, W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        match &mut self.form {
            Form::Db {
                moves,
                current,
                line,
            } => {
                for part in bytes.split_inclusive(|&byte| byte == b'\n') {
                    line.extend_from_slice(part);
                    if !part.ends_with(b"\n") {
                        break;
                    }
                    if let Some(sfen) = line.strip_prefix(b"sfen ") {
                        let mut spaces = (0..sfen.len()).filter(|&i| sfen[i] == b' ');
                        let end = spaces.nth(2).unwrap_or(sfen.trim_ascii_end().len());
                        current.clear();
                        current.extend_from_slice(&sfen[..end]);
                    }
                    let mut columns = line.split(u8::is_ascii_whitespace);
                    let mv = columns.find(|column| !column.is_empty());
                    let mut cut = moves.get(current).into_iter().flatten();
                    if !cut.any(|usi| Some(usi.as_bytes()) == mv) {
                        self.out.write_all(line)?;
                    }
                    line.clear();
                }
            }
            Form::Ybb {
                head,
                at,
                rows_start,
                row_bytes,
                rows,
                cut_rows,
                cuts,
                ..
            } => {
                let mut rest = bytes;
                while !rest.is_empty() {
                    if rows_start.is_some_and(|start| *at >= start) {
                        let cut = cuts.front().cloned().unwrap_or(u64::MAX..u64::MAX);
                        let is_cut = *at >= cut.start;
                        let end = if is_cut { cut.end } else { cut.start };
                        let len = (end - *at).min(rest.len() as u64);
                        let (part, after) = rest.split_at(len as usize);
                        if !is_cut {
                            self.out.write_all(part)?;
                        }
                        rest = after;
                        *at += len;
                        if *at == cut.end {
                            cuts.pop_front();
                        }
                        continue;
                    }
                    let size = rows_start.map_or(YBB_HEADER_BYTES, |_| YBB_POSITION_BYTES as usize);
                    let len = (size - head.len()).min(rest.len());
                    let (part, after) = rest.split_at(len);
                    head.extend_from_slice(part);
                    rest = after;
                    *at += len as u64;
                    if head.len() < size {
                        break;
                    }
                    if let Ok(bytes) = <[u8; YBB_POSITION_BYTES as usize]>::try_from(&head[..]) {
                        let mut record = Record(bytes);
                        let count = record.count();
                        let offset = (*rows - *cut_rows) * *row_bytes;
                        let cut = record.key().and_then(|key| self.written.get(&key));
                        let known = cuts.len();
                        for (i, _) in cut.into_iter().flat_map(Filled::hidden) {
                            let row = *rows + i as u64;
                            let start = rows_start.unwrap_or_default() + row * *row_bytes;
                            cuts.push_back(start..start + *row_bytes);
                        }
                        let len = (cuts.len() - known) as u64;
                        record.set_rows(offset, count - len);
                        *rows += count;
                        *cut_rows += len;
                        self.out.write_all(&record.0)?;
                    } else {
                        let positions = head[16..24].iter().rev();
                        let positions = positions.fold(0, |n, &byte| n << 8 | u64::from(byte));
                        *rows_start = Some(*at + positions * YBB_POSITION_BYTES);
                        *row_bytes = if head[24] == 1 { 6 } else { 4 };
                        self.out.write_all(head)?;
                    }
                    head.clear();
                }
            }
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.out.flush()
    }
}
