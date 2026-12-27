//! 開いた定跡の評価値が、千日手まで含めて伝播済みかを調べる。
//!
//! 千日手の輪の中では、どんな値でも手の値と行き先の値が合う。解き直しても値が変わらないことまで確かめる。

use std::collections::hash_map::{self, HashMap};
use std::collections::{HashSet, VecDeque};
use std::ops::ControlFlow;
use std::rc::Rc;

use rshogi_book_file::book::{BookFile, Entry, Layout, Row};
use rshogi_book_file::error::Error;
use rshogi_book_file::key::Key;
use rshogi_book_file::layer::Layer;
use rshogi_book_file::merge::{Method, Outcome, Sample, merge};
use rshogi_book_file::solve::{Graph, solve};
use rshogi_book_file::source::ReadAt;
use rshogi_core::types::Color;
use serde::{Deserialize, Serialize};

use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Result};
use crate::omitted::{best_legal, highest};
use crate::reader::{Reader, recorded};

/// 全体を解き直して確かめる定跡の、局面の数の上限。
const WHOLE: usize = 4_000;
/// 抜き取る局面の数。
const POSITIONS: usize = 64;
/// 並んだ局面は似ているので、離れた所から分けて抜き取る。
const BLOCKS: u64 = 4;
/// 離す間隔の下限。小さな定跡で、同じ局面を何度も抜き取らない。
const BLOCK_BYTES: u64 = 64 << 10;
/// 抜き取った 1 局面の先で引く局面の数の上限。大きな定跡では、1 つ引くのに 2 回ほど読む。
const AROUND: usize = 100;
/// 抜き取った局面の全部の先で引く局面の数の上限。
const FOLLOWED: usize = 500;

/// 調べた結果。同じ定跡を開いたほかの [`Reader`] に渡せる。
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Checked {
    /// 解き直しても値が変わらないか。大きな定跡では、抜き取った局面とその先だけで調べる。
    pub propagated: bool,
    /// 抜き取った手の数。
    pub rows: u64,
    /// `rows` のうち、定跡の中へ進む手の数。
    pub inside: u64,
    /// `rows` のうち、値が無いので 0 として計算する手の数。
    pub unscored: u64,
}

/// 調べている途中の状態。
#[derive(Debug)]
pub(crate) struct Checking {
    /// 全体を解き直して分かった結果。
    whole: Option<bool>,
    /// まだ先をたどっていない、抜き取った局面。
    starts: VecDeque<Rc<Found>>,
    /// 抜き取った手のうち、まだ引いていないもの。
    sampling: VecDeque<Edge>,
    sample: Sample,
    /// 指した後の局面ごとの、引いた結果。
    found: HashMap<Key, Option<Rc<Found>>>,
    /// 先をたどった局面。
    seen: HashSet<Key>,
    region: Region,
    followed: usize,
}

/// 定跡に書かれた向きの局面と、1 位の値。
#[derive(Debug)]
struct Found {
    entry: Entry,
    /// 書かれていない手があれば、その値も含める。
    value: i32,
    /// 書かれていない手の値。
    omitted: Option<i32>,
}

/// 局面から進む合法手。
#[derive(Debug)]
struct Edge {
    /// [`Region::places`] での、手を指す局面の番号。
    from: usize,
    /// 指した後の局面。
    next: Key,
    /// 書かれた値と、値があるか。
    value: i32,
    scored: bool,
    check: bool,
}

/// 抜き取った 1 局面から、1 位と同じ値の手をたどって着いた所。
#[derive(Debug, Default)]
struct Region {
    places: Vec<Place>,
    ids: HashMap<Key, u32>,
    /// まだ引いていない手。後ろから引く。
    rest: Vec<Edge>,
    looked: usize,
}

/// 解き直す局面。
#[derive(Debug)]
struct Place {
    turn: Color,
    /// 書かれた値。
    value: i32,
    /// 1 位と同じ値で定跡の中へ進む手の、行き先と、王手か。
    supports: Vec<(Key, bool)>,
    /// それ以外の手のうち、いちばん高い値。
    other: Option<i32>,
}

