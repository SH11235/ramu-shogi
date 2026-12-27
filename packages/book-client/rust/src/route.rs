//! 定跡の始まりから、ある局面までの手順。

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use rshogi_book_file::key::{BookMove, Key};
use rshogi_book_file::parents::{Parent, parents};
use rshogi_book_file::source::ReadAt;
use rshogi_core::position::SFEN_HIRATE;
use rshogi_core::types::Piece;

use crate::failure::Result;
use crate::reader::Reader;
use crate::wire::{BookLine, Route, board_of, is_same, ply_of, unified};

/// 親を調べる局面の数の上限。
const MAX_VISITS: usize = 4096;

/// 1 手さかのぼった局面。
#[derive(Clone, Copy, Debug)]
struct Before {
    key: Key,
    /// ファイルに書かれた手数。
    ply: u16,
    /// `key` から、1 手先の局面へ進む手。
    mv: BookMove,
}

/// 局面ごとの手順。先に調べた手順に合流したら、そこから先は調べ直さない。
#[derive(Debug, Default)]
pub struct Routes {
    /// 平手の初期局面から着いた手順の、局面ごとの 1 手前。向きは平手から着く向き。
    known: HashMap<Key, Before>,
}

impl Routes {
    /// 平手の初期局面から `sfen` までの手順。平手から着かなければ、親をさかのぼれた所から。
    pub fn find<S: ReadAt>(&mut self, reader: &Reader<S>, sfen: &str) -> Result<Route> {
        let (_, target) = board_of(sfen)?;
        let (_, hirate) = board_of(SFEN_HIRATE)?;
        let climbed = climb(reader, &target, &hirate, &self.known)?;
        let top = climbed.last().map_or(target, |before| before.key);
        let turned = top.flipped()?;
        let is_known = |key: &Key| *key == hirate || self.known.contains_key(key);
        let mirrored = !is_known(&top) && is_known(&turned);
        let mut path = if mirrored {
            let turn = |before: &Before| {
                Ok(Before {
                    key: before.key.flipped()?,
                    mv: before.mv.flipped(),
                    ..*before
                })
            };
            climbed.iter().map(turn).collect::<Result<Vec<_>>>()?
        } else {
            climbed
        };
        let target = if mirrored { target.flipped()? } else { target };
        let reached = |path: &[Before]| path.last().map_or(target, |before| before.key);
        while let Some(before) = self.known.get(&reached(&path)) {
            path.push(*before);
        }
        let start = reached(&path);
        if start == hirate {
            let mut key = target;
            for before in &path {
                self.known.insert(key, *before);
                key = before.key;
            }
        }
        let board = start.board()?;
        let start_ply = match path.last() {
            _ if start == hirate => 0,
            Some(before) => ply_of(before.ply, board.turn),
            None => {
                let found = reader.overlay().find_either(&start)?;
                ply_of(found.map_or(0, |found| found.entry.ply), board.turn)
            }
        };
        Ok(Route {
            line: BookLine {
                start: board.sfen(),
                start_ply,
                moves: path.iter().rev().map(|before| before.mv.usi()).collect(),
            },
            mirrored,
        })
    }
}

/// `target` から親をたどり、平手の初期局面か、`known` にある局面に着くまでの道。着かなければ、最初に行き止まった
/// 所まで。
fn climb<S: ReadAt>(
    reader: &Reader<S>,
    target: &Key,
    hirate: &Key,
    known: &HashMap<Key, Before>,
) -> Result<Vec<Before>> {
    let overlay = reader.overlay();
    let has_hirate = overlay.contains_either(hirate)?;
    let mut seen = HashSet::from([unified(target)?.0]);
    let mut path: Vec<Before> = Vec::new();
    // `path` の局面ごとの、まだたどっていない親。後ろから先にたどる。
    let mut rest: Vec<Vec<Before>> = Vec::new();
    let mut dead_end: Option<Vec<Before>> = None;
    loop {
        let key = path.last().map_or(*target, |before| before.key);
        if [key, key.flipped()?]
            .iter()
            .any(|key| key == hirate || known.contains_key(key))
        {
            return Ok(path);
        }
        let mut next = Vec::new();
        for Parent { entry, mv, .. } in parents(&overlay, &key)? {
            let value = entry
                .rows
                .iter()
                .find(|row| is_same(row.mv, mv))
                .map(|row| row.value);
            let better = entry.rows.iter().filter(|row| Some(row.value) > value);
            let before = Before {
                key: entry.key,
                ply: entry.ply,
                mv,
            };
            let promoted = promoted_count(&entry.key)?;
            next.push((entry.ply, better.count(), Reverse(promoted), before));
        }
        // 手数の小さい親を選ぶと、千日手の輪に入らない。同じなら、順位の高い手で来る親を先にする。
        // すぐ取り返す手の前では、成っても成らなくても同じ局面へ来るので、成る方を選ぶ。
        next.sort_by_key(|&(ply, better, promoted, before)| {
            Reverse((ply, better, promoted, before.key))
        });
        if next.is_empty() && dead_end.is_none() {
            dead_end = Some(path.clone());
        }
        rest.push(next.into_iter().map(|(.., before)| before).collect());
        let gives_up = !has_hirate && dead_end.is_some() || seen.len() > MAX_VISITS;
        let found = if gives_up {
            None
        } else {
            next_branch(&mut rest, &mut seen)?
        };
        let Some(before) = found else {
            return Ok(dead_end.unwrap_or_default());
        };
        path.truncate(rest.len() - 1);
        path.push(before);
    }
}

fn promoted_count(key: &Key) -> Result<usize> {
    let is_promoted = |piece: &&Piece| piece.is_some() && piece.piece_type().is_promoted();
    Ok(key.board()?.squares.iter().filter(is_promoted).count())
}

/// まだ通っていない親を 1 つ選ぶ。無くなった所は `rest` から外す。
fn next_branch(rest: &mut Vec<Vec<Before>>, seen: &mut HashSet<Key>) -> Result<Option<Before>> {
    while let Some(level) = rest.last_mut() {
        while let Some(before) = level.pop() {
            if seen.insert(unified(&before.key)?.0) {
                return Ok(Some(before));
            }
        }
        rest.pop();
    }
    Ok(None)
}
