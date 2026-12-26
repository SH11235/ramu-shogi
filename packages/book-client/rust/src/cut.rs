//! 定跡の一部を切り出す。

use std::collections::HashSet;
use std::io::{BufWriter, Write};
use std::ops::ControlFlow;

use rshogi_book_file::cut::{Conditions, Cutter};
use rshogi_book_file::error::{Error, Progress};
use rshogi_book_file::layer::Overlay;
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::write_entries;

use crate::export::{BUFFER_BYTES, DRAW};
use crate::failure::{BAD_REQUEST, Result};
use crate::reader::Reader;
use crate::wire::{CutRequest, Played};

impl<S: ReadAt> Reader<S> {
    /// 起点までの道と、起点から条件に合う手をたどった先を `out` に書く。
    ///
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
        // 伝え直した値が無ければ、途中の手の値は 0 のままで、1 位と見分けられない。
        let layer = if self.values.is_empty() {
            &self.added.filled(&self.file)?
        } else {
            &self.added.layer
        };
        let overlay = Overlay::new(&self.file, layer, DRAW).with_values(&self.values);
        let mut cutter = Cutter::new(&overlay, &[played.boards[start].key()?], conditions)?;
        loop {
            let mut found = 0;
            let stop = &mut |progress: Progress| {
                found = progress.done;
                ControlFlow::Break(())
            };
            match cutter.run(stop) {
                Ok(()) => break,
                Err(Error::Cancelled) => pause(found).await?,
                Err(error) => return Err(error.into()),
            }
        }
        let mut entries = cutter.finish().entries;
        let mut keys: HashSet<_> = entries.iter().map(|entry| entry.key).collect();
        for board in &played.boards[..start] {
            let Some(found) = overlay.find_either(&board.key()?)? else {
                continue;
            };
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
}