impl<S: ReadAt> Reader<S> {
    /// 解き直しても値が変わらないかを、1 局面を引くごとに区切って調べる。調べ終われば結果を返す。
    pub fn check_step(&self) -> Result<Option<Checked>> {
        if let Some(checked) = self.checked.get() {
            return Ok(Some(checked));
        }
        // 読み取りに失敗したら、途中の状態は戻さずに捨てる。
        let Some(mut checking) = self.checking.take() else {
            self.checking.replace(Some(self.start_checking()?));
            return Ok(None);
        };
        let Some(propagated) = self.advance_checking(&mut checking)? else {
            self.checking.replace(Some(checking));
            return Ok(None);
        };
        let Sample {
            rows,
            inside,
            unscored,
            ..
        } = checking.sample;
        self.checked.set(Some(Checked {
            propagated,
            rows,
            inside,
            unscored,
        }));
        Ok(self.checked.get())
    }

    /// 調べ終わるまで進めた結果。
    pub fn checked(&self) -> Result<Checked> {
        loop {
            if let Some(checked) = self.check_step()? {
                return Ok(checked);
            }
        }
    }

    /// 同じ定跡で調べた結果を使う。`None` なら、調べた結果も途中の状態も捨てる。
    pub fn set_checked(&self, checked: Option<Checked>) {
        self.checked.set(checked);
        self.checking.take();
    }

    fn start_checking(&self) -> Result<Checking> {
        let mut checking = Checking {
            whole: if self.has_at_most(WHOLE)? {
                match self.completed(&Layer::new())? {
                    Some(completed) => is_unchanged(&completed.book)?,
                    None => is_unchanged(&self.file)?,
                }
            } else {
                None
            },
            starts: VecDeque::new(),
            sampling: VecDeque::new(),
            sample: Sample::default(),
            found: HashMap::new(),
            seen: HashSet::new(),
            region: Region::default(),
            followed: 0,
        };
        let span = match self.file.layout() {
            Layout::Db(_) => self.file.size(),
            Layout::Ybb(layout) => layout.positions,
        };
        let blocks = BLOCKS.min(self.file.size().div_ceil(BLOCK_BYTES));
        for block in 0..blocks {
            let entries = self.file.entries_from(span / blocks * block);
            for entry in entries.take(POSITIONS.div_ceil(blocks as usize)) {
                let entry = entry?;
                checking.sample.rows += entry.rows.len() as u64;
                checking.sampling.extend(edges(&entry, 0)?);
                checking.starts.push_back(Rc::new(self.found(entry)?));
            }
        }
        Ok(checking)
    }

    /// 1 局面だけ引いて進める。伝播済みかが決まれば返す。
    fn advance_checking(&self, checking: &mut Checking) -> Result<Option<bool>> {
        if let Some(edge) = checking.sampling.pop_front() {
            let sample = &mut checking.sample;
            match self.look_up(&mut checking.found, edge.next)?.0 {
                Some(next) => {
                    sample.inside += 1;
                    sample.matched += u64::from(edge.value_after(&next).is_some());
                }
                None => sample.unscored += u64::from(!edge.scored),
            }
            return Ok(None);
        }
        if checking.whole.is_some() {
            return Ok(checking.whole);
        }
        let Sample {
            inside, matched, ..
        } = checking.sample;
        // 中へ進む手が抜き取りに無くても、全局面を見たのなら、伝える値が無いと分かる。
        if matched != inside || inside == 0 && !self.has_at_most(POSITIONS)? {
            return Ok(Some(false));
        }
        self.follow(checking)
    }

    /// 抜き取った局面から、1 位と同じ値の手をたどって着く局面を解き直して、値が変わらないかを調べる。
    ///
    /// 値が正しくなければ、それを支える輪は、同じ値の手だけでたどれる。たどらない手の先は、書かれた値のままにする。
    fn follow(&self, checking: &mut Checking) -> Result<Option<bool>> {
        let Checking {
            starts,
            found,
            seen,
            region,
            followed,
            ..
        } = checking;
        if *followed < FOLLOWED
            && region.looked < AROUND
            && let Some(edge) = region.rest.pop()
        {
            let (next, is_new) = self.look_up(found, edge.next)?;
            region.looked += usize::from(is_new);
            *followed += usize::from(is_new);
            let place = &mut region.places[edge.from];
            let Some(next) = next else {
                place.other = place.other.max(Some(edge.value));
                return Ok(None);
            };
            let Some(value) = edge.value_after(&next) else {
                return Ok(Some(false));
            };
            if value != place.value {
                place.other = place.other.max(Some(value));
                return Ok(None);
            }
            place.supports.push((next.entry.key, edge.check));
            if seen.insert(next.entry.key) {
                region.enter(&next)?;
            }
            return Ok(None);
        }
        if !std::mem::take(region).is_unchanged() {
            return Ok(Some(false));
        }
        let Some(start) = starts.pop_front() else {
            return Ok(Some(true));
        };
        if seen.insert(start.entry.key) {
            region.enter(&start)?;
        }
        Ok(None)
    }

