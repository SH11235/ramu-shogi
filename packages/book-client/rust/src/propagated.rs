//! 開いた定跡の評価値が、千日手まで含めて伝播済みかを調べる。
//!
//! 千日手の輪の中では、どんな値でも手の値と行き先の値が合う。解き直しても値が変わらないことまで確かめる。

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::ops::ControlFlow;

use rshogi_book_file::book::{BookFile, Entry, Layout, Row};
use rshogi_book_file::error::Error;
use rshogi_book_file::key::Key;
use rshogi_book_file::layer::Layer;
use rshogi_book_file::merge::{Method, Outcome, Sample, merge, sample};
use rshogi_book_file::solve::{Graph, solve};
use rshogi_book_file::source::ReadAt;
use rshogi_core::types::Color;

use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;

/// 全体を解き直して確かめる定跡の、局面の数の上限。
const WHOLE: usize = 4_000;
/// それより大きな定跡から抜き取る局面の数。
const POSITIONS: usize = 64;
/// 並んだ局面は似ているので、離れた所から分けて抜き取る。
const BLOCKS: u64 = 4;
/// 抜き取った 1 局面の先で、解き直す局面の数の上限。
const AROUND: usize = 1_000;
/// 抜き取った局面の全部で、解き直す局面の数の上限。
const FOLLOWED: usize = 4_000;

impl<S: ReadAt> Reader<S> {
    /// 抜き取った局面で、手の値と行き先の値を比べた結果。
    pub(crate) fn sample(&self) -> Result<Sample> {
        if let Some(sampled) = self.sampled.get() {
            return Ok(sampled);
        }
        let go_on = &mut |_| ControlFlow::Continue(());
        let sampled = sample(&self.file, DRAW, POSITIONS, go_on)?;
        self.sampled.set(Some(sampled));
        Ok(sampled)
    }

    /// 抜き取った中に、値が無いので 0 として計算する手があるか。
    pub fn has_unscored(&self) -> Result<bool> {
        Ok(self.sample()?.unscored > 0)
    }

    /// 解き直しても値が変わらないか。大きな定跡では、抜き取った局面とその先だけで調べる。
    pub fn propagated(&self) -> Result<bool> {
        if let Some(propagated) = self.propagated.get() {
            return Ok(propagated);
        }
        let as_a_whole = if self.has_at_most(WHOLE)? {
            is_unchanged(&self.file)?
        } else {
            None
        };
        let propagated = match as_a_whole {
            Some(unchanged) => unchanged,
            None => self.sample_is_propagated()?,
        };
        self.propagated.set(Some(propagated));
        Ok(propagated)
    }

