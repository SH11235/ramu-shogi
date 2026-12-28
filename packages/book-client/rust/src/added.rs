//! 足した手。

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::ops::ControlFlow;

use rshogi_book_file::book::{BookFile, DbStyle, Entry, Format, Found, Row};
use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::layer::{Layer, Overlay, read_db};
use rshogi_book_file::parents::parents_of_all;
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::{DbWriter, sort_entries};
use rshogi_core::types::Color;
use serde::Serialize;

use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Code, Result};
use crate::propagated::best_value;
use crate::reader::DB_HEADER;
use crate::wire::{
    AddedStep, board_of, is_same, legal_move, ply_of, recorded_ply, turned, unified,
};

/// 1 度に返す列の長さの上限。
const MAX_STEPS: usize = 10_000;
const DB: DbStyle = DbStyle {
    crlf: false,
    count: true,
};

/// 定跡に足した手の全部。
#[derive(Debug, Default)]
pub struct Added {
    pub layer: Layer,
    /// 足した順。
    places: Vec<Place>,
}

/// 足した手の居場所。
#[derive(Debug)]
struct Place {
    /// 局面と手。向きは `layer` と同じ。
    at: (Key, BookMove),
    /// 足したときの向きでの手番。
    turn: Color,
}

/// 足した手について、元の定跡にあったもの。
#[derive(Default, Debug)]
pub struct Original {
    /// 手を足した局面が載っているか。
    pub known: bool,
    /// 同じ手があれば、その手。
    pub before: Option<OriginalMove>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
pub struct OriginalMove {
    /// 評価値。値の無い手は `None`。
    pub value: Option<i64>,
}

impl Added {
    /// 元の定跡 `book` に足す。ほかの関数にも同じ `book` を渡す。
    pub fn new<S: ReadAt>(book: &BookFile<S>, steps: &[AddedStep]) -> Result<Self> {
        let mut added = Self::stacked(book, steps)?;
        added.drop_idle(book)?;
        Ok(added)
    }

    fn stacked<S: ReadAt>(book: &BookFile<S>, steps: &[AddedStep]) -> Result<Self> {
        let mut added = Self::default();
        for step in steps {
            added.push(book, step)?;
        }
        Ok(added)
    }

    fn push<S: ReadAt>(&mut self, book: &BookFile<S>, step: &AddedStep) -> Result<()> {
        let (board, key) = board_of(&step.sfen)?;
        let mv = legal_move(&board, &step.usi)?.ok_or(BAD_REQUEST)?;
        let value = turned(step.value.unwrap_or(0), board.turn);
        let row = Row {
            mv,
            value: i32::try_from(value).map_err(|_| BAD_REQUEST)?,
            scored: step.value.is_some(),
            depth: step.depth,
            count: step.count.into(),
        };
        let at = self.put(book, &key, recorded_ply(step.ply), row)?;
        self.places.push(Place {
            at,
            turn: board.turn,
        });
        Ok(())
    }

    /// `layer` に手を足し、足した向きの局面と手を返す。値の無い手は、もうある同じ手を替えない。
    fn put<S: ReadAt>(
        &mut self,
        book: &BookFile<S>,
        key: &Key,
        ply: u16,
        row: Row,
    ) -> Result<(Key, BookMove)> {
        let at = self.recorded(book, key, row.mv)?;
        if row.scored || self.row(&at).is_none() {
            self.layer.add(book, key, ply, &[row])?;
        }
        Ok(at)
    }

    /// `layer` から、元の定跡にもある値の無い手のうち、先に足す手が続かないものを外す。
    ///
    /// 重ねても足すものは無く、元の値を消すだけになる。
    fn drop_idle<S: ReadAt>(&mut self, book: &BookFile<S>) -> Result<()> {
        let mut unscored = Vec::new();
        // 足した手のある局面ごとの、そこへ進む値の無い手。
        let mut before: HashMap<Key, Vec<(Key, BookMove)>> = HashMap::new();
        // 残す手のある局面。
        let mut kept = Vec::new();
        for (key, entry) in self.layer.iter() {
            if entry.rows.iter().any(|row| row.scored) {
                kept.push(*key);
            }
            let board = key.board()?;
            for row in entry.rows.iter().filter(|row| !row.scored) {
                let at = (*key, row.mv);
                unscored.push((entry.ply, at));
                let next = board.play(row.mv).ok_or(BAD_REQUEST)?.key()?;
                if let Some((next, _)) = self.located(book, &next)? {
                    before.entry(next).or_default().push(at);
                }
            }
        }
        // 元の定跡を引くのは遅い。末端から調べると、残る線の手前の手は引かずに済む。
        unscored.sort_by_key(|&(ply, _)| ply);
        let mut idle: HashSet<_> = unscored.iter().map(|&(_, at)| at).collect();
        loop {
            while let Some(key) = kept.pop() {
                for at in before.remove(&key).unwrap_or_default() {
                    idle.remove(&at);
                    kept.push(at.0);
                }
            }
            let Some((_, at)) = unscored.pop() else {
                break;
            };
            if idle.contains(&at) && !has_move(book, &at)? {
                idle.remove(&at);
                kept.push(at.0);
            }
        }
        if idle.is_empty() {
            return Ok(());
        }
        let mut layer = Layer::new();
        for (key, entry) in self.layer.iter() {
            let rows = entry.rows.iter();
            let rows: Vec<Row> = rows
                .filter(|row| !idle.contains(&(*key, row.mv)))
                .copied()
                .collect();
            if !rows.is_empty() {
                layer.add(book, key, entry.ply, &rows)?;
            }
        }
        self.layer = layer;
        Ok(())
    }

