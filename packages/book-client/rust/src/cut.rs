//! 定跡の一部を切り出す。

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{BufWriter, Write};
use std::ops::ControlFlow;

use rshogi_book_file::book::{Entry, Row};
use rshogi_book_file::cut::{Conditions, Cutter};
use rshogi_book_file::error::{Error, Progress};
use rshogi_book_file::key::Key;
use rshogi_book_file::layer::{Layer, Overlay};
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::write_entries;

use crate::export::{BUFFER_BYTES, DRAW};
use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;
use crate::wire::{CutRequest, Played};

impl<S: ReadAt> Reader<S> {
    /// 起点までの道と、起点から条件に合う手をたどった先を `out` に書く。起点が定跡に無ければ、何も書かない。
    ///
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
        let mut entries = self.reached(layer, &key, conditions, pause).await?;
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
    /// [`Cutter`] は値の無い手を 0 として比べる。値のある手より後にするため、値の無い手の混じる局面が見つかれば、
    /// いちばん低い値を重ねてやり直す。
    async fn reached(
        &self,
        layer: &Layer,
        start: &Key,
        conditions: Conditions,
        pause: impl AsyncFn(u64) -> Result<()>,
    ) -> Result<Vec<Entry>> {
        let mut values = Cow::Borrowed(&self.values);
        // 値を重ねた局面の、元の手。
        let mut mixed: HashMap<Key, Vec<Row>> = HashMap::new();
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
            let known = mixed.len();
            if conditions.margins != [None, None] {
                for entry in &entries {
                    if !mixed.contains_key(&entry.key) && is_mixed(entry)? {
                        mixed.insert(entry.key, entry.rows.clone());
                    }
                }
            }
            if mixed.len() == known {
                for entry in &mut entries {
                    if let Some(rows) = mixed.remove(&entry.key) {
                        entry.rows = rows;
                    }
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
