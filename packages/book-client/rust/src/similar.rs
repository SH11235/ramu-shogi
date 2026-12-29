//! 似た局面を近い順に探す。

use std::rc::Rc;

use rshogi_book_file::key::{Board, Key};
use rshogi_book_file::similar::{
    Cell, Difference as Found, Measure, Metric, Nearest, Outline, Placed, Query,
};
use rshogi_book_file::source::ReadAt;
use rshogi_core::types::{Color, Piece, PieceType};
use serde::Serialize;

use crate::failure::{BAD_REQUEST, Result};
use crate::reader::{Candidate, Reader};
use crate::wire::{
    BestMove, Difference, SimilarPosition, SimilarQuery, board_of, piece_code, square_code, turned,
};

/// 違う所が多すぎて除く分を見込んで調べる件数。
const EXAMINED: usize = 32;

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Step {
    pub done: u64,
    pub total: u64,
    pub finished: bool,
    pub found: Vec<SimilarPosition>,
}

/// 探している途中の状態。
#[derive(Debug)]
pub struct Similar {
    query: Query,
    board: Board,
    measure: Measure,
    count: usize,
    max_places: u32,
    search: Option<(Rc<Outline>, Nearest)>,
    /// `search` の順位のうち、調べ終えた数。
    examined: usize,
    /// 足した手のある局面の、近さと鍵。遠い順。
    added: Vec<(u32, Key)>,
    found: usize,
}

impl Similar {
    pub fn new<S>(
        reader: &Reader<S>,
        query: &SimilarQuery,
        count: u32,
        max_places: u32,
    ) -> Result<Self> {
        let (query, board) = match query {
            SimilarQuery::Position { sfen } => {
                let (board, _) = board_of(sfen)?;
                (Query::of(&board), board)
            }
            SimilarQuery::Board { board } => {
                let board = Board::from_placement(board, Color::Black).map_err(|_| BAD_REQUEST)?;
                let squares = board.squares.map(Cell::Is);
                let query = Query {
                    squares,
                    ..Query::default()
                };
                (query, board)
            }
        };
        Self::search(reader, query, board, count, max_places)
    }

    /// `board` に置いた駒だけを見て探す。
    pub(crate) fn of_pieces<S>(
        reader: &Reader<S>,
        board: Board,
        count: u32,
        max_places: u32,
    ) -> Result<Self> {
        let query = Query::pieces_of(&board);
        Self::search(reader, query, board, count, max_places)
    }

    fn search<S>(
        reader: &Reader<S>,
        query: Query,
        board: Board,
        count: u32,
        max_places: u32,
    ) -> Result<Self> {
        let measure = Measure::new(&query, Metric::Weighted);
        let mut added = Vec::with_capacity(reader.added.layer.len());
        for (key, _) in reader.added.layer.iter() {
            let (distance, flipped) = measure.distance(&key.board()?);
            added.push((distance, if flipped { key.flipped()? } else { *key }));
        }
        added.sort_unstable_by(|a, b| b.cmp(a));
        Ok(Self {
            query,
            board,
            measure,
            count: count as usize,
            max_places,
            search: None,
            examined: 0,
            added,
            found: 0,
        })
    }

    /// `max_bytes` ほど読んで先へ進める。`found` は新しく決まった分で、近い順。
    pub fn step<S: ReadAt>(&mut self, reader: &Reader<S>, max_bytes: u64) -> Result<Step> {
        let mut step = Step {
            done: 0,
            total: 0,
            finished: self.found >= self.count,
            found: Vec::new(),
        };
        if step.finished {
            return Ok(step);
        }
        if self.search.is_none() {
            let Some(outline) = reader.outline(max_bytes)? else {
                return Ok(step);
            };
            let count = EXAMINED.max(self.count + 1);
            let blocks = outline.blocks(&reader.file)?;
            let nearest = Nearest::new(&self.measure, count, u32::MAX, &blocks)?;
            self.search = Some((outline, nearest));
        }
        let Some((outline, nearest)) = &mut self.search else {
            return Ok(step);
        };
        if !nearest.is_done() {
            let progress = nearest.step(&outline.blocks(&reader.file)?, max_bytes)?;
            (step.done, step.total) = (progress.done, progress.total);
        }
        let is_done = nearest.is_done();
        let hits = nearest.hits()[self.examined..].to_vec();
        self.examined += hits.len();
        for hit in hits {
            self.examine_added(reader, Some(hit.distance), &mut step.found)?;
            self.examine(reader, &hit.key, &mut step.found)?;
        }
        if is_done {
            self.examine_added(reader, None, &mut step.found)?;
        }
        step.finished = is_done || self.found >= self.count;
        Ok(step)
    }

    /// 足した手だけの局面のうち、`distance` より近いものを調べる。`None` なら残り全部。
    fn examine_added<S: ReadAt>(
        &mut self,
        reader: &Reader<S>,
        distance: Option<u32>,
        found: &mut Vec<SimilarPosition>,
    ) -> Result<()> {
        while self.found < self.count
            && let Some((_, key)) = self
                .added
                .pop_if(|(near, _)| distance.is_none_or(|distance| *near < distance))
        {
            if !reader.file.contains(&key)? && !reader.file.contains(&key.flipped()?)? {
                self.examine(reader, &key, found)?;
            }
        }
        Ok(())
    }

