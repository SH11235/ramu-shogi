//! 定跡の一部を切り出す。

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{BufWriter, Write};
use std::ops::ControlFlow;

use rshogi_book_file::book::{Entry, Format, Row};
use rshogi_book_file::cut::{Conditions, Cutter};
use rshogi_book_file::error::{Error, Progress};
use rshogi_book_file::key::{Board, Key};
use rshogi_book_file::layer::{Layer, Overlay};
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::write_entries;
use rshogi_core::position::Position;
use rshogi_core::types::Color;

use crate::export::{BUFFER_BYTES, DRAW};
use crate::failure::{BAD_REQUEST, Result};
use crate::omitted::{Noted, Omitted, note};
use crate::reader::Reader;
use crate::wire::{CutRequest, Played, is_same, unified};

impl<S: ReadAt> Reader<S> {
    /// 起点までの道と、起点から条件に合う手をたどった先を `out` に書く。起点が定跡に無ければ、何も書かない。
    ///
    /// 局面には、道で通った手と、条件に合う手だけを残す。道の局面に残さない手は控えておく。通った手が定跡に無い道の
    /// 局面は入れない。手の無い局面として書くと、そこへ進む手の値が変わる。
    /// 少し進めるたびに、たどって見つけた局面の数を `pause` に渡して待つ。書いた局面の数を返す。
    pub async fn cut(
        &self,
        request: &CutRequest,
        out: impl Write,
        pause: impl AsyncFn(u64) -> Result<()>,
    ) -> Result<u64> {
        let played = Played::new(&request.line)?;
        let start = played.index(request.ply).ok_or(BAD_REQUEST)?;
        let conditions = Conditions {
            margins: [request.margins.sente, request.margins.gote],
            max_plies: request.max_plies,
            max_positions: None,
        };
        // 伝え直した値が無ければ、途中の手には値が無く、1 位と見分けられない。
        let layer = if self.values.is_empty() {
            &self.added.filled(&self.file)?
        } else {
            &self.added.layer
        };
        let mut entries = self
            .reached(layer, &played.boards[start], conditions, pause)
            .await?;
        if entries.is_empty() {
            return Ok(0);
        }
        let overlay = Overlay::new(&self.file, layer, DRAW).with_values(&self.values);
        let mut places: HashMap<_, _> = (0..).zip(&entries).map(|(i, at)| (at.key, i)).collect();
        let mut omitted = Omitted::new();
        for (board, mv) in played.boards[..start].iter().zip(&played.moves) {
            let Some(found) = overlay.find_either(&board.key()?)? else {
                continue;
            };
            // たどって着いた局面と同じく、定跡に書かれた向きにそろえる。
            let (mut entry, mv) = if found.flipped {
                (found.entry.flipped()?, mv.flipped())
            } else {
                (found.entry, *mv)
            };
            let place = places.get(&entry.key).copied();
            let kept = place.map_or(&[][..], |place: usize| &entries[place].rows);
            let position = entry.key.board()?.position()?;
            let mut left = Vec::new();
            entry.rows.retain(|row| {
                let is_kept = is_same(row.mv, mv) || kept.iter().any(|kept| kept.mv == row.mv);
                left.extend((!is_kept && row.mv.legal(&position).is_some()).then_some(*row));
                is_kept
            });
            omitted.insert(entry.key, left);
            if let Some(place) = place {
                entries[place] = entry;
            } else if !entry.rows.is_empty() {
                places.insert(entry.key, entries.len());
                entries.push(entry);
            }
        }
        for entry in &entries {
            for row in self.omitted()?.get(&entry.key).into_iter().flatten() {
                let left = omitted.entry(entry.key).or_default();
                if entry
                    .rows
                    .iter()
                    .chain(&*left)
                    .all(|other| !is_same(other.mv, row.mv))
                {
                    left.push(*row);
                }
            }
        }
        omitted.retain(|_, rows| !rows.is_empty());
        let format = self.file.format();
        let note = note(format, &omitted)?;
        let mut out = BufWriter::with_capacity(BUFFER_BYTES, out);
        match format {
            Format::Db(_) => {
                let out = Noted {
                    out: &mut out,
                    note,
                };
                write_entries(out, format, &mut entries)?;
            }
            Format::Ybb { .. } => {
                write_entries(&mut out, format, &mut entries)?;
                out.write_all(&note)?;
            }
        }
        out.flush()?;
        Ok(entries.len() as u64)
    }

