//! 足した手。

use std::collections::{BTreeMap, BTreeSet, HashSet, VecDeque};
use std::ops::ControlFlow;

use rshogi_book_file::book::{BookFile, Row};
use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::layer::{Layer, Overlay};
use rshogi_book_file::parents::parents_of_all;
use rshogi_book_file::source::ReadAt;

use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Code, Result};
use crate::reader::DB_HEADER;
use crate::wire::{
    AddedStep, board_of, legal_move, ply_of, recorded_ply, turned, unified, unified_move,
};

/// 1 度に返す列の長さの上限。
const MAX_STEPS: usize = 10_000;

/// 定跡に足した手の全部。
#[derive(Debug, Default)]
pub struct Added {
    pub layer: Layer,
    /// 値がまだ決まっていない手。
    pending: BTreeSet<(Key, BookMove)>,
    /// 足した順の、手を足した局面。
    order: Vec<Key>,
}

impl Added {
    pub fn new(steps: &[AddedStep]) -> Result<Self> {
        let mut added = Self::default();
        for step in steps {
            added.push(step)?;
        }
        Ok(added)
    }

    fn push(&mut self, step: &AddedStep) -> Result<()> {
        let (board, key) = board_of(&step.sfen)?;
        let mv = legal_move(&board, &step.usi)?.ok_or(BAD_REQUEST)?;
        let id = unified_move(&key, mv)?;
        self.order.push(id.0);
        let value = match step.value {
            Some(value) => {
                self.pending.remove(&id);
                i32::try_from(turned(value, board.turn)).map_err(|_| BAD_REQUEST)?
            }
            None if self.has(&key, mv)? => return Ok(()),
            None => {
                self.pending.insert(id);
                0
            }
        };
        let row = Row {
            mv,
            value,
            depth: step.depth,
            count: 1,
        };
        self.layer.add(&key, recorded_ply(step.ply), &[row])?;
        Ok(())
    }

    fn has(&self, key: &Key, mv: BookMove) -> Result<bool> {
        let found = self.layer.find_either(key)?;
        Ok(found.is_some_and(|found| found.entry.rows.iter().any(|row| row.mv == mv)))
    }

    pub fn is_pending(&self, key: &Key, mv: BookMove) -> Result<bool> {
        Ok(!self.pending.is_empty() && self.pending.contains(&unified_move(key, mv)?))
    }

    /// 値がどれも `.ybb` で表せるか。親の手は符号違いになるので、負の側も同じ幅まで。
    pub fn fits_ybb(&self) -> bool {
        let mut rows = self.layer.iter().flat_map(|(_, entry)| &entry.rows);
        rows.all(|row| row.value.unsigned_abs() <= i16::MAX as u32)
    }

    /// 値がまだ決まっていない手を、行き先の 1 位の値で埋めた層。
    pub fn filled<S: ReadAt>(&self, book: &BookFile<S>) -> Result<Layer> {
        let mut layer = self.layer.clone();
        let mut values = BTreeMap::new();
        // 行き先の手も決まっていないことがあるので、値が動かなくなるまで繰り返す。千日手の輪では動き続ける
        // ことがあるので、回数を限る。
        for _ in 0..self.pending.len() {
            let mut moved = false;
            for id @ (key, mv) in &self.pending {
                let Some(best) = self.best_after(book, &layer, &values, id)? else {
                    continue;
                };
                let value = best.saturating_neg();
                if values.insert(*id, value) == Some(value) {
                    continue;
                }
                moved = true;
                let rows = layer.find_either(key)?.map(|found| found.entry.rows);
                if let Some(row) = rows.iter().flatten().find(|row| row.mv == *mv) {
                    layer.add(key, 0, &[Row { value, ..*row }])?;
                }
            }
            if !moved {
                break;
            }
        }
        Ok(layer)
    }

    /// 手を指した局面の 1 位の値。`values` に無い、値の決まっていない手は除く。
    fn best_after<S: ReadAt>(
        &self,
        book: &BookFile<S>,
        layer: &Layer,
        values: &BTreeMap<(Key, BookMove), i32>,
        (key, mv): &(Key, BookMove),
    ) -> Result<Option<i32>> {
        let next = key.board()?.play(*mv).ok_or(BAD_REQUEST)?;
        let key = next.key()?;
        let Some(found) = Overlay::new(book, layer, DRAW).find_either(&key)? else {
            return Ok(None);
        };
        let position = next.position()?;
        let mut best = None;
        for row in &found.entry.rows {
            let id = unified_move(&key, row.mv)?;
            let is_settled = !self.pending.contains(&id) || values.contains_key(&id);
            if is_settled && row.mv.legal(&position).is_some() {
                best = best.max(Some(row.value));
            }
        }
        Ok(best)
    }

    /// 足した手ごとに、その局面が元の定跡からつながっているか。足した順。
    pub fn connected<S: ReadAt>(&self, book: &BookFile<S>) -> Result<Vec<bool>> {
        // 反転した局面とまとめた鍵ごとの、足した手の行き先。
        let mut children: BTreeMap<Key, Vec<Key>> = BTreeMap::new();
        for (key, entry) in self.layer.iter() {
            let board = key.board()?;
            let next = entry.rows.iter().filter_map(|row| board.play(row.mv));
            let next = next.map(|board| Ok(unified(&board.key()?)?.0));
            children.insert(unified(key)?.0, next.collect::<Result<_>>()?);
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
        Ok(self.order.iter().map(|key| reached.contains(key)).collect())
    }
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

/// 足した手だけの `.db`。
pub fn write_added(steps: &[AddedStep]) -> Result<Vec<u8>> {
    Ok(Added::new(steps)?.layer.write_db(Vec::new())?)
}

/// 足した手だけの `.db` を、手数の順の手にする。指せない手は除く。
pub fn read_added(bytes: &[u8]) -> Result<Vec<AddedStep>> {
    let layer = Layer::read_db(&bytes)?;
    if layer.is_empty() && !bytes.starts_with(DB_HEADER) {
        return Err(Code::NotBook.into());
    }
    let mut steps = Vec::new();
    for (key, entry) in layer.iter() {
        let board = key.board()?;
        let position = board.position()?;
        for row in entry
            .rows
            .iter()
            .filter(|row| row.mv.legal(&position).is_some())
        {
            if steps.len() == MAX_STEPS {
                return Err(Code::TooLarge.into());
            }
            steps.push(step(&board, entry.ply, row));
        }
    }
    steps.sort_by_key(|step| step.ply);
    Ok(steps)
}

fn step(board: &Board, ply: u16, row: &Row) -> AddedStep {
    let turn = board.turn;
    AddedStep {
        sfen: board.sfen(),
        ply: ply_of(ply, turn),
        usi: row.mv.usi(),
        value: Some(turned(row.value.into(), turn)),
        depth: row.depth,
    }
}