    /// 指した後の局面 `next` を、元の定跡から引く。前に引いたものは使い回す。`bool` は、初めて引いたか。
    fn look_up(
        &self,
        found: &mut HashMap<Key, Option<Rc<Found>>>,
        next: Key,
    ) -> Result<(Option<Rc<Found>>, bool)> {
        let slot = match found.entry(next) {
            hash_map::Entry::Occupied(slot) => return Ok((slot.get().clone(), false)),
            hash_map::Entry::Vacant(slot) => slot,
        };
        let next = match self.file.find_either(&next)? {
            Some(found) => Some(Rc::new(self.found(recorded(found)?)?)),
            None => None,
        };
        Ok((slot.insert(next).clone(), true))
    }

    fn found(&self, entry: Entry) -> Result<Found> {
        let omitted = highest(self.omitted()?.get(&entry.key));
        let best = best_legal(&entry)?.unwrap_or(DRAW);
        Ok(Found {
            entry,
            value: omitted.map_or(best, |omitted| omitted.max(best)),
            omitted,
        })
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
}

impl Edge {
    /// 行き先の値から決まる、この手の値。書かれた値と合わなければ `None`。
    fn value_after(&self, next: &Found) -> Option<i32> {
        let value = next.value.saturating_neg();
        // 同じ値の手が並ぶと、選ばれなかった手は 1 低く書かれる。
        let lowered = i64::from(value) - i64::from(self.value);
        (0..=1).contains(&lowered).then_some(value)
    }
}

impl Region {
    /// 先をたどる局面を足す。
    fn enter(&mut self, found: &Found) -> Result<()> {
        let from = self.places.len();
        let mut edges = edges(&found.entry, from)?;
        edges.reverse();
        edges.sort_by_key(|edge| edge.value);
        let is_near = |edge: &Edge| edge.value >= found.value.saturating_sub(1);
        let near = edges.partition_point(|edge| !is_near(edge));
        self.ids.insert(found.entry.key, from as u32);
        self.places.push(Place {
            turn: found.entry.key.turn(),
            value: found.value,
            supports: Vec::new(),
            other: found
                .omitted
                .max(near.checked_sub(1).map(|last| edges[last].value)),
        });
        // 値の高い手から先に、行き止まりまで進む。
        self.rest.extend(edges.drain(near..));
        Ok(())
    }

    /// 解き直しても、どの局面の値も変わらないか。
    fn is_unchanged(&self) -> bool {
        let mut is_cut = vec![false; self.places.len()];
        for edge in &self.rest {
            is_cut[edge.from] = true;
        }
        let solved = || -> std::result::Result<Vec<i32>, Error> {
            let moves = self.places.iter().map(|place| place.supports.len()).sum();
            let mut graph = Graph::new(self.places.len(), moves, DRAW)?;
            for (place, is_cut) in self.places.iter().zip(&is_cut) {
                let supports = place.supports.iter();
                let inside: Vec<_> = supports
                    .filter_map(|(key, check)| Some((*self.ids.get(key)?, *check)))
                    .collect();
                let is_cut = *is_cut || inside.len() < place.supports.len();
                let leaf = place.other.max(is_cut.then_some(place.value));
                graph.push(place.turn == Color::Black, leaf, inside)?;
            }
            Ok(solve(&graph, &mut |_| ControlFlow::Continue(()))?.value)
        };
        match solved() {
            Ok(values) => values
                .iter()
                .eq(self.places.iter().map(|place| &place.value)),
            // 双方が王手を続ける輪などは解けないので、書かれた値を疑わない。
            Err(_) => true,
        }
    }
}

/// `entry` の合法手。ファイルの順。
fn edges(entry: &Entry, from: usize) -> Result<Vec<Edge>> {
    let board = entry.key.board()?;
    let position = board.position()?;
    let mut edges = Vec::with_capacity(entry.rows.len());
    for row in &entry.rows {
        let Some(mv) = row.mv.legal(&position) else {
            continue;
        };
        edges.push(Edge {
            from,
            next: board.play(row.mv).ok_or(BAD_REQUEST)?.key()?,
            value: row.value,
            scored: row.scored,
            check: position.gives_check(mv),
        });
    }
    Ok(edges)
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
