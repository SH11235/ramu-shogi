//! 手順の各局面と、1 位の手だけをたどった先。

use std::collections::HashSet;

use rshogi_book_file::key::{Board, BookMove, Key};
use rshogi_book_file::source::ReadAt;

use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;
use crate::wire::{
    AheadMove, AheadRequest, BookLine, End, LinePosition, LineResult, Played, board_of, legal_move,
    unified,
};

/// 数えるのを止める手数。
const AHEAD_LIMIT: u32 = 60;
/// 先の手として返す数。
const REPLIES: usize = 3;

/// 1 位の手での 1 歩。
enum Step {
    /// 載っている局面へ進んだ。
    Inside(BookMove, Board),
    /// 行き先が載っていない。
    Outside(BookMove, Board),
    /// 進める手が無い。
    Nothing,
}

impl<S: ReadAt> Reader<S> {
    /// 載っている局面から、1 位の手で 1 歩進む。
    fn advance(&self, board: &Board) -> Result<Step> {
        let candidates = self.candidates(board, &board.key()?)?.unwrap_or_default();
        let Some(best) = candidates.first() else {
            return Ok(Step::Nothing);
        };
        let Some(next) = board.play(best.mv) else {
            return Ok(Step::Nothing);
        };
        Ok(if self.overlay().contains_either(&next.key()?)? {
            Step::Inside(best.mv, next)
        } else {
            Step::Outside(best.mv, next)
        })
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
            let mut board = played.boards[reached];
            let mut seen = seen_in(&played.boards)?;
            let mut steps = 0;
            end = Some(loop {
                let (mv, next, is_inside) = match self.advance(&board)? {
                    Step::Nothing => break End::Stop,
                    _ if steps == extend => break End::Limit,
                    Step::Inside(mv, next) => (mv, next, true),
                    Step::Outside(mv, next) => (mv, next, false),
                };
                push(&next, Some(mv))?;
                steps += 1;
                if !seen.insert(unified(&next.key()?)?.0) {
                    break End::Repetition;
                }
                if !is_inside {
                    break End::Stop;
                }
                board = next;
            });
        }
        Ok(LineResult {
            positions,
            broken_at: is_broken.then_some(line.start_ply + reached as u32 + 1),
            end,
        })
    }

    /// 候補手の先を、1 位の手だけでたどる。
    pub fn ahead(&self, request: &AheadRequest, usi: &str) -> Result<AheadMove> {
        let (start, _) = board_of(&request.sfen)?;
        let mv = legal_move(&start, usi)?.ok_or(BAD_REQUEST)?;
        let mut board = start.play(mv).ok_or(BAD_REQUEST)?;
        let played = Played::new(&request.line)?;
        // 手順の、いまより前と後。途中図などで、いまの局面が手順に無いこともある。
        let now = played
            .index(request.ply)
            .filter(|&now| played.boards[now] == start);
        let (before, after) = match now {
            Some(now) => (&played.boards[..=now], &played.boards[now + 1..]),
            None => (&[start][..], &[][..]),
        };
        // 手順の次の手を選んだなら、手順の局面を通るのは当たり前なので、合流とみなさない。
        let after = if after.first() == Some(&board) {
            &[]
        } else {
            after
        };
        let mut seen = seen_in(before)?;
        let limit = request.limit.unwrap_or(AHEAD_LIMIT);
        let mut found = AheadMove {
            usi: mv.usi(),
            count: 0,
            empty: false,
            replies: Vec::new(),
            end: End::Stop,
            merge_ply: None,
        };
        let mut is_inside = self.overlay().contains_either(&board.key()?)?;
        loop {
            if let Some(at) = after.iter().position(|other| *other == board) {
                found.end = End::Merge;
                found.merge_ply = Some(request.ply + 1 + at as u32);
                break;
            }
            if !seen.insert(unified(&board.key()?)?.0) {
                found.end = End::Repetition;
                break;
            }
            if !is_inside {
                break;
            }
            let (mv, next) = match self.advance(&board)? {
                Step::Nothing => {
                    found.empty = found.count == 0;
                    break;
                }
                _ if found.count >= limit => {
                    found.end = End::Limit;
                    break;
                }
                Step::Inside(mv, next) => (mv, next),
                Step::Outside(mv, next) => {
                    is_inside = false;
                    (mv, next)
                }
            };
            found.count += 1;
            if found.replies.len() < REPLIES {
                found.replies.push(mv.usi());
            }
            board = next;
        }
        Ok(found)
    }
}

/// 通った局面。反転した局面は同じ局面とする。
fn seen_in(boards: &[Board]) -> Result<HashSet<Key>> {
    boards
        .iter()
        .map(|board| Ok(unified(&board.key()?)?.0))
        .collect()
}
