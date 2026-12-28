//! 手順の各局面と、1 位の手だけをたどった先。

use std::collections::{HashMap, HashSet};

use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::source::ReadAt;

use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;
use crate::wire::{
    AheadMerge, AheadMove, AheadRequest, BookLine, End, LinePosition, LineResult, Played, is_same,
    legal_move, unified,
};

/// 数えるのを止める手数。
const AHEAD_LIMIT: u32 = 60;

/// 1 手進んだ所。
#[derive(Debug)]
struct Step {
    mv: BookMove,
    board: Board,
    key: Key,
}

/// 候補手と、その後を 1 位の手だけでたどった先。
#[derive(Debug)]
struct Walk {
    first: Step,
    replies: Vec<Step>,
    end: End,
}

/// 手順の終わりの局面に並ぶ手の先。
#[derive(Debug)]
pub(crate) struct Fan {
    request: AheadRequest,
    board: Board,
    /// 手順で通った局面。
    passed: HashSet<Key>,
    /// 上から並ぶ順。
    rows: Vec<BookMove>,
    /// `rows` の上から、たどり終えたところまで。
    walks: Vec<Walk>,
}

impl Fan {
    fn limit(&self) -> u32 {
        self.request.limit.unwrap_or(AHEAD_LIMIT)
    }

    /// 並ぶ手のうち上から `row` 番目までの先が、`walk` と同じ局面になる所。
    fn merge(&self, row: usize, walk: &Walk) -> Option<AheadMerge> {
        let places: HashMap<&Key, u32> = walk.keys().zip(0..).collect();
        let mut above = self.rows.iter().zip(&self.walks[..row]);
        let (mv, count) = above.find_map(|(mv, above)| {
            let met = above.keys().filter_map(|key| places.get(key)).min()?;
            Some((mv, *met))
        })?;
        let line = &self.request.line;
        Some(AheadMerge {
            usi: mv.usi(),
            ply: line.start_ply + line.moves.len() as u32 + 1 + count,
            count,
        })
    }
}

impl Walk {
    /// 候補手から順の、着いた局面。千日手で戻った局面は、その先が無いので除く。
    fn keys(&self) -> impl Iterator<Item = &Key> {
        let len = self.replies.len() + 1 - usize::from(self.end == End::Repetition);
        let steps = std::iter::once(&self.first).chain(&self.replies);
        steps.map(|step| &step.key).take(len)
    }
}

impl<S: ReadAt> Reader<S> {
    /// `from` の後を、1 位の手だけで `limit` 手までたどる。`seen` の局面へ戻れば、そこで止まる。
    fn best_line(
        &self,
        from: (Board, Key),
        seen: &mut HashSet<Key>,
        limit: u32,
    ) -> Result<(Vec<Step>, End)> {
        let (mut board, mut key) = from;
        let mut steps = Vec::new();
        loop {
            // 載っていない局面と、使える手の無い局面で終わる。
            let candidates = self.candidates(&board, &key)?.unwrap_or_default();
            let Some(step) = candidates.first().map(|best| step(&board, best.mv)) else {
                return Ok((steps, End::Stop));
            };
            if steps.len() as u32 >= limit {
                return Ok((steps, End::Limit));
            }
            let step = step?;
            (board, key) = (step.board, step.key);
            steps.push(step);
            if !seen.insert(unified(&key)?.0) {
                return Ok((steps, End::Repetition));
            }
        }
    }

    /// 先が定跡に載っている手が 1 つだけの間、その手をたどり、2 つ以上に分かれる局面までの手を返す。
    /// 一部を切り出した定跡で、切り出した所に着く。分かれずに終わるか、同じ局面へ戻るなら空。
    pub(crate) fn trunk(&self, mut board: Board) -> Result<Vec<BookMove>> {
        let overlay = self.overlay();
        let mut key = board.key()?;
        let mut seen = HashSet::from([unified(&key)?.0]);
        let mut moves = Vec::new();
        loop {
            let mut next = None;
            for candidate in self.candidates(&board, &key)?.unwrap_or_default() {
                let step = step(&board, candidate.mv)?;
                if overlay.contains_either(&step.key)? && next.replace(step).is_some() {
                    return Ok(moves);
                }
            }
            let Some(only) = next else {
                return Ok(Vec::new());
            };
            if !seen.insert(unified(&only.key)?.0) {
                return Ok(Vec::new());
            }
            (board, key) = (only.board, only.key);
            moves.push(only.mv);
        }
    }