    fn has_at_most(&self, count: usize) -> Result<bool> {
        for (i, entry) in self.file.keys().take(count + 1).enumerate() {
            entry?;
            if i == count {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn sample_is_propagated(&self) -> Result<bool> {
        let Sample {
            inside, matched, ..
        } = self.sample()?;
        // 中へ進む手が抜き取りに無くても、全局面を見たのなら、伝える値が無いと分かる。
        let is_known = inside > 0 || self.has_at_most(POSITIONS)?;
        if !is_known || matched != inside {
            return Ok(false);
        }
        let span = match self.file.layout() {
            Layout::Db(_) => self.file.size(),
            Layout::Ybb(layout) => layout.positions,
        };
        let mut seen = HashSet::new();
        for block in 0..BLOCKS {
            let entries = self.file.entries_from(span / BLOCKS * block);
            for entry in entries.take(POSITIONS / BLOCKS as usize) {
                if !self.is_unchanged_after(entry?, &mut seen)? {
                    return Ok(false);
                }
            }
        }
        Ok(true)
    }

    /// `start` から 1 位と同じ値の手をたどって着く局面を解き直して、値が変わらないか。
    ///
    /// 値が正しくなければ、それを支える輪は、同じ値の手だけでたどれる。たどらない手の先は、書かれた値のままにする。
    fn is_unchanged_after(&self, start: Entry, seen: &mut HashSet<Key>) -> Result<bool> {
        let mut ids = HashMap::new();
        let mut places = Vec::new();
        let mut stack = vec![start];
        while let Some(entry) = stack.pop() {
            if places.len() == AROUND || seen.len() == FOLLOWED {
                break;
            }
            if !seen.insert(entry.key) {
                continue;
            }
            let Some((place, next)) = self.place(&entry)? else {
                return Ok(false);
            };
            ids.insert(entry.key, places.len() as u32);
            places.push(place);
            // 値の高い手から先に、行き止まりまで進む。
            stack.extend(next.into_iter().rev());
        }
        match solve_places(&places, &ids) {
            Ok(values) => Ok(places
                .iter()
                .zip(values)
                .all(|(place, value)| place.value == value)),
            // 双方が王手を続ける輪などは解けないので、書かれた値を疑わない。
            Err(_) => Ok(true),
        }
    }

    /// 局面と、1 位と同じ値の手の先。手の値が行き先の値と合わなければ `None`。
    fn place(&self, entry: &Entry) -> Result<Option<(Place, Vec<Entry>)>> {
        let board = entry.key.board()?;
        let position = board.position()?;
        let mut rows = Vec::with_capacity(entry.rows.len());
        for row in &entry.rows {
            if let Some(mv) = row.mv.legal(&position) {
                rows.push((row.value, row.mv, position.gives_check(mv)));
            }
        }
        rows.sort_by_key(|(value, ..)| Reverse(*value));
        let value = rows.first().map_or(DRAW, |(value, ..)| *value);
        let mut place = Place {
            turn: entry.key.turn(),
            value,
            other: None,
            supports: Vec::new(),
        };
        let mut next = Vec::new();
        for (written, mv, check) in rows {
            let mut other = written;
            // 同じ値の手が並ぶと、選ばれなかった手は 1 低く書かれる。
            if written >= value.saturating_sub(1) {
                let child = board.play(mv).ok_or(BAD_REQUEST)?.key()?;
                if let Some(child) = self.recorded(&child)? {
                    let after = best_value(&child)?.saturating_neg();
                    if ![Some(0), Some(1)].contains(&after.checked_sub(written)) {
                        return Ok(None);
                    }
                    if after == value {
                        place.supports.push((child.key, check));
                        next.push(child);
                        continue;
                    }
                    other = after;
                }
            }
            place.other = place.other.max(Some(other));
        }
        Ok(Some((place, next)))
    }

    /// 元の定跡に書かれた向きの局面。
    fn recorded(&self, key: &Key) -> Result<Option<Entry>> {
        let Some(found) = self.file.find_either(key)? else {
            return Ok(None);
        };
        Ok(Some(if found.flipped {
            found.entry.flipped()?
        } else {
            found.entry
        }))
    }
}

/// 解き直す局面。
struct Place {
    turn: Color,
    /// 書かれた値。
    value: i32,
    /// 1 位と同じ値で定跡の中へ進む手の、行き先と、王手か。
    supports: Vec<(Key, bool)>,
    /// それ以外の手のうち、いちばん高い値。
    other: Option<i32>,
}

/// `ids` は `places` での番号。無い行き先へ進む手は、書かれた値のままにする。
fn solve_places(places: &[Place], ids: &HashMap<Key, u32>) -> std::result::Result<Vec<i32>, Error> {
    let moves = places.iter().map(|place| place.supports.len()).sum();
    let mut graph = Graph::new(places.len(), moves, DRAW)?;
    for place in places {
        let inside = |(key, check): &(Key, bool)| ids.get(key).map(|&id| (id, *check));
        let is_cut = place
            .supports
            .iter()
            .any(|support| inside(support).is_none());
        let leaf = place.other.max(is_cut.then_some(place.value));
        let moves = place.supports.iter().filter_map(inside);
        graph.push(place.turn == Color::Black, leaf, moves)?;
    }
    Ok(solve(&graph, &mut |_| ControlFlow::Continue(()))?.value)
}

fn best_value(entry: &Entry) -> Result<i32> {
    let position = entry.key.board()?.position()?;
    let legal = |row: &&Row| row.mv.legal(&position).is_some();
    let best = entry.rows.iter().filter(legal).map(|row| row.value).max();
    Ok(best.unwrap_or(DRAW))
}

/// 全体を解き直しても値が変わらないか。解けない定跡なら `None`。
fn is_unchanged<S: ReadAt>(book: &BookFile<S>) -> Result<Option<bool>> {
    let mut out = Vec::new();
    let go_on = &mut |_| ControlFlow::Continue(());
    let summary = match merge(book, &Layer::new(), DRAW, Method::Full, &mut out, go_on) {
        Ok(Outcome::Done(summary)) => summary,
        Err(Error::Io(error)) => return Err(error.into()),
        // 双方が王手を続ける輪があるときなど。
        Ok(Outcome::TooWide) | Err(_) => return Ok(None),
    };
    if summary.changed_values > 0 {
        return Ok(Some(false));
    }
    let solved = BookFile::open(out)?;
    for (before, after) in book.entries().zip(solved.entries()) {
        // 同じ値の手が並ぶと、選ばれなかった手は 1 低く書かれる。
        let is_same = |(before, after): (&Row, &Row)| before.value.abs_diff(after.value) <= 1;
        if !before?.rows.iter().zip(&after?.rows).all(is_same) {
            return Ok(Some(false));
        }
    }
    Ok(Some(true))
}
