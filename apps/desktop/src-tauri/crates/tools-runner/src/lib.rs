//! ツールのジョブ 1 件ごとのディレクトリ (`request.json`・`state.json`・`result.json` など) の形と、
//! それを書く runner、読んで状態を決める判定。Tauri には依存しない。

pub mod argv;
pub mod describe;
pub mod files;
pub mod joblog;
pub mod judge;
pub mod launch;
pub mod lock;
pub mod process;
pub mod runner;
pub mod time;
