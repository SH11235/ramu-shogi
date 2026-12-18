//! ジョブのディレクトリに置くファイルの型と、置き換えの書き込み・寛容な読み込み。

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const SCHEMA: u32 = 1;

pub const REQUEST_FILE: &str = "request.json";
pub const LOCK_FILE: &str = "runner.lock";
pub const STATE_FILE: &str = "state.json";
pub const STATUS_FILE: &str = "status.json";
pub const STOP_FILE: &str = "stop";
pub const CONTROL_FILE: &str = "control.json";
pub const RESULT_FILE: &str = "result.json";
pub const SEEN_FILE: &str = "seen";
/// 停止の指示の読み書きを、アプリの窓どうしで順番にするための lock。
pub const CONTROL_LOCK_FILE: &str = "control.lock";
/// ジョブの開始と評価関数の変更を、アプリの窓どうしで順番にするための lock (`tools/` の直下)。
pub const START_LOCK_FILE: &str = "start.lock";
pub const STDOUT_LOG: &str = "stdout.log";
pub const STDERR_LOG: &str = "stderr.log";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Request {
    pub schema: u32,
    pub job_id: String,
    pub created_at: String,
    /// 作成した時の、機械が起動してからの経過 (ミリ秒)。起動の猶予を、時計合わせに左右されずに数える。
    #[serde(default)]
    pub created_mono_ms: Option<u64>,
    pub title: String,
    pub tool: RequestTool,
    pub argv: Vec<String>,
    pub cwd: String,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default)]
    pub values: serde_json::Map<String, Value>,
    #[serde(default)]
    pub plan: Value,
    #[serde(default)]
    pub resources: Resources,
    #[serde(default)]
    pub parent_job_id: Option<String>,
    /// 画面が `values` の USI オプションの引数の先頭に足した、登録済みのエンジンの保存済みのオプション
    /// (引数の id ごと、足した順)。もう一度実行で、利用者が書いた分と分けてこの分だけを外すのに使う。
    /// 記録していない (この欄ができる前の、または専用の画面から始めた) ジョブは `None`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_engine_options: Option<SavedEngineOptions>,
}

