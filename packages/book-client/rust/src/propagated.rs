//! 開いた定跡の評価値が、千日手まで含めて伝播済みかを、抜き取りで調べる。

use std::cmp::Reverse;
use std::collections::HashSet;
use std::ops::ControlFlow;

use rshogi_book_file::book::{Entry, Layout};
use rshogi_book_file::key::Key;
use rshogi_book_file::merge::{Sample, sample};
use rshogi_book_file::source::ReadAt;
use rshogi_core::types::Value;

use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;

/// 抜き取る局面の数。
const POSITIONS: usize = 64;
/// 並んだ局面は似ているので、離れた所から分けて抜き取る。
const BLOCKS: u64 = 4;
/// 1 位の手をたどって引く局面の数の上限。
const FOLLOWED: usize = 1024;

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

    /// 抜き取った範囲で、手の値がどれも行き先の値と合い、千日手の輪も解かれているか。
    pub fn propagated(&self) -> Result<bool> {
        if let Some(propagated) = self.propagated.get() {
            return Ok(propagated);
        }
        let Sample {
            inside, matched, ..
        } = self.sample()?;
        // 中へ進む手が抜き取りに無くても、全局面を見たのなら、伝える値が無いと分かる。
        let is_known = inside > 0 || self.file.entries().nth(POSITIONS).is_none();
        let propagated = is_known && matched == inside && !self.has_unsolved_ring()?;
        self.propagated.set(Some(propagated));
        Ok(propagated)
    }

    /// 抜き取った局面から 1 位の手をたどって、解かれていない輪に入るか。
    ///
    /// 輪の中では、どんな値でも手の値と行き先の値が合うので、比べるだけでは分からない。
    fn has_unsolved_ring(&self) -> Result<bool> {
        let span = match self.file.layout() {
            Layout::Db(_) => self.file.size(),
            Layout::Ybb(layout) => layout.positions,
        };
        let mut seen = HashSet::new();
        for block in 0..BLOCKS {
            let entries = self.file.entries_from(span / BLOCKS * block);
            for entry in entries.take(POSITIONS / BLOCKS as usize) {
                if self.leads_to_unsolved_ring(entry?, &mut seen)? {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }

    fn leads_to_unsolved_ring(&self, start: Entry, seen: &mut HashSet<Key>) -> Result<bool> {
        let mut path: Vec<Place> = Vec::new();
        let mut next = Some(start);
        while let Some(entry) = next {
            if let Some(at) = path.iter().position(|place| place.key == entry.key) {
                return Ok(!self.is_solved(&path[at..])?);
            }
            if seen.len() >= FOLLOWED || !seen.insert(entry.key) {
                break;
            }
            let place = Place::new(&entry)?;
            next = match place.moves.first() {
                Some((_, key)) => self.recorded(key)?,
                None => None,
            };
            path.push(place);
        }
        Ok(false)
    }

    /// 輪の値に出どころがあるか。千日手か連続王手の値か、プラスの側が同じ値の手で輪から出られるなら、ある。
    /// マイナスの側だけが出られる輪なら、出ずに千日手にするほうが良い。
    fn is_solved(&self, ring: &[Place]) -> Result<bool> {
        for Place { moves, .. } in ring {
            let Some(&(best, _)) = moves.first() else {
                continue;
            };
            if [DRAW, Value::MATE.raw()].contains(&best.abs()) {
                return Ok(true);
            }
            // 同じ値の手が並ぶと、選ばれなかった手は 1 低く書かれる。
            for (_, key) in moves
                .iter()
                .filter(|(value, _)| best > 0 && *value >= best - 1)
            {
                let next = self.recorded(key)?;
                if next.is_none_or(|next| ring.iter().all(|place| place.key != next.key)) {
                    return Ok(true);
                }
            }
        }
        Ok(false)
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

/// 元の定跡の局面。
struct Place {
    key: Key,
    /// 指せる手の値と行き先。1 位から順。
    moves: Vec<(i32, Key)>,
}

impl Place {
    fn new(entry: &Entry) -> Result<Self> {
        let board = entry.key.board()?;
        let position = board.position()?;
        let mut moves = Vec::with_capacity(entry.rows.len());
        for row in &entry.rows {
            if row.mv.legal(&position).is_some() {
                let next = board.play(row.mv).ok_or(BAD_REQUEST)?;
                moves.push((row.value, next.key()?));
            }
        }
        moves.sort_by_key(|(value, _)| Reverse(*value));
        Ok(Self {
            key: entry.key,
            moves,
        })
    }
}