    /// `layer` にある向きの局面と、それが反転した向きか。
    fn located<S: ReadAt>(&self, book: &BookFile<S>, key: &Key) -> Result<Option<(Key, bool)>> {
        Ok(match self.layer.find_either(book, key)? {
            Some(found) if found.flipped => Some((key.flipped()?, true)),
            Some(_) => Some((*key, false)),
            None => None,
        })
    }

    /// `layer` にあるか、これから足す向きの、局面と手。
    fn recorded<S: ReadAt>(
        &self,
        book: &BookFile<S>,
        key: &Key,
        mv: BookMove,
    ) -> Result<(Key, BookMove)> {
        Ok(match self.located(book, key)? {
            Some((key, true)) => (key, mv.flipped()),
            _ => (*key, mv),
        })
    }

    fn row(&self, (key, mv): &(Key, BookMove)) -> Option<&Row> {
        let entry = self.layer.get(key)?;
        entry.rows.iter().find(|row| is_same(row.mv, *mv))
    }

    /// 足した手ごとに、後から足した同じ手に替えられず、`layer` にもあって、今も使われているか。足した順。
    ///
    /// `steps` は、[`Added::new`] に渡したもの。
    pub fn used(&self, steps: &[AddedStep]) -> Vec<bool> {
        let mut last: HashMap<_, usize> = HashMap::new();
        for (i, (place, step)) in self.places.iter().zip(steps).enumerate() {
            let used = last.entry(place.at).or_insert(i);
            if step.value.is_some() {
                *used = i;
            }
        }
        let places = self.places.iter().enumerate();
        places
            .map(|(i, place)| last[&place.at] == i && self.row(&place.at).is_some())
            .collect()
    }

    /// 値がどれも `.ybb` で表せるか。親の手は符号違いになるので、負の側も同じ幅まで。
    pub fn fits_ybb(&self) -> bool {
        let mut rows = self.layer.iter().flat_map(|(_, entry)| &entry.rows);
        rows.all(|row| row.value.unsigned_abs() <= i16::MAX as u32)
    }

    /// 値の無い手を、行き先の 1 位の値で埋めた層。
    pub fn filled<S: ReadAt>(&self, book: &BookFile<S>) -> Result<Layer> {
        let mut layer = self.layer.clone();
        let mut unscored: Vec<(Key, Row)> = Vec::new();
        for (key, entry) in self.layer.iter() {
            let rows = entry.rows.iter().filter(|row| !row.scored);
            unscored.extend(rows.map(|row| (*key, *row)));
        }
        // 行き先の手にも値が無いことがあるので、値が動かなくなるまで繰り返す。千日手の輪では動き続ける
        // ことがあるので、回数を限る。
        for _ in 0..unscored.len() {
            let mut moved = false;
            for (key, row) in &mut unscored {
                let Some(best) = best_after(book, &layer, key, row.mv)? else {
                    continue;
                };
                let value = best.saturating_neg();
                if row.scored && row.value == value {
                    continue;
                }
                moved = true;
                (row.value, row.scored) = (value, true);
                layer.add(book, key, 0, &[*row])?;
            }
            if !moved {
                break;
            }
        }
        Ok(layer)
    }