    /// 手順の各局面。最後の局面から、1 位の手で `extend` 手まで延ばす。
    pub fn line(&self, line: &BookLine, extend: u32) -> Result<LineResult> {
        let played = Played::new(line)?;
        let mut positions = Vec::with_capacity(played.boards.len());
        let mut push = |board: &Board, mv: Option<BookMove>| -> Result<()> {
            positions.push(LinePosition {
                position: self.position_at(board)?,
                ply: line.start_ply + positions.len() as u32,
                mv: mv.map(BookMove::usi),
            });
            Ok(())
        };
        let moves = std::iter::once(None).chain(played.moves.iter().copied().map(Some));
        for (board, mv) in played.boards.iter().zip(moves) {
            push(board, mv)?;
        }
        let reached = played.moves.len();
        let is_broken = reached < line.moves.len();
        let mut end = None;
        if extend > 0 && !is_broken {
            let last = played.boards[reached];
            let mut seen = seen_in(&played.boards)?;
            let (steps, stopped) = self.best_line((last, last.key()?), &mut seen, extend)?;
            for step in &steps {
                push(&step.board, Some(step.mv))?;
            }
            end = Some(stopped);
        }
        Ok(LineResult {
            positions,
            broken_at: is_broken.then_some(line.start_ply + reached as u32 + 1),
            end,
        })
    }

    /// 手順の終わりの局面で指す手の先を、1 位の手だけでたどる。
    ///
    /// 上に並ぶ手の先と同じ局面になるかも調べるので、上の手から先にたどる。1 回に 1 つの手だけをたどり、
    /// まだ残っていれば `None` を返す。定跡に無い手は、全部の手の下に並ぶとみなす。
    pub fn ahead(&self, request: &AheadRequest, usi: &str) -> Result<Option<AheadMove>> {
        self.look_ahead(request, usi, false)
    }

    /// [`Reader::ahead`] と同じ先を、`limit` を超えた先まで。`limit` は、同じ局面になるかを調べる手数だけを決める。
    pub fn continuation(&self, request: &AheadRequest, usi: &str) -> Result<Option<AheadMove>> {
        self.look_ahead(request, usi, true)
    }

    fn look_ahead(
        &self,
        request: &AheadRequest,
        usi: &str,
        whole: bool,
    ) -> Result<Option<AheadMove>> {
        // 読み取りに失敗したら、途中の状態は戻さずに捨てる。
        let kept = self.fan.take().filter(|fan| fan.request == *request);
        let mut fan = kept.map_or_else(|| self.fan(request), Ok)?;
        let mv = legal_move(&fan.board, usi)?.ok_or(BAD_REQUEST)?;
        let row = fan.rows.iter().position(|row| is_same(*row, mv));
        let row = row.unwrap_or(fan.rows.len());
        let done = fan.walks.len();
        if done <= row
            && let Some(&next) = fan.rows.get(done)
        {
            let walk = self.walk(&fan, next, fan.limit())?;
            fan.walks.push(walk);
        }
        let found = if fan.walks.len() < fan.rows.len().min(row + 1) {
            None
        } else {
            Some(self.ahead_in(&fan, row, mv, whole)?)
        };
        self.fan.replace(Some(fan));
        Ok(found)
    }

    fn fan(&self, request: &AheadRequest) -> Result<Fan> {
        let played = Played::new(&request.line)?;
        if played.moves.len() < request.line.moves.len() {
            return Err(BAD_REQUEST);
        }
        let board = played.boards[played.moves.len()];
        let rows = self.candidates(&board, &board.key()?)?.unwrap_or_default();
        Ok(Fan {
            request: request.clone(),
            board,
            passed: seen_in(&played.boards)?,
            rows: rows.iter().map(|row| row.mv).collect(),
            walks: Vec::new(),
        })
    }

    fn walk(&self, fan: &Fan, mv: BookMove, limit: u32) -> Result<Walk> {
        let first = step(&fan.board, mv)?;
        let mut seen = fan.passed.clone();
        let (replies, end) = if seen.insert(unified(&first.key)?.0) {
            self.best_line((first.board, first.key), &mut seen, limit)?
        } else {
            (Vec::new(), End::Repetition)
        };
        Ok(Walk {
            first,
            replies,
            end,
        })
    }

    /// 上から `row` 番目の手 `mv` の先。そこまでの手は、もうたどってある。
    fn ahead_in(&self, fan: &Fan, row: usize, mv: BookMove, whole: bool) -> Result<AheadMove> {
        let outside;
        let mut walk = match fan.walks.get(row) {
            Some(walk) => walk,
            None => {
                outside = self.walk(fan, mv, fan.limit())?;
                &outside
            }
        };
        let merge = fan.merge(row, walk);
        let unlimited;
        if whole && walk.end == End::Limit {
            unlimited = self.walk(fan, mv, u32::MAX)?;
            walk = &unlimited;
        }
        let Walk {
            first,
            replies,
            end,
        } = walk;
        let stops_at_once = replies.is_empty() && *end == End::Stop;
        Ok(AheadMove {
            usi: mv.usi(),
            count: replies.len() as u32,
            empty: stops_at_once && self.overlay().contains_either(&first.key)?,
            replies: replies.iter().map(|step| step.mv.usi()).collect(),
            end: *end,
            merge,
        })
    }
}

fn step(board: &Board, mv: BookMove) -> Result<Step> {
    let board = board.play(mv).ok_or(BAD_REQUEST)?;
    let key = board.key()?;
    Ok(Step { mv, board, key })
}

/// 通った局面。反転した局面は同じ局面とする。
fn seen_in(boards: &[Board]) -> Result<HashSet<Key>> {
    boards
        .iter()
        .map(|board| Ok(unified(&board.key()?)?.0))
        .collect()
}
