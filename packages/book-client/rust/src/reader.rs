//! 開いた定跡。足した手と、伝え直した値を重ねて引く。

use std::cell::{Cell, RefCell};
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashSet};
use std::ops::ControlFlow;
use std::rc::Rc;

use rshogi_book_file::book::{BookFile, Format, Layout, Options, Row};
use rshogi_book_file::error::Error;
use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::layer::{Layer, Overlay};
use rshogi_book_file::merge::{Outcome, preview};
use rshogi_book_file::parents::{Parent, parents};
use rshogi_book_file::similar::{Outline, find_board};
use rshogi_book_file::source::ReadAt;
use rshogi_core::position::SFEN_HIRATE;
use rshogi_core::types::Color;
use serde::Serialize;

use crate::added::{Added, OriginalMove, level_value};
use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Code, Result};
use crate::propagated::{Checked, Checking, best_value};
use crate::walk::Fan;
use crate::wire::{
    AddedStep, BookLine, Move, Origin, ParentPosition, Position, Progress, board_of, is_same,
    ply_of, turned, unified,
};

pub(crate) const DB_HEADER: &[u8] = b"#YANEURAOU-DB2016";
/// 塊の目次を作るときの、1 回の読み取りの大きさの見込み。
const OUTLINE_READ_BYTES: u64 = 64 << 10;

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Info {
    pub format: &'static str,
    pub bytes: u64,
    pub positions: Option<u64>,
    pub moves: Option<u64>,
    pub indexed: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PreviewStatus {
    Ready,
    Skipped,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewResult {
    pub status: PreviewStatus,
    pub changed_positions: Option<usize>,
    /// [`Reader::set_values`] にそのまま渡せる文字列。
    pub values: String,
    /// 足した順。
    pub steps: Vec<StepStatus>,
}

/// 足した手 1 つの様子。
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
pub struct StepStatus {
    /// 局面が元の定跡からつながっているか。
    pub connected: bool,
    /// 書き出したときに使われる評価値。
    pub value: Option<i64>,
    /// 手を足した局面が、元の定跡に載っているか。
    pub known: bool,
    /// 元の定跡にある同じ手。
    pub before: Option<OriginalMove>,
}

/// 1 局面の手。1 位から順で、値の無い手は最後。
pub(crate) struct Candidate {
    pub mv: BookMove,
    /// 手番側から見た値。
    pub value: Option<i32>,
    depth: i32,
    origin: Origin,
    /// 足した手で値が替わった、元の定跡の手の、元の値。
    before: Option<i32>,
}

/// 開いた定跡と、足した手。
#[derive(Debug)]
pub struct Reader<S> {
    pub(crate) file: BookFile<S>,
    pub(crate) added: Added,
    /// 伝え直した値。定跡に書かれた向きの局面ごとに、全部の行の値と、値があるか。
    pub(crate) values: BTreeMap<Key, Vec<(i32, bool)>>,
    pub(crate) cache_bytes: u32,
    outline: RefCell<Option<Rc<Outline>>>,
    pub(crate) checked: Cell<Option<Checked>>,
    pub(crate) checking: RefCell<Option<Checking>>,
    /// 最後に先をたどった局面。足した手か値が替わったら捨てる。
    pub(crate) fan: RefCell<Option<Fan>>,
}

impl<S: ReadAt> Reader<S> {
    pub fn open(source: S, cache_bytes: u32) -> Result<Self> {
        let options = Options {
            cache_bytes: cache_bytes as usize,
            ..Options::default()
        };
        let file = BookFile::open_with(source, options)?;
        if let Layout::Db(layout) = file.layout()
            && layout.entries_start == file.size()
        {
            // 局面が 1 つも無ければ、見出しだけの定跡か、別のファイル。
            let mut head = [0; DB_HEADER.len()];
            let len = head.len().min(file.size() as usize);
            file.source().read_at(0, &mut head[..len])?;
            if head != DB_HEADER {
                return Err(Code::NotBook.into());
            }
        }
        Ok(Self {
            file,
            added: Added::default(),
            values: BTreeMap::new(),
            cache_bytes,
            outline: RefCell::default(),
            checked: Cell::default(),
            checking: RefCell::default(),
            fan: RefCell::default(),
        })
    }

    pub fn info(&self) -> Info {
        Info {
            format: match self.file.format() {
                Format::Db(_) => "db",
                Format::Ybb { .. } => "ybb",
            },
            bytes: self.file.size(),
            positions: self.file.positions(),
            moves: self.file.rows(),
            indexed: self.file.is_indexed(),
        }
    }

    pub fn index_step(&mut self, max_bytes: u64) -> Result<Progress> {
        let progress = self.file.index_step(max_bytes)?;
        self.renew_outline();
        Ok(progress.into())
    }

    pub fn save_index(&self) -> Option<Vec<u8>> {
        self.file.save_index()
    }

    pub fn load_index(&mut self, bytes: &[u8]) -> Result<()> {
        self.file.load_index(bytes)?;
        self.renew_outline();
        Ok(())
    }

    /// 完成した索引からは、抜き取って作るより細かい目次がすぐに作れる。
    fn renew_outline(&mut self) {
        if self.file.is_indexed() {
            *self.outline.get_mut() = None;
        }
    }

    /// 似た局面を探すための塊の目次。作り終わるまでは、呼ぶたびに少し進めて `None` を返す。
    pub(crate) fn outline(&self, max_bytes: u64) -> Result<Option<Rc<Outline>>> {
        let mut slot = self.outline.borrow_mut();
        let outline = slot.get_or_insert_with(|| Rc::new(Outline::new(&self.file)));
        if !outline.is_ready() {
            let reads = (max_bytes / OUTLINE_READ_BYTES).clamp(1, 256) as u32;
            Rc::make_mut(outline).step(&self.file, reads)?;
        }
        Ok(outline.is_ready().then(|| Rc::clone(outline)))
    }

    /// 足した手の全部を置き換える。手ごとに、後の同じ手に替えられず使われるかを返す。
    ///
    /// 伝え直した値は、[`Reader::set_values`] で替えるまで、替わった手のほかは前のものを残す。
    pub fn set_added(&mut self, steps: &[AddedStep]) -> Result<Vec<bool>> {
        let added = Added::new(&self.file, steps)?;
        // `.ybb` に入らない値は書き出すときに丸められ、順位が替わる。
        let is_ybb = matches!(self.file.format(), Format::Ybb { .. });
        if is_ybb && !added.fits_ybb() {
            return Err(Code::OutOfRange.into());
        }
        let used = added.used(steps);
        self.values = self.kept_values(&added)?;
        self.added = added;
        *self.fan.get_mut() = None;
        Ok(used)
    }

    /// 足した手を `added` に替えても使える、前に伝え直した値。
    fn kept_values(&self, added: &Added) -> Result<BTreeMap<Key, Vec<(i32, bool)>>> {
        let mut kept = BTreeMap::new();
        if added.layer.is_empty() {
            return Ok(kept);
        }
        for (key, values) in &self.values {
            let rows_in = |layer: &Layer| -> Result<Vec<Row>> {
                let found = layer.find_either(&self.file, key)?;
                Ok(found.map_or(Vec::new(), |found| found.entry.rows))
            };
            let (before, after) = (rows_in(&self.added.layer)?, rows_in(&added.layer)?);
            if before == after {
                kept.insert(*key, values.clone());
                continue;
            }
            // 値は行の順に並ぶので、手が増えたり減ったりした局面では、手ごとに移す。
            let overlay = Overlay::new(&self.file, &added.layer, DRAW);
            let (Some(old), Some(new)) =
                (self.overlay().find_either(key)?, overlay.find_either(key)?)
            else {
                continue;
            };
            let board = key.board()?;
            let row_of = |rows: &[Row], mv| rows.iter().find(|row| is_same(row.mv, mv)).copied();
            let mut values = Vec::with_capacity(new.entry.rows.len());
            for row in &new.entry.rows {
                let is_kept = row_of(&before, row.mv) == row_of(&after, row.mv)
                    || overlay.is_inside(&board, row.mv)?;
                let old = row_of(&old.entry.rows, row.mv).filter(|_| is_kept);
                let row = old.as_ref().unwrap_or(row);
                values.push((row.value, row.scored));
            }
            kept.insert(*key, values);
        }
        Ok(kept)
    }

    /// 足した手を伝え直した値を重ねる。空なら外す。
    pub fn set_values(&mut self, values: &str) -> Result<()> {
        let mut read = BTreeMap::new();
        if !values.is_empty() {
            let list: Vec<(String, Vec<(i32, bool)>)> =
                serde_json::from_str(values).map_err(|_| BAD_REQUEST)?;
            for (sfen, values) in list {
                read.insert(board_of(&sfen)?.1, values);
            }
        }
        self.values = read;
        *self.fan.get_mut() = None;
        Ok(())
    }

    pub(crate) fn overlay(&self) -> Overlay<'_, S> {
        Overlay::new(&self.file, &self.added.layer, DRAW).with_values(&self.values)
    }

    /// 局面で使える手。定跡に載っていなければ `None`。
    pub(crate) fn candidates(&self, board: &Board, key: &Key) -> Result<Option<Vec<Candidate>>> {
        let Some(found) = self.overlay().find_either(key)? else {
            return Ok(None);
        };
        let rows = found.entry.rows;
        // 足した手も伝え直した値も無い局面では、元の行を引き直さない。
        let has_added = self.added.layer.find_either(&self.file, key)?.is_some();
        let original = if has_added || self.has_values(key)? {
            let original = self.file.find_either(key)?.map(|found| found.entry.rows);
            Some(original.unwrap_or_default())
        } else {
            None
        };
        // 足した手がある局面だけ、元の行と、値を伝え直す前の行を並べて比べる。
        let merged = if has_added {
            let merged = Overlay::new(&self.file, &self.added.layer, DRAW).find_either(key)?;
            Some(merged.map_or(Vec::new(), |found| found.entry.rows))
        } else {
            None
        };
        let position = board.position()?;
        let mut candidates = Vec::with_capacity(rows.len());
        for (i, row) in rows.iter().enumerate() {
            if row.mv.legal(&position).is_none() {
                continue;
            }
            // 足した手は、元の行の後ろに並ぶ。
            let old = original.as_ref().map(|rows| rows.get(i));
            let origin = match (old, &merged) {
                (Some(None), _) => Origin::Added,
                (Some(Some(old)), Some(merged)) if *old != merged[i] => Origin::Revised,
                _ => Origin::Book,
            };
            let before = old.flatten().filter(|old| old.scored).map(|old| old.value);
            candidates.push(Candidate {
                mv: row.mv,
                value: row.scored.then_some(row.value),
                depth: row.depth,
                origin,
                before: before.filter(|before| *before != row.value),
            });
        }
        // `None` は `Some` より小さいので、値の無い手が最後になる。
        candidates.sort_by_key(|candidate| Reverse(candidate.value));
        let mut seen = Vec::with_capacity(candidates.len());
        candidates.retain(|candidate| {
            let new = !seen.contains(&candidate.mv);
            seen.push(candidate.mv);
            new
        });
        Ok(Some(candidates))
    }

    fn has_values(&self, key: &Key) -> Result<bool> {
        Ok(self.values.contains_key(key) || self.values.contains_key(&key.flipped()?))
    }

    /// 並んだ値のために下げて書かれた手を、下げる前の値に直す。並びの順は変えない。
    fn level(&self, board: &Board, key: &Key, candidates: &mut [Candidate]) -> Result<()> {
        let Some(best) = candidates.first().and_then(|candidate| candidate.value) else {
            return Ok(());
        };
        let overlay = self.overlay();
        let nothing = Layer::new();
        let original = Overlay::new(&self.file, &nothing, DRAW);
        for Candidate {
            mv, value, before, ..
        } in candidates
        {
            if let Some(value) = value {
                let layer = &self.added.layer;
                *value = level_value(&overlay, layer, &self.file, board, (*mv, *value), best)?;
            }
            if let Some(from) = *before {
                let entry = self.file.find_either(key)?.map(|found| found.entry);
                let best = entry.as_ref().map_or(Ok(DRAW), best_value)?;
                let from = level_value(&original, &nothing, &self.file, board, (*mv, from), best)?;
                *before = (*value != Some(from)).then_some(from);
            }
        }
        Ok(())
    }

    pub(crate) fn position_at(&self, board: &Board) -> Result<Position> {
        let key = board.key()?;
        let candidates = self.candidates(board, &key)?;
        let known = candidates.is_some();
        let mut candidates = candidates.unwrap_or_default();
        self.level(board, &key, &mut candidates)?;
        let best = candidates.first().and_then(|candidate| candidate.value);
        let moves = candidates.into_iter().map(|candidate| {
            let value = candidate.value.map(i64::from);
            Move {
                usi: candidate.mv.usi(),
                value: value.map(|value| turned(value, board.turn)),
                loss: best.zip(value).map(|(best, value)| i64::from(best) - value),
                depth: candidate.depth,
                origin: candidate.origin,
                before: candidate
                    .before
                    .map(|value| turned(value.into(), board.turn)),
            }
        });
        Ok(Position {
            sfen: board.sfen(),
            turn: board.turn.into(),
            known,
            moves: moves.collect(),
        })
    }

    pub fn position(&self, sfen: &str) -> Result<Position> {
        self.position_at(&board_of(sfen)?.0)
    }

    /// 平手の初期局面か、無ければ最初の局面から親をさかのぼった局面。
    pub fn opening(&self) -> Result<BookLine> {
        let line = |board: &Board, start_ply| BookLine {
            start: board.sfen(),
            start_ply,
            moves: Vec::new(),
        };
        let lead = |board: &Board, start_ply| -> Result<BookLine> {
            let moves = self.trunk(*board)?;
            Ok(BookLine {
                moves: moves.into_iter().map(BookMove::usi).collect(),
                ..line(board, start_ply)
            })
        };
        let (hirate, key) = board_of(SFEN_HIRATE)?;
        let overlay = self.overlay();
        if overlay.contains_either(&key)? {
            return lead(&hirate, 0);
        }
        let mut entries = self.file.entries();
        let (mut key, mut ply) = match (entries.next().transpose()?, self.added.layer.iter().next())
        {
            (Some(entry), _) => (entry.key, entry.ply),
            (None, Some((key, entry))) => (*key, entry.ply),
            (None, None) => return Ok(line(&hirate, 0)),
        };
        // 千日手の輪からは、手数の小さい親を選ぶと外へ出られる。
        let mut seen = HashSet::from([unified(&key)?.0]);
        'climb: loop {
            let mut parents = parents(&overlay, &key)?;
            parents.sort_by_key(|parent| parent.entry.ply);
            for Parent { entry, .. } in parents {
                if seen.insert(unified(&entry.key)?.0) {
                    (key, ply) = (entry.key, entry.ply);
                    continue 'climb;
                }
            }
            break;
        }
        let board = key.board()?;
        lead(&board, ply_of(ply, board.turn))
    }

    /// 1 手でその局面になる局面。
    pub fn parents(&self, sfen: &str) -> Result<Vec<ParentPosition>> {
        let (_, key) = board_of(sfen)?;
        let mut parents = parents(&self.overlay(), &key)?;
        // 両方の向きがある局面の両方に同じ手があると、同じ親が 2 つ並ぶ。
        parents.dedup_by_key(|parent| (parent.entry.key, parent.mv));
        parents
            .into_iter()
            .map(|parent| {
                Ok(ParentPosition {
                    position: self.position_at(&parent.entry.key.board()?)?,
                    mv: parent.mv.usi(),
                })
            })
            .collect()
    }

    /// 盤の駒がそのまま同じ局面。手番と持ち駒は問わない。
    pub fn with_board(&self, placement: &str) -> Result<Vec<String>> {
        let wanted = Board::from_placement(placement, Color::Black).map_err(|_| BAD_REQUEST)?;
        let hits = find_board(&self.file, &wanted)?;
        let mut found: Vec<Key> = hits.iter().map(|hit| hit.key).collect();
        for (key, _) in self.added.layer.iter() {
            let either = [*key, key.flipped()?];
            // 反転しても同じ形の盤では、1 つの局面が両方の向きで当てはまる。
            if either.iter().any(|key| found.contains(key)) {
                continue;
            }
            for key in either {
                if key.board()?.squares == wanted.squares {
                    found.push(key);
                    break;
                }
            }
        }
        found.iter().map(|key| Ok(key.sfen()?)).collect()
    }

    /// 足した手の値を伝え直す。解き直す局面が `limit` を超えるか、伝え直せない定跡なら省く。
    pub fn preview(&self, limit: u32) -> Result<PreviewResult> {
        let connected = self.added.connected(&self.file)?;
        let originals = self.added.originals(&self.file)?;
        let steps = |solved| -> Result<Vec<StepStatus>> {
            let values = self.added.values(&self.file, solved)?;
            let steps = connected.iter().zip(&originals).zip(values);
            Ok(steps
                .map(|((&connected, original), value)| StepStatus {
                    connected,
                    value,
                    known: original.known,
                    before: original.before,
                })
                .collect())
        };
        let skipped = || {
            Ok(PreviewResult {
                status: PreviewStatus::Skipped,
                changed_positions: None,
                values: String::new(),
                steps: steps(None)?,
            })
        };
        if !self.added.layer.is_empty() && !self.checked()?.propagated {
            return skipped();
        }
        let go_on = &mut |_| ControlFlow::Continue(());
        let solved = match preview(&self.file, &self.added.layer, DRAW, limit as usize, go_on) {
            Ok(Outcome::Done(solved)) => solved,
            // 書き出すときに分かる失敗でも、足した手を見るだけなら困らない。
            Ok(Outcome::TooWide) | Err(Error::NotPropagated(_) | Error::MutualCheck { .. }) => {
                return skipped();
            }
            Err(error) => return Err(error.into()),
        };
        let changed = solved
            .changes
            .iter()
            .filter(|change| change.before.is_some())
            .count();
        let values = solved
            .values
            .iter()
            .map(|(key, values)| Ok((key.sfen()?, values)));
        let values: Vec<_> = values.collect::<Result<_>>()?;
        Ok(PreviewResult {
            status: PreviewStatus::Ready,
            changed_positions: Some(changed),
            values: serde_json::to_string(&values).map_err(|_| BAD_REQUEST)?,
            steps: steps(Some(&solved.values))?,
        })
    }
}
