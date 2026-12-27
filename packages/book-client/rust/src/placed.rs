//! 盤に置いた駒を含む局面を探す。

use std::collections::{BTreeSet, VecDeque};
use std::rc::Rc;

use rshogi_book_file::key::{Board, Key};
use rshogi_book_file::similar::{
    Groups, Matches, Measure, Metric, Outline, Query, SAME_SHAPE, SCALE,
};
use rshogi_book_file::source::ReadAt;
use rshogi_core::position::SFEN_HIRATE;
use rshogi_core::types::Color;
use serde::Serialize;

use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;
use crate::route::Routes;
use crate::similar::{Similar, best};
use crate::wire::{PlacedPosition, SimilarPosition, board_of, turned_square};

/// 出す局面の数の上限。
const SHOWN: usize = 24;
/// 全部を含む局面が無いときに出す局面の数と、その違う所の数の上限。
const NEAR: u32 = 12;
const NEAR_PLACES: u32 = 8;
/// 初期局面に近いものから、評価値まで見て並べる数。
const KEPT: usize = 256;
/// 当てはまる局面がこれより多ければ、残りは `SAMPLED` に 1 つだけを並べる相手にする。大きな定跡に駒を 1 枚だけ
/// 置いたときに、数えるより並べる方に時間がかかるため。
const RANKED: u64 = 100_000;
const SAMPLED: u64 = 32;
/// 初期局面と違う升 1 つを、評価値のいくつ分とみるか。
const SQUARE_VALUE: u32 = 20;

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Step {
    pub done: u64,
    pub total: u64,
    pub finished: bool,
    /// 置いた駒を全部含む局面の数。
    pub matched: u64,
    /// 終わったときに、出す順で渡す。
    pub found: Vec<PlacedPosition>,
}

/// 探している途中の状態。
#[derive(Debug)]
pub struct Placed {
    board: Board,
    measure: Measure,
    /// 平手の初期局面からの遠さ。
    spread: Measure,
    stage: Stage,
    matched: u64,
    kept: BTreeSet<(u32, Key)>,
    /// 出す局面のうち、定跡の中の居場所がまだ分からないもの。
    waiting: VecDeque<SimilarPosition>,
    found: Vec<PlacedPosition>,
    routes: Routes,
}

#[derive(Debug)]
enum Stage {
    Start,
    Scan(Rc<Outline>, Matches),
    /// 全部を含む局面が無いので、近いものを探す。
    Near(Box<Similar>),
    Picked,
}

impl Placed {
    /// `placement` は SFEN の盤の部分。
    pub fn new(placement: &str) -> Result<Self> {
        let board = Board::from_placement(placement, Color::Black).map_err(|_| BAD_REQUEST)?;
        let (hirate, _) = board_of(SFEN_HIRATE)?;
        let start = Query {
            hands: None,
            turn: None,
            ..Query::of(&hirate)
        };
        Ok(Self {
            board,
            measure: Measure::new(&Query::pieces_of(&board), Metric::Squares),
            spread: Measure::new(&start, Metric::Squares),
            stage: Stage::Start,
            matched: 0,
            kept: BTreeSet::new(),
            waiting: VecDeque::new(),
            found: Vec::new(),
            routes: Routes::default(),
        })
    }

