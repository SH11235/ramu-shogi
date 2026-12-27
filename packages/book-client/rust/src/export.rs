//! 足した手を合流し、評価値を伝え直した定跡を書き出す。

use std::io::{self, Write};
use std::ops::ControlFlow;

use rshogi_book_file::book::{Format, Layout};
use rshogi_book_file::error::{Error, Phase, Progress};
use rshogi_book_file::merge::{
    Estimate, Method, Outcome, Sample, Summary, estimate, merge, partial_limit,
};
use rshogi_book_file::source::ReadAt;
use serde::Serialize;

use crate::failure::{Code, Result};
use crate::omitted::{Without, note};
use crate::reader::Reader;

/// 千日手の評価値。
pub(crate) const DRAW: i32 = 0;
/// 書き込み先へ 1 度に渡す大きさ。
pub(crate) const BUFFER_BYTES: usize = 4 << 20;
/// 1 度に確保を試す大きさ。
const RESERVED_BYTES: u64 = 256 << 20;
/// 見積もりのために、影響する所だけを実際に解いてみる範囲の上限。
const TRIED_POSITIONS: usize = 4_000;
/// `.ybb` の 1 局面の、手を除いたバイト数。
pub(crate) const YBB_POSITION_BYTES: u64 = 44;

/// 書き出しで解く範囲。
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Partial,
    Full,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cost {
    pub method: Scope,
    pub positions: u64,
    pub memory_bytes: u64,
    pub bytes: u64,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Exported {
    pub method: Scope,
    pub positions: u64,
    pub moves: u64,
    pub changed_values: u64,
    pub changed_moves: u64,
    /// 値が書かれていないので、0 として計算した手の数。
    pub unscored: u64,
}

/// 画面に出す段。
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Stage {
    Read,
    Link,
    Solve,
    Save,
}

impl Stage {
    pub fn name(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Link => "link",
            Self::Solve => "solve",
            Self::Save => "save",
        }
    }
}

impl From<Phase> for Stage {
    fn from(phase: Phase) -> Self {
        match phase {
            Phase::Link | Phase::Parents => Self::Link,
            Phase::Solve => Self::Solve,
            Phase::Write => Self::Save,
            _ => Self::Read,
        }
    }
}

/// 段と、進んだ量・全体の量を受け取り、続けるかを返す。全体の量が分からなければ 0。
pub type OnProgress<'a> = dyn FnMut(Stage, u64, u64) -> ControlFlow<()> + 'a;

impl<S: ReadAt> Reader<S> {
    fn method(&self, scope: Scope) -> Method {
        match scope {
            Scope::Full => Method::Full,
            Scope::Partial => Method::Partial {
                limit: partial_limit(&self.file),
            },
        }
    }

    /// `full` なら、影響する所だけでは解けないと分かった後の、全体を解く見積もり。
    pub fn estimate_export(&self, full: bool) -> Result<Cost> {
        let layer = &self.added.layer;
        let checked = self.checked()?;
        let mut scope = if !full && !layer.is_empty() && checked.propagated {
            Scope::Partial
        } else {
            Scope::Full
        };
        let go_on = &mut |_| ControlFlow::Continue(());
        let mut tried = None;
        if scope == Scope::Partial {
            // 少し足しただけなら、範囲の上限まで解く見込みは実際の何十倍にもなるので、解いて確かめる。
            match self.solved(TRIED_POSITIONS)? {
                Ok(Outcome::Done(preview)) => tried = Some(preview.solved.max(1)),
                Err(Error::NotPropagated(_)) => scope = Scope::Full,
                Err(error @ Error::Io(_)) => return Err(error.into()),
                // ほかの失敗は、書き出すときに伝える。
                Ok(Outcome::TooWide) | Err(_) => {}
            }
        }
        let method = tried.map_or_else(|| self.method(scope), |limit| Method::Partial { limit });
        let sample = Sample {
            rows: checked.rows,
            inside: checked.inside,
            ..Sample::default()
        };
        let cost = estimate(&self.file, layer, DRAW, method, sample, go_on)?;
        // 書かれていない手を書き足した定跡も、別に持ち越す。
        let books = if self.omitted()?.is_empty() { 1 } else { 2 };
        let cache_bytes = books * u64::from(self.cache_bytes);
        Ok(Cost {
            method: scope,
            positions: cost.positions,
            memory_bytes: cost.memory_bytes + cache_bytes + BUFFER_BYTES as u64,
            bytes: self.exported_bytes(&cost)?,
        })
    }

    fn exported_bytes(&self, cost: &Estimate) -> Result<u64> {
        Ok(match (self.file.format(), self.file.layout()) {
            (format @ Format::Ybb { .. }, Layout::Ybb(layout)) => {
                let head = layout.rows_start - layout.positions * YBB_POSITION_BYTES;
                let note = note(format, self.omitted()?)?.len() as u64;
                head + cost.positions * YBB_POSITION_BYTES + cost.rows * layout.row_bytes + note
            }
            _ => self.file.size() + self.added.layer.write_db(Vec::new())?.len() as u64,
        })
    }

    /// 足した手を合流して `out` に書く。影響する所だけでは解けないと分かれば、書き始める前に `None` を返す。
    pub fn export(
        &self,
        scope: Scope,
        out: impl Write,
        on_progress: &mut OnProgress<'_>,
    ) -> Result<Option<Exported>> {
        let out = io::BufWriter::with_capacity(BUFFER_BYTES, out);
        let mut reached = Stage::Read;
        // 影響する所だけを解くときは、解いては範囲を広げるので、段が前に戻る。
        let observer = &mut |Progress { phase, done, total }| {
            let stage = Stage::from(phase);
            if stage < reached {
                return on_progress(reached, 0, 0);
            }
            reached = stage;
            on_progress(stage, done, total)
        };
        let method = self.method(scope);
        let layer = &self.added.layer;
        let completed = self.completed(layer)?;
        let (merged, mut out) = match &completed {
            Some(completed) => {
                let mut out = Without::new(out, completed, self.file.format())?;
                let merged = merge(&completed.book, layer, DRAW, method, &mut out, observer);
                (merged, out.finish()?)
            }
            None => {
                let mut out = out;
                let merged = merge(&self.file, layer, DRAW, method, &mut out, observer);
                (merged, out)
            }
        };
        let summary = match merged {
            Ok(Outcome::Done(summary)) => summary,
            Ok(Outcome::TooWide) | Err(Error::NotPropagated(_)) => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        out.flush()?;
        let hidden = completed.map_or(0, |completed| completed.hidden());
        let Summary {
            positions,
            rows: moves,
            changed_values,
            changed_moves,
            unscored,
            ..
        } = summary;
        Ok(Some(Exported {
            method: scope,
            positions,
            moves: moves - hidden,
            changed_values,
            changed_moves,
            unscored,
        }))
    }
}

/// `bytes` を確保できるかを試して返す。確保した分は、後の計算がそのまま使える。
pub fn reserve(bytes: u64) -> Result<()> {
    let mut parts: Vec<Vec<u8>> = Vec::new();
    let mut rest = bytes;
    while rest > 0 {
        let size = rest.min(RESERVED_BYTES);
        let mut part = Vec::new();
        part.try_reserve_exact(size as usize)
            .map_err(|_| Code::TooLittleMemory)?;
        // 使わない確保が最適化で消えると、足りなくても気付けない。
        parts.push(std::hint::black_box(part));
        rest -= size;
    }
    Ok(())
}
