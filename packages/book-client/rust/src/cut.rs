//! 定跡の一部を切り出す。

use std::collections::HashSet;
use std::io::{self, Write};
use std::ops::ControlFlow;

use rshogi_book_file::book::{Entry, Format};
use rshogi_book_file::cut::{Conditions, Cutter};
use rshogi_book_file::layer::Overlay;
use rshogi_book_file::source::ReadAt;
use rshogi_book_file::write::write_entries;

use crate::export::BUFFER_BYTES;
use crate::failure::{BAD_REQUEST, Code, Result};
use crate::reader::Reader;
use crate::wire::{CutRequest, CutSize, Played};

/// 書いた量を数える。
pub(crate) struct Counted<W> {
    inner: W,
    pub bytes: u64,
}

impl<W> Counted<W> {
    pub fn new(inner: W) -> Self {
        Self { inner, bytes: 0 }
    }
}

impl<W: Write> Write for Counted<W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let written = self.inner.write(bytes)?;
        self.bytes += written as u64;
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

impl<S: ReadAt> Reader<S> {
    /// 起点までの道と、起点から条件に合う手をたどった先を `out` に書く。
    ///
    /// 道の局面のうち定跡に無いものは入れない。手の無い局面として書くと、そこへ進む手の値が変わる。
    pub fn cut(
        &self,
        request: &CutRequest,
        max_positions: u32,
        out: Option<&mut dyn Write>,
    ) -> Result<CutSize> {
        let played = Played::new(&request.line)?;
        let start = played.index(request.ply).ok_or(BAD_REQUEST)?;
        let limit = max_positions as usize;
        let conditions = Conditions {
            margins: [request.margins.sente, request.margins.gote],
            max_plies: request.max_plies,
            max_positions: Some(limit.saturating_add(1)),
        };
        // 伝え直した値が無ければ、途中の手の値は 0 のままで、1 位と見分けられない。
        let layer = if self.values.is_empty() {
            &self.added.filled(&self.file)?
        } else {
            &self.added.layer
        };
        let overlay = Overlay::new(&self.file, layer, 0).with_values(&self.values);
        let mut cutter = Cutter::new(&overlay, &[played.boards[start].key()?], conditions)?;
        cutter.run(&mut |_| ControlFlow::Continue(()))?;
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
        if entries.len() > limit {
            return Err(Code::TooLarge.into());
        }
        let format = self.file.format();
        let bytes = match out {
            Some(out) => write(out, format, &mut entries)?,
            None => write(io::sink(), format, &mut entries)?,
        };
        let positions = entries.len() as u64;
        Ok(CutSize { positions, bytes })
    }
}

fn write(out: impl Write, format: Format, entries: &mut [Entry]) -> Result<u64> {
    let mut counted = Counted::new(out);
    let buffered = io::BufWriter::with_capacity(BUFFER_BYTES, &mut counted);
    write_entries(buffered, format, entries)?.flush()?;
    Ok(counted.bytes)
}