/// USI オプションの引数の id ごとの、先頭に足した `Name=Value` (番号つきなら `0:Name=Value`) の並び。
pub type SavedEngineOptions = BTreeMap<String, Vec<String>>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RequestTool {
    pub id: String,
    pub name: String,
    pub program: String,
    pub sha256: String,
    #[serde(default)]
    pub bundle_id: Option<String>,
    #[serde(default)]
    pub rshogi_commit: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Resources {
    #[serde(default)]
    pub writes: Vec<String>,
    /// 検証の結果の入力の一覧が途中で切られたときの、入力の引数が指す場所 (切られていなければ空)。
    #[serde(default)]
    pub read_roots: Vec<String>,
    #[serde(default)]
    pub nnue_ids: Vec<String>,
    #[serde(default)]
    pub engine_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunnerPhase {
    Starting,
    Running,
    Stopping,
    Finished,
}

/// 並びは進む向き。runner は大きい方へしか進めない。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StopMode {
    Graceful,
    Force,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogGenerations {
    #[serde(default)]
    pub stdout: u64,
    #[serde(default)]
    pub stderr: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunnerState {
    pub schema: u32,
    pub phase: RunnerPhase,
    pub runner_pid: u32,
    #[serde(default)]
    pub tool_pid: Option<u32>,
    #[serde(default)]
    pub tool_started_at: Option<String>,
    /// OS が返すプロセスの開始時刻そのもの。PID の使い回しを見分ける照合に使う
    /// (`tool_started_at` は秒に丸めた表示用)。
    #[serde(default)]
    pub tool_start_id: Option<String>,
    pub started_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub stop: Option<StopMode>,
    /// ログを回した回数。ログの読み出し位置の `generation` と同じ数え方。
    #[serde(default)]
    pub log_generations: LogGenerations,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Control {
    pub schema: u32,
    pub stop: StopMode,
    pub at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JobResult {
    pub schema: u32,
    /// `completed`・`stopped`・`failed`・`killed`
    pub outcome: String,
    #[serde(default)]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub signal: Option<i32>,
    #[serde(default)]
    pub tool_outcome: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub leftover_processes: Vec<u32>,
    #[serde(default)]
    pub artifacts: Vec<Value>,
    #[serde(default)]
    pub resumable: bool,
    #[serde(default)]
    pub started_at: Option<String>,
    pub finished_at: String,
}

/// 同じディレクトリの一時ファイルに書いてから rename する。
pub fn write_replace(path: &Path, bytes: &[u8], sync: bool) -> io::Result<()> {
    let file_name = path
        .file_name()
        .ok_or_else(|| io::Error::other("path has no file name"))?;
    // 同じプロセスの中の同時の書き込みが、同じ一時ファイルを取り合わないようにする。
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    let mut temp_name = file_name.to_os_string();
    temp_name.push(format!(
        ".tmp.{}.{}",
        std::process::id(),
        SERIAL.fetch_add(1, Ordering::Relaxed)
    ));
    let temp = path.with_file_name(temp_name);
    let written = (|| {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        if sync {
            file.sync_all()?;
        }
        Ok(())
    })();
    if let Err(error) = written.and_then(|()| rename_with_retry(&temp, path)) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    if sync {
        sync_parent(path);
    }
    Ok(())
}

pub fn write_json_replace<T: Serialize>(path: &Path, value: &T, sync: bool) -> io::Result<()> {
    let bytes = serde_json::to_vec_pretty(value).map_err(io::Error::other)?;
    write_replace(path, &bytes, sync)
}

// Windows では読む側が開いている間の置き換えが共有違反で失敗するので、短く待ってやり直す。
pub(crate) fn rename_with_retry(from: &Path, to: &Path) -> io::Result<()> {
    let attempts = if cfg!(windows) { 10 } else { 1 };
    let mut last = None;
    for attempt in 0..attempts {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(error) => last = Some(error),
        }
        if attempt + 1 < attempts {
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    Err(last.unwrap_or_else(|| io::Error::other("rename failed")))
}

fn sync_parent(path: &Path) {
    #[cfg(unix)]
    if let Some(parent) = path.parent()
        && let Ok(dir) = fs::File::open(parent)
    {
        let _ = dir.sync_all();
    }
    #[cfg(not(unix))]
    let _ = path;
}

/// 読めない・途中までしか無い・`schema` が合わない JSON は「まだ無い」として `None` を返す。
pub fn read_json<T: DeserializeOwned>(path: &Path) -> Option<T> {
    let value = read_json_value(path)?;
    serde_json::from_value(value).ok()
}

pub fn read_json_value(path: &Path) -> Option<Value> {
    let bytes = fs::read(path).ok()?;
    let value: Value = serde_json::from_slice(&bytes).ok()?;
    (value.get("schema")?.as_u64()? == u64::from(SCHEMA)).then_some(value)
}

pub fn job_file(job_dir: &Path, name: &str) -> PathBuf {
    job_dir.join(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ramu-tools-files-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn write_replace_overwrites_and_leaves_no_temp_file() {
        let dir = temp_dir("replace");
        let path = dir.join("state.json");
        write_replace(&path, b"one", false).unwrap();
        write_replace(&path, b"two", true).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"two");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unreadable_json_reads_as_absent() {
        let dir = temp_dir("read");
        let path = dir.join("control.json");
        assert_eq!(read_json::<Control>(&path), None);
        for text in [
            "",
            "{\"schema\":1,\"stop\":\"gra",
            "{\"schema\":2,\"stop\":\"force\",\"at\":\"x\"}",
        ] {
            fs::write(&path, text).unwrap();
            assert_eq!(read_json::<Control>(&path), None, "{text}");
        }
        fs::write(
            &path,
            "{\"schema\":1,\"stop\":\"force\",\"at\":\"x\",\"unknown\":true}",
        )
        .unwrap();
        assert_eq!(read_json::<Control>(&path).unwrap().stop, StopMode::Force);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn runner_state_writes_every_key() {
        let state = RunnerState {
            schema: SCHEMA,
            phase: RunnerPhase::Starting,
            runner_pid: 1,
            tool_pid: None,
            tool_started_at: None,
            tool_start_id: None,
            started_at: "a".into(),
            updated_at: "b".into(),
            stop: None,
            log_generations: LogGenerations::default(),
        };
        assert_eq!(
            serde_json::to_value(&state).unwrap(),
            serde_json::json!({
                "schema": 1, "phase": "starting", "runner_pid": 1, "tool_pid": null,
                "tool_started_at": null, "tool_start_id": null, "started_at": "a",
                "updated_at": "b", "stop": null, "log_generations": { "stdout": 0, "stderr": 0 },
            })
        );
        assert!(StopMode::Graceful < StopMode::Force);
    }
}