    /// `max_bytes` ほど読むか、1 局面の居場所を調べるだけ先へ進める。
    pub fn step<S: ReadAt>(&mut self, reader: &Reader<S>, max_bytes: u64) -> Result<Step> {
        let mut step = Step {
            done: 0,
            total: 0,
            finished: false,
            matched: self.matched,
            found: Vec::new(),
        };
        if let Some(position) = self.waiting.pop_front() {
            let placed = self.placed(reader, position)?;
            self.found.push(placed);
            return Ok(step);
        }
        match &mut self.stage {
            Stage::Start => {
                if let Some(outline) = reader.outline(max_bytes)? {
                    let matches = Matches::new(&self.measure, 0, &outline.blocks(&reader.file)?);
                    self.stage = Stage::Scan(outline, matches);
                    self.match_added(reader)?;
                }
            }
            Stage::Scan(outline, matches) => {
                let (spread, kept, matched) = (&self.spread, &mut self.kept, &mut self.matched);
                let blocks = outline.blocks(&reader.file)?;
                let progress = matches.step(&blocks, max_bytes, &mut |found| {
                    *matched += 1;
                    if *matched <= RANKED || *matched % SAMPLED == 0 {
                        let key = found.key()?;
                        keep(kept, spread, key, &key.board()?);
                    }
                    Ok(())
                })?;
                (step.done, step.total, step.matched) = (progress.done, progress.total, *matched);
                if matches.is_done() {
                    self.stage = if self.matched > 0 {
                        self.waiting = self.chosen(reader)?;
                        Stage::Picked
                    } else {
                        let near = Similar::of_pieces(reader, self.board, NEAR, NEAR_PLACES)?;
                        Stage::Near(Box::new(near))
                    };
                }
            }
            Stage::Near(near) => {
                let next = near.step(reader, max_bytes)?;
                (step.done, step.total) = (next.done, next.total);
                self.waiting.extend(next.found);
                if next.finished {
                    self.stage = Stage::Picked;
                }
            }
            Stage::Picked => {
                step.finished = true;
                step.found = std::mem::take(&mut self.found);
                step.found
                    .sort_by_key(|PlacedPosition { position, route }| {
                        // 近い局面は、札に書く違いの数の少ない順。全部を含むなら、置いた側の先後のままの局面が先。
                        (position.changes, self.matched > 0 && route.mirrored)
                    });
            }
        }
        Ok(step)
    }

    /// 足した手だけの局面を加える。
    fn match_added<S: ReadAt>(&mut self, reader: &Reader<S>) -> Result<()> {
        for (key, _) in reader.added.layer.iter() {
            let turned = key.flipped()?;
            if reader.file.contains(key)? || reader.file.contains(&turned)? {
                continue;
            }
            let (distance, flipped) = self.measure.distance(&key.board()?);
            if distance == 0 {
                self.matched += 1;
                let key = if flipped { turned } else { *key };
                keep(&mut self.kept, &self.spread, key, &key.board()?);
            }
        }
        Ok(())
    }

    /// 出す局面。初期局面から動いた駒が少なく、互角に近いものを先にし、ほとんど同じ盤は後に回す。
    fn chosen<S: ReadAt>(&self, reader: &Reader<S>) -> Result<VecDeque<SimilarPosition>> {
        let overlay = reader.overlay();
        let mut ranked = Vec::with_capacity(self.kept.len());
        for (distance, key) in &self.kept {
            let found = overlay.find_either(key)?;
            let rows = found.iter().flat_map(|found| &found.entry.rows);
            let value = rows.filter(|row| row.scored).map(|row| row.value).max();
            let value = value.unwrap_or(0).unsigned_abs();
            ranked.push((distance / SCALE * SQUARE_VALUE + value, *key));
        }
        ranked.sort_unstable();
        let mut groups = Groups::new(SAME_SHAPE);
        let (mut leaders, mut rest) = (Vec::new(), Vec::new());
        for (_, key) in ranked {
            let board = key.board()?;
            let is_new = self.kept.len() <= SHOWN || groups.add(&board) == leaders.len();
            if is_new { &mut leaders } else { &mut rest }.push(board);
        }
        let shown = leaders.iter().chain(&rest).take(SHOWN);
        Ok(shown
            .map(|board| SimilarPosition {
                sfen: board.sfen(),
                turn: board.turn.into(),
                differences: Vec::new(),
                changes: 0,
                places: 0,
                squares: Vec::new(),
                best: None,
            })
            .collect())
    }

    /// 定跡の中の居場所を添え、違いのほかをその向きに直す。
    fn placed<S: ReadAt>(
        &mut self,
        reader: &Reader<S>,
        mut position: SimilarPosition,
    ) -> Result<PlacedPosition> {
        let route = self.routes.find(reader, &position.sfen)?;
        let (mut board, _) = board_of(&position.sfen)?;
        if route.mirrored {
            board = board.flipped();
            position.sfen = board.sfen();
            position.turn = board.turn.into();
            for square in &mut position.squares {
                *square = turned_square(square);
            }
        }
        position.best = best(reader, &board, &board.key()?)?;
        Ok(PlacedPosition { position, route })
    }
}

fn keep(kept: &mut BTreeSet<(u32, Key)>, spread: &Measure, key: Key, board: &Board) {
    let rank = (spread.distance(board).0, key);
    if kept.len() == KEPT {
        if kept.last().is_some_and(|last| *last < rank) {
            return;
        }
        kept.pop_last();
    }
    kept.insert(rank);
}