    /// `start` から条件に合う手をたどって着く局面と、その条件に合う手。
    ///
    /// [`Cutter`] は値の無い手を 0 として比べる。値のある手より後にするため、値の無い手の混じる局面が見つかれば、
    /// いちばん低い値を重ねてやり直す。
    async fn reached(
        &self,
        layer: &Layer,
        start: &Board,
        conditions: Conditions,
        pause: impl AsyncFn(u64) -> Result<()>,
    ) -> Result<Vec<Entry>> {
        let mut values = Cow::Borrowed(&self.values);
        // 値を重ねた局面の、元の手。
        let mut mixed: HashMap<Key, Vec<Row>> = HashMap::new();
        let mut most = 0;
        let key = start.key()?;
        loop {
            let overlay = Overlay::new(&self.file, layer, DRAW).with_values(&values);
            let mut cutter = Cutter::new(&overlay, &[key], conditions)?;
            loop {
                let stop = &mut |progress: Progress| {
                    most = most.max(progress.done);
                    ControlFlow::Break(())
                };
                match cutter.run(stop) {
                    Ok(()) => break,
                    Err(Error::Cancelled) => pause(most).await?,
                    Err(error) => return Err(error.into()),
                }
            }
            let mut entries = cutter.finish().entries;
            let known = mixed.len();
            if conditions.margins != [None, None] {
                for entry in &entries {
                    if !mixed.contains_key(&entry.key) && is_mixed(entry)? {
                        mixed.insert(entry.key, entry.rows.clone());
                    }
                }
            }
            if mixed.len() == known {
                let kept =
                    followed(&entries, start, conditions, async || pause(most).await).await?;
                for (entry, kept) in entries.iter_mut().zip(kept) {
                    if let Some(rows) = mixed.remove(&entry.key) {
                        entry.rows = rows;
                    }
                    let mut kept = kept.into_iter();
                    entry.rows.retain(|_| kept.next() == Some(true));
                }
                return Ok(entries);
            }
            let values = values.to_mut();
            for (key, rows) in &mixed {
                let value = |row: &Row| (if row.scored { row.value } else { i32::MIN }, row.scored);
                values.insert(*key, rows.iter().map(value).collect());
            }
        }
    }
}

/// [`followed`] が、進むのを区切る間隔 (広げた局面の数)。
const PAUSE_INTERVAL: usize = 1024;

/// `entries` の行ごとに、[`Cutter`] が先を広げた手か。[`Cutter`] の結果には、広げなかった手も残っている。
///
/// 点差の上限は手番で変わる。反転した向きで載っている局面の手番は、`start` から指し進めたときと逆なので、
/// たどり直して決める。
async fn followed(
    entries: &[Entry],
    start: &Board,
    conditions: Conditions,
    pause: impl AsyncFn() -> Result<()>,
) -> Result<Vec<Vec<bool>>> {
    let Conditions {
        margins: [black, white],
        max_plies,
        ..
    } = conditions;
    let mut position = Position::new();
    if black == white {
        let within = |entry| within(entry, black, &mut position);
        return entries.iter().map(within).collect();
    }
    let mut kept: Vec<_> = entries
        .iter()
        .map(|entry| vec![false; entry.rows.len()])
        .collect();
    let ids = (0..).zip(entries);
    let ids = ids.map(|(i, entry)| Ok((unified(&entry.key)?.0, i)));
    let ids: HashMap<Key, usize> = ids.collect::<Result<_>>()?;
    let mut seen = HashSet::new();
    let mut reached = vec![(unified(&start.key()?)?.0, start.turn)];
    let mut plies = 0;
    let mut expanded = 0;
    while !reached.is_empty() && max_plies.is_none_or(|max| plies <= max) {
        for (key, side) in std::mem::take(&mut reached) {
            let Some(&i) = ids.get(&key) else {
                continue;
            };
            if !seen.insert((i, side)) {
                continue;
            }
            let margin = if side == Color::Black { black } else { white };
            let board = entries[i].key.board()?;
            let rows = within(&entries[i], margin, &mut position)?;
            for ((row, kept), within) in entries[i].rows.iter().zip(&mut kept[i]).zip(rows) {
                *kept |= within;
                if within && row.mv.legal(&position).is_some() {
                    let next = board.play(row.mv).ok_or(BAD_REQUEST)?;
                    reached.push((unified(&next.key()?)?.0, !side));
                }
            }
            expanded += 1;
            if expanded % PAUSE_INTERVAL == 0 {
                pause().await?;
            }
        }
        plies += 1;
    }
    Ok(kept)
}

/// 行ごとに、最善の手からの点差が `margin` までの、指せる手か。`None` なら全部。`position` は、その局面にする。
fn within(entry: &Entry, margin: Option<u32>, position: &mut Position) -> Result<Vec<bool>> {
    entry.key.board()?.set_position(position)?;
    let Some(margin) = margin else {
        return Ok(vec![true; entry.rows.len()]);
    };
    let value = |row: &Row| {
        let legal = row.mv.legal(position).is_some();
        legal.then_some(i64::from(row.value))
    };
    let values: Vec<_> = entry.rows.iter().map(value).collect();
    let best = values.iter().flatten().max().copied().unwrap_or(0);
    let lowest = best - i64::from(margin);
    let is_near = |value: Option<i64>| value.is_some_and(|value| value >= lowest);
    Ok(values.into_iter().map(is_near).collect())
}

/// 指せる手に、値のある手と無い手があるか。
fn is_mixed(entry: &Entry) -> Result<bool> {
    if entry.rows.iter().all(|row| row.scored) {
        return Ok(false);
    }
    let position = entry.key.board()?.position()?;
    let legal = |row: &&Row| row.mv.legal(&position).is_some();
    let mut scored = entry.rows.iter().filter(legal).map(|row| row.scored);
    Ok(scored
        .next()
        .is_some_and(|first| scored.any(|other| other != first)))
}