    /// 足した手ごとに、その局面が元の定跡からつながっているか。足した順。
    pub fn connected<S: ReadAt>(&self, book: &BookFile<S>) -> Result<Vec<bool>> {
        // 反転した局面とまとめた鍵ごとの、足した手の行き先。
        let mut children: BTreeMap<Key, Vec<Key>> = BTreeMap::new();
        for (key, entry) in self.layer.iter() {
            let board = key.board()?;
            let next = entry.rows.iter().filter_map(|row| board.play(row.mv));
            let next = next.map(|board| Ok(unified(&board.key()?)?.0));
            let next = next.collect::<Result<Vec<_>>>()?;
            children.entry(unified(key)?.0).or_default().extend(next);
        }
        let mut reached = HashSet::new();
        for key in children.keys() {
            if book.contains(key)? || book.contains(&key.flipped()?)? {
                follow(&children, *key, &mut reached);
            }
        }
        let rest: Vec<Key> = children
            .keys()
            .filter(|key| !reached.contains(*key))
            .copied()
            .collect();
        let nothing = Layer::new();
        let original = Overlay::new(book, &nothing, DRAW);
        let parents = parents_of_all(&original, &rest, &mut |_| ControlFlow::Continue(()))?;
        for (key, _) in rest
            .iter()
            .zip(parents)
            .filter(|(_, parents)| !parents.is_empty())
        {
            follow(&children, *key, &mut reached);
        }
        // `layer` から外した手の局面は、元の定跡にある。
        let is_connected = |Place { at, .. }: &Place| {
            Ok(self.row(at).is_none() || reached.contains(&unified(&at.0)?.0))
        };
        self.places.iter().map(is_connected).collect()
    }

    /// 足した手ごとの、元の定跡にあったもの。足した順。
    pub fn originals<S: ReadAt>(&self, book: &BookFile<S>) -> Result<Vec<Original>> {
        let original = |Place {
                            at: (key, mv),
                            turn,
                        }: &Place| {
            let Some(found) = book.find_either(key)? else {
                return Ok(Original::default());
            };
            let same = found.entry.rows.iter();
            let same = same.filter(|row| is_same(row.mv, *mv));
            // 同じ手が 2 行あれば、候補手の並びと同じく値の大きい方を見せる。
            let before = same.map(|row| row.scored.then_some(row.value)).max();
            Ok(Original {
                known: true,
                before: before.map(|value| OriginalMove {
                    value: value.map(|value| turned(value.into(), *turn)),
                }),
            })
        };
        self.places.iter().map(original).collect()
    }

