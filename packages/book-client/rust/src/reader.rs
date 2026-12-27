//! 開いた定跡。足した手と、伝え直した値を重ねて引く。

use std::cell::{Cell, OnceCell, RefCell};
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashSet};
use std::rc::Rc;

use rshogi_book_file::book::{BookFile, Entry, Format, Found, Layout, Options};
use rshogi_book_file::error::Error;
use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::layer::{Layer, Overlay};
use rshogi_book_file::merge::Outcome;
use rshogi_book_file::parents::{Parent, parents};
use rshogi_book_file::similar::{Outline, find_board};
use rshogi_book_file::source::ReadAt;
use rshogi_core::position::SFEN_HIRATE;
use rshogi_core::types::Color;
use serde::Serialize;

use crate::added::{Added, OriginalMove};
use crate::export::DRAW;
use crate::failure::{BAD_REQUEST, Code, Result};
use crate::omitted::{Omitted, Spliced};
use crate::propagated::{Checked, Checking};
use crate::wire::{
    AddedStep, BookLine, Move, Origin, ParentPosition, Position, Progress, board_of, ply_of,
    turned, unified,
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
}

/// 開いた定跡と、足した手。
#[derive(Debug)]
pub struct Reader<S> {
    pub(crate) file: BookFile<Spliced<S>>,
    pub(crate) added: Added,
    /// 伝え直した値。定跡に書かれた向きの局面ごとに、全部の行の値と、値があるか。
    pub(crate) values: BTreeMap<Key, Vec<(i32, bool)>>,
    pub(crate) cache_bytes: u32,
    outline: RefCell<Option<Rc<Outline>>>,
    pub(crate) checked: Cell<Option<Checked>>,
    pub(crate) checking: RefCell<Option<Checking>>,
    pub(crate) omitted: OnceCell<Omitted>,
}

impl<S: ReadAt> Reader<S> {
    pub fn open(source: S, cache_bytes: u32) -> Result<Self> {
        let options = Options {
            cache_bytes: cache_bytes as usize,
            ..Options::default()
        };
        let file = BookFile::open_with(Spliced::whole(source), options)?;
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
            omitted: OnceCell::new(),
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
    pub fn set_added(&mut self, steps: &[AddedStep]) -> Result<Vec<bool>> {
        let added = Added::new(&self.file, steps)?;
        // `.ybb` に入らない値は書き出すときに丸められ、順位が替わる。
        let is_ybb = matches!(self.file.format(), Format::Ybb { .. });
        if is_ybb && !added.fits_ybb() {
            return Err(Code::OutOfRange.into());
        }
        let used = added.used(steps);
        self.added = added;
        self.values.clear();
        Ok(used)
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
        Ok(())
    }

    pub(crate) fn overlay(&self) -> Overlay<'_, Spliced<S>> {
        Overlay::new(&self.file, &self.added.layer, DRAW).with_values(&self.values)
    }

    /// 局面で使える手。定跡に載っていなければ `None`。
    pub(crate) fn candidates(&self, board: &Board, key: &Key) -> Result<Option<Vec<Candidate>>> {
        let Some(found) = self.overlay().find_either(key)? else {
            return Ok(None);
        };
        let rows = found.entry.rows;
        // 足した手がある局面だけ、元の行と、値を伝え直す前の行を並べて比べる。
        let compared = if self.added.layer.find_either(&self.file, key)?.is_some() {
            let original = self.file.find_either(key)?.map(|found| found.entry.rows);
            let merged = Overlay::new(&self.file, &self.added.layer, DRAW).find_either(key)?;
            Some((
                original.unwrap_or_default(),
                merged.map_or(Vec::new(), |found| found.entry.rows),
            ))
        } else {
            None
        };
        let position = board.position()?;
        let mut candidates = Vec::with_capacity(rows.len());
        for (i, row) in rows.iter().enumerate() {
            if row.mv.legal(&position).is_none() {
                continue;
            }
            let origin = match &compared {
                None => Origin::Book,
                // 足した手は、元の行の後ろに並ぶ。
                Some((original, _)) if i >= original.len() => Origin::Added,
                Some((original, merged)) if original[i] == merged[i] => Origin::Book,
                Some(_) => Origin::Revised,
            };
            candidates.push(Candidate {
                mv: row.mv,
                value: row.scored.then_some(row.value),
                depth: row.depth,
                origin,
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

    pub(crate) fn position_at(&self, board: &Board) -> Result<Position> {
        let candidates = self.candidates(board, &board.key()?)?;
        let known = candidates.is_some();
        let candidates = candidates.unwrap_or_default();
        let best = candidates.first().and_then(|candidate| candidate.value);
        let moves = candidates.into_iter().map(|candidate| {
            let value = candidate.value.map(i64::from);
            Move {
                usi: candidate.mv.usi(),
                value: value.map(|value| turned(value, board.turn)),
                loss: best.zip(value).map(|(best, value)| i64::from(best) - value),
                depth: candidate.depth,
                origin: candidate.origin,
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
        let (board, start_ply) = match self.root(&self.added.layer)? {
            Some((key, ply)) => {
                let board = key.board()?;
                (board, ply_of(ply, board.turn))
            }
            None => (board_of(SFEN_HIRATE)?.0, 0),
        };
        Ok(BookLine {
            start: board.sfen(),
            start_ply,
            moves: Vec::new(),
        })
    }

    /// `layer` を重ねた定跡の、始まりの局面と、書かれた手数。局面が無ければ `None`。
    pub(crate) fn root(&self, layer: &Layer) -> Result<Option<(Key, u16)>> {
        let overlay = Overlay::new(&self.file, layer, DRAW);
        let (_, hirate) = board_of(SFEN_HIRATE)?;
        if overlay.contains_either(&hirate)? {
            return Ok(Some((hirate, 1)));
        }
        let (mut key, mut ply) =
            match (self.file.entries().next().transpose()?, layer.iter().next()) {
                (Some(entry), _) => (entry.key, entry.ply),
                (None, Some((key, entry))) => (*key, entry.ply),
                (None, None) => return Ok(None),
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
        Ok(Some((key, ply)))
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
        let solved = match self.solved(limit as usize)? {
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

/// 定跡に書かれた向きの局面と手。
pub(crate) fn recorded(found: Found) -> Result<Entry> {
    Ok(if found.flipped {
        found.entry.flipped()?
    } else {
        found.entry
    })
}
