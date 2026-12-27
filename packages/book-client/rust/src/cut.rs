//! 定跡の一部を切り出す。

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{BufWriter, Write};
use std::ops::ControlFlow;

use rshogi_book_file::book::{Entry, Row};
use rshogi_book_file::cut::{Conditions, Cutter};
use rshogi_book_file::error::{Error, Progress};
use rshogi_book_file::key::{BookMove, Key};
use rshogi_book_file::layer::{Layer, Overlay};
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::write_entries;

use crate::export::{BUFFER_BYTES, DRAW};
use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;
use crate::wire::{BookLine, CutRequest, Played, is_same};

impl<S: ReadAt> Reader<S> {
    /// 起点までの道と、起点から条件に合う手をたどった先を `out` に書く。起点が定跡に無ければ、何も書かない。
    ///
    /// 足した手と、`request.through` の手は、条件に合わなくても先をたどる。落とすと、足した続きが
    /// 知らないうちに消える。
    /// 書く局面には、先をたどらなかった手も値つきで全部残す。落とすと、後で手を足して値を伝え直したときに、
    /// 手前の値が元の定跡で足したときと違ってしまう。
    /// 道の局面のうち定跡に無いものは入れない。手の無い局面として書くと、そこへ進む手の値が変わる。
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
        let key = played.boards[start].key()?;
        let through = &request.through;
        let mut entries = self
            .reached(layer, &key, conditions, through, pause)
            .await?;
        if entries.is_empty() {
            return Ok(0);
        }
        let overlay = Overlay::new(&self.file, layer, DRAW).with_values(&self.values);
        let mut keys: HashSet<_> = entries.iter().map(|entry| entry.key).collect();
        for board in &played.boards[..start] {
            let Some(found) = overlay.find_either(&board.key()?)? else {
                continue;
            };
            // たどって着いた局面と同じく、定跡に書かれた向きにそろえる。
            let entry = if found.flipped {
                found.entry.flipped()?
            } else {
                found.entry
            };
            if keys.insert(entry.key) {
                entries.push(entry);
            }
        }
        let out = BufWriter::with_capacity(BUFFER_BYTES, out);
        write_entries(out, self.file.format(), &mut entries)?.flush()?;
        Ok(entries.len() as u64)
    }

    /// `start` から条件に合う手をたどって着く局面。
    ///
    /// [`Cutter`] は値だけで手を選び、値の無い手を 0 として比べる。足した手と値の無い手のある局面には、
    /// [`weights`] の値を重ねてたどる。値の無い手の混じる局面は、着くまで分からないので、見つかればやり直す。
    async fn reached(
        &self,
        layer: &Layer,
        start: &Key,
        conditions: Conditions,
        through: &[BookLine],
        pause: impl AsyncFn(u64) -> Result<()>,
    ) -> Result<Vec<Entry>> {
        let mut values = Cow::Borrowed(&self.values);
        // 値を重ねた局面の、元の手。
        let mut weighed: HashMap<Key, Vec<Row>> = HashMap::new();
        let is_bounded = conditions.margins != [None, None];
        if is_bounded {
            for (entry, weights) in self.with_followed_moves(layer, through)? {
                values.to_mut().insert(entry.key, weights);
                weighed.insert(entry.key, entry.rows);
            }
        }
        let mut most = 0;
        loop {
            let overlay = Overlay::new(&self.file, layer, DRAW).with_values(&values);
            let mut cutter = Cutter::new(&overlay, &[*start], conditions)?;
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
            let mut mixed = Vec::new();
            if is_bounded {
                for entry in &entries {
                    if !weighed.contains_key(&entry.key) && is_mixed(entry)? {
                        mixed.push((entry.key, weights(entry, |_| false)?));
                        weighed.insert(entry.key, entry.rows.clone());
                    }
                }
            }
            if mixed.is_empty() {
                for entry in &mut entries {
                    if let Some(rows) = weighed.remove(&entry.key) {
                        entry.rows = rows;
                    }
                }
                return Ok(entries);
            }
            values.to_mut().extend(mixed);
        }
    }

    /// 元の定跡に無い手を足した局面と、`through` の途中の局面の、[`weights`]。
    fn with_followed_moves(
        &self,
        layer: &Layer,
        through: &[BookLine],
    ) -> Result<Vec<(Entry, Weights)>> {
        let overlay = Overlay::new(&self.file, layer, DRAW).with_values(&self.values);
        let mut keys: HashSet<Key> = layer.iter().map(|(key, _)| *key).collect();
        let mut passed = HashSet::new();
        for line in through {
            let played = Played::new(line)?;
            for (board, mv) in played.boards.iter().zip(&played.moves) {
                let key = board.key()?;
                passed.insert((key, *mv));
                passed.insert((key.flipped()?, mv.flipped()));
                keys.insert(key);
            }
        }
        let mut found = Vec::new();
        for key in keys {
            let Some(at) = overlay.find_either(&key)? else {
                continue;
            };
            // 値は、定跡に書かれた向きの局面に重ねる。
            let entry = if at.flipped {
                at.entry.flipped()?
            } else {
                at.entry
            };
            let original = self.file.find_either(&entry.key)?;
            let original = original.map_or(Vec::new(), |found| found.entry.rows);
            let is_followed = |mv: BookMove| {
                passed.contains(&(entry.key, mv)) || !original.iter().any(|row| is_same(row.mv, mv))
            };
            if entry.rows.iter().any(|row| is_followed(row.mv)) {
                let weights = weights(&entry, is_followed)?;
                found.push((entry, weights));
            }
        }
        Ok(found)
    }
}

/// 先をたどる手を選ぶときだけ使う、手ごとの値と、値があるか。
type Weights = Vec<(i32, bool)>;

/// `is_followed` の手は、選んだ条件によらず先が残るように、最善の手と並べる。値の無い手は、ある手より後にする。
fn weights(entry: &Entry, is_followed: impl Fn(BookMove) -> bool) -> Result<Weights> {
    let position = entry.key.board()?.position()?;
    let scored = entry.rows.iter().filter(|row| row.scored);
    let legal = scored.filter(|row| row.mv.legal(&position).is_some());
    let best = legal.map(|row| row.value).max().unwrap_or(i32::MIN);
    let weight = |row: &Row| match row {
        row if is_followed(row.mv) => best,
        row if row.scored => row.value,
        _ => i32::MIN,
    };
    Ok(entry
        .rows
        .iter()
        .map(|row| (weight(row), row.scored))
        .collect())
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