    /// 足した手ごとの、書き出したときに使われる評価値。並んだ値は、下げずに返す。足した順。`solved` は
    /// 伝え直した値。
    ///
    /// 伝え直していなければ、行き先が定跡にある手の値は分からない。
    pub fn values<S: ReadAt>(
        &self,
        book: &BookFile<S>,
        solved: Option<&BTreeMap<Key, Vec<(i32, bool)>>>,
    ) -> Result<Vec<Option<i64>>> {
        let nothing = BTreeMap::new();
        let overlay = Overlay::new(book, &self.layer, DRAW).with_values(solved.unwrap_or(&nothing));
        let value = |Place {
                         at: (key, mv),
                         turn,
                     }: &Place| {
            let board = key.board()?;
            if solved.is_none() && overlay.is_inside(&board, *mv)? {
                return Ok(None);
            }
            let Some(Found { entry, .. }) = overlay.find_either(key)? else {
                return Ok(None);
            };
            let mut rows = entry.rows.iter();
            let Some(row) = rows.find(|row| is_same(row.mv, *mv) && row.scored) else {
                return Ok(None);
            };
            let best = best_value(&entry)?;
            let value = level_value(&overlay, &self.layer, book, &board, (*mv, row.value), best)?;
            Ok(Some(turned(value.into(), *turn)))
        };
        self.places.iter().map(value).collect()
    }
}

/// 局面 `board` の手の、下げる前の値。`best` は、その局面のいちばん高い値。
///
/// 値の並んだ手は、選ばれた 1 つのほかを 1 低く書く決まりになっている。書かれた値のまま見せると、行き先の値と
/// 1 だけ合わない。
pub(crate) fn level_value<S: ReadAt>(
    overlay: &Overlay<'_, S>,
    layer: &Layer,
    book: &BookFile<S>,
    board: &Board,
    (mv, value): (BookMove, i32),
    best: i32,
) -> Result<i32> {
    if value.checked_add(1) != Some(best) {
        return Ok(value);
    }
    let next = board.play(mv).ok_or(BAD_REQUEST)?.key()?;
    let own = if let Some(next) = overlay.find_either(&next)? {
        Some(best_value(&next.entry)?.saturating_neg())
    } else {
        // 行き先が定跡の外なら、足したときの値がその手の値になる。
        let added = layer.find_either(book, &board.key()?)?;
        let rows = added.into_iter().flat_map(|found| found.entry.rows);
        rows.filter(|row| row.scored && is_same(row.mv, mv))
            .map(|row| row.value)
            .next()
    };
    Ok(if own == Some(best) { best } else { value })
}

/// 手を指した局面の 1 位の値。値の無い手は除く。
fn best_after<S: ReadAt>(
    book: &BookFile<S>,
    layer: &Layer,
    key: &Key,
    mv: BookMove,
) -> Result<Option<i32>> {
    let next = key.board()?.play(mv).ok_or(BAD_REQUEST)?;
    let Some(found) = Overlay::new(book, layer, DRAW).find_either(&next.key()?)? else {
        return Ok(None);
    };
    let position = next.position()?;
    let rows = found.entry.rows.iter().filter(|row| row.scored);
    let rows = rows.filter(|row| row.mv.legal(&position).is_some());
    Ok(rows.map(|row| row.value).max())
}

/// `start` から足した手をたどって着く局面を `reached` に加える。
fn follow(children: &BTreeMap<Key, Vec<Key>>, start: Key, reached: &mut HashSet<Key>) {
    let mut queue = VecDeque::from([start]);
    while let Some(key) = queue.pop_front() {
        if let Some(next) = children.get(&key)
            && reached.insert(key)
        {
            queue.extend(next);
        }
    }
}

/// 元の定跡 `book` に足した手だけの `.db`。値の無い手の値は `none` と書く。
///
/// `steps` は使われている手だけ。定跡のファイルが読めなくなっても保存できるよう、使われるかを `book` で調べない。
pub fn write_added<S: ReadAt>(book: &BookFile<S>, steps: &[AddedStep]) -> Result<Vec<u8>> {
    let added = Added::stacked(book, steps)?;
    let entries = added.layer.iter().map(|(key, entry)| Entry {
        key: *key,
        ply: entry.ply,
        rows: entry.rows.clone(),
    });
    let mut entries: Vec<Entry> = entries.collect();
    sort_entries(&mut entries, Format::Db(DB))?;
    // `DbWriter` は値の無い手を 0 と書くので、先頭の行だけを任せる。
    let mut out = DbWriter::new(Vec::new(), DB, Some(entries.len() as u64))?.finish();
    for entry in &entries {
        out.extend(format!("sfen {} {}\n", entry.key.sfen()?, entry.ply).into_bytes());
        for row in &entry.rows {
            let value = row.scored.then(|| row.value.to_string());
            let value = value.as_deref().unwrap_or("none");
            let (usi, depth, count) = (row.mv.usi(), row.depth, row.count);
            out.extend(format!("{usi} none {value} {depth} {count}\n").into_bytes());
        }
    }
    Ok(out)
}

/// 足した手だけの `.db` を、手数の順の手にする。指せない手と、元の定跡 `book` に重ねても使われない手は除く。
///
/// 同じ手が何度も出れば、重ねたときと同じく、値のある手のうちファイルで後のものを採る。
pub fn read_added<S: ReadAt>(book: &BookFile<S>, bytes: &[u8]) -> Result<Vec<AddedStep>> {
    let entries = read_db(&bytes)?;
    if entries.is_empty() && !bytes.starts_with(DB_HEADER) {
        return Err(Code::NotBook.into());
    }
    let mut added = Added::default();
    for entry in &entries {
        let position = entry.key.board()?.position()?;
        for row in &entry.rows {
            if row.mv.legal(&position).is_some() {
                added.put(book, &entry.key, entry.ply, *row)?;
            }
        }
    }
    if added
        .layer
        .iter()
        .map(|(_, entry)| entry.rows.len())
        .sum::<usize>()
        > MAX_STEPS
    {
        return Err(Code::TooLarge.into());
    }
    added.drop_idle(book)?;
    let mut steps = Vec::new();
    for (key, entry) in added.layer.iter() {
        let board = key.board()?;
        steps.extend(entry.rows.iter().map(|row| step(&board, entry.ply, row)));
    }
    steps.sort_by_key(|step| step.ply);
    Ok(steps)
}

fn has_move<S: ReadAt>(book: &BookFile<S>, (key, mv): &(Key, BookMove)) -> Result<bool> {
    let found = book.find_either(key)?;
    Ok(found.is_some_and(|found| found.entry.rows.iter().any(|row| is_same(row.mv, *mv))))
}

fn step(board: &Board, ply: u16, row: &Row) -> AddedStep {
    let turn = board.turn;
    AddedStep {
        sfen: board.sfen(),
        ply: ply_of(ply, turn),
        usi: row.mv.usi(),
        value: row.scored.then(|| turned(row.value.into(), turn)),
        depth: row.depth,
        count: u32::try_from(row.count).unwrap_or(u32::MAX),
    }
}