    fn examine<S: ReadAt>(
        &mut self,
        reader: &Reader<S>,
        key: &Key,
        found: &mut Vec<SimilarPosition>,
    ) -> Result<()> {
        if self.found >= self.count {
            return Ok(());
        }
        let board = key.board()?;
        let differences = self.query.differences(&board);
        let squares = squares(&differences);
        let places = squares.len() as u32 + self.changed_hands(&board);
        if differences.is_empty() || places > self.max_places {
            return Ok(());
        }
        // 歩の交換で増えるはずの持ち駒がもう打ってあると、枚数の同じ持ち駒も違いとして届く。
        let differences = differences
            .into_iter()
            .flat_map(|difference| split_trade(difference, &board))
            .map(|difference| self.describe(&difference, &board))
            .filter(|difference| {
                !matches!(difference, Difference::Hand { count, found_count, .. } if count == found_count)
            })
            .fold(Vec::new(), join_replaced);
        found.push(SimilarPosition {
            sfen: board.sfen(),
            turn: board.turn.into(),
            changes: differences.len(),
            differences,
            places,
            squares: squares.into_iter().map(square_code).collect(),
            best: best(reader, &board, key)?,
        });
        self.found += 1;
        Ok(())
    }

    /// 持ち駒の枚数の違いの合計。探した局面の持ち駒が分からなければ 0。
    fn changed_hands(&self, found: &Board) -> u32 {
        let hands = self.query.hands.iter().flatten().zip(&found.hands);
        hands
            .flat_map(|(asked, found)| {
                PieceType::HAND_PIECES.map(|piece| asked.count(piece).abs_diff(found.count(piece)))
            })
            .sum()
    }

    fn describe(&self, difference: &Found, found: &Board) -> Difference {
        match *difference {
            Found::Moved { from, to } => Difference::Moved {
                from: square_code(from.square),
                to: square_code(to.square),
                piece: piece_code(from.piece),
                found_piece: piece_code(to.piece),
            },
            Found::Missing(placed) => Difference::Missing {
                square: square_code(placed.square),
                piece: piece_code(placed.piece),
            },
            Found::Added(placed) => Difference::Added {
                square: square_code(placed.square),
                piece: piece_code(placed.piece),
            },
            Found::PawnsTraded { squares, traded } => Difference::PawnsTraded {
                squares: squares.map(square_code),
                traded,
            },
            Found::Hand {
                color, piece_type, ..
            } => Difference::Hand {
                side: color.into(),
                piece: piece_code(Piece::new(color, piece_type)),
                count: self.board.hands[color as usize].count(piece_type),
                found_count: found.hands[color as usize].count(piece_type),
            },
            Found::Turn { found } => Difference::Turn {
                found: found.into(),
            },
        }
    }
}

/// 置いた駒だけで探すと、比べない升に歩が残っていても、歩の交換として届く。そのときは、歩 1 枚ずつの違いに分ける。
fn split_trade(difference: Found, found: &Board) -> Vec<Found> {
    let Found::PawnsTraded {
        squares,
        traded: true,
    } = difference
    else {
        return vec![difference];
    };
    let pawns = [Color::Black, Color::White].map(|color| Piece::new(color, PieceType::Pawn));
    let file = usize::from(squares[0] / 9) * 9;
    let remains = |piece: &Piece| pawns.contains(piece);
    if !found.squares[file..file + 9].iter().any(remains) {
        return vec![difference];
    }
    let gone = squares.into_iter().zip(pawns);
    gone.map(|(square, piece)| Found::Missing(Placed { square, piece }))
        .collect()
}

/// 同じ升の駒が替わった違いは、無くなった駒と増えた駒に分かれて届くので、1 つにまとめる。
fn join_replaced(mut joined: Vec<Difference>, difference: Difference) -> Vec<Difference> {
    use Difference::{Added, Missing, Replaced};
    let replaced = joined.iter().enumerate().find_map(|(i, kept)| {
        let ((
            Missing { square, piece },
            Added {
                square: at,
                piece: found,
            },
        )
        | (
            Added {
                square: at,
                piece: found,
            },
            Missing { square, piece },
        )) = (kept, &difference)
        else {
            return None;
        };
        (square == at).then(|| {
            let (square, piece, found_piece) = (square.clone(), piece.clone(), found.clone());
            (
                i,
                Replaced {
                    square,
                    piece,
                    found_piece,
                },
            )
        })
    });
    match replaced {
        Some((i, replaced)) => joined[i] = replaced,
        None => joined.push(difference),
    }
    joined
}

/// 局面の 1 位の手。
pub(crate) fn best<S: ReadAt>(
    reader: &Reader<S>,
    board: &Board,
    key: &Key,
) -> Result<Option<BestMove>> {
    let candidates = reader.candidates(board, key)?.unwrap_or_default();
    Ok(candidates
        .first()
        .map(|&Candidate { mv, value, .. }| BestMove {
            usi: mv.usi(),
            value: value.map(|value| turned(value.into(), board.turn)),
        }))
}

/// 違う升。違いの大きい順。
fn squares(differences: &[Found]) -> Vec<u8> {
    let mut squares: Vec<u8> = Vec::new();
    for difference in differences {
        let changed = match *difference {
            Found::Moved { from, to } => [Some(from.square), Some(to.square)],
            Found::Missing(placed) | Found::Added(placed) => [Some(placed.square), None],
            Found::PawnsTraded { squares, .. } => squares.map(Some),
            Found::Hand { .. } | Found::Turn { .. } => [None; 2],
        };
        for square in changed.into_iter().flatten() {
            if !squares.contains(&square) {
                squares.push(square);
            }
        }
    }
    squares
}
