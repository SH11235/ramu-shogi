//! 定跡ファイルを引く・探す・切り出す・合流して書き出す計算の、ブラウザ向けの口。
//!
//! 中身は [`ReadAt`](rshogi_book_file::source::ReadAt) の上で動き、[`bindings`] だけが JavaScript を知る。
//! 評価値は、外へ渡すときと受け取るときだけ、プラスが先手良しの向きにする。

pub mod added;
pub mod bindings;
pub mod cut;
pub mod export;
pub mod failure;
mod omitted;
pub mod placed;
pub mod propagated;
pub mod reader;
pub mod route;
pub mod similar;
pub mod walk;
pub mod wire;
