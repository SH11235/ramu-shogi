use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::ExitStatus;
use std::sync::{Arc, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Mutex, watch};
use uuid::Uuid;

use crate::command_error::{CommandError, ErrorCode};

// ── USI Option Definition ──────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum UsiOptionDef {
    Check {
        name: String,
        default: bool,
    },
    Spin {
        name: String,
        default: i64,
        min: i64,
        max: i64,
    },
    Combo {
        name: String,
        default: String,
        vars: Vec<String>,
    },
    String {
        name: String,
        default: String,
    },
    Filename {
        name: String,
        default: String,
    },
    Button {
        name: String,
    },
}

// ── Probe Result ───────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
pub struct ProbeResult {
    pub name: String,
    pub author: String,
    pub options: Vec<UsiOptionDef>,
}

// ── Engine Event (USI → JSON) ──────────────────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum UsiEngineEvent {
    #[serde(rename = "info")]
    Info {
        depth: Option<u32>,
        seldepth: Option<u32>,
        nodes: Option<u64>,
        nps: Option<u64>,
        #[serde(rename = "timeMs")]
        time_ms: Option<u64>,
        #[serde(rename = "scoreCp")]
        score_cp: Option<i32>,
        #[serde(rename = "scoreMate")]
        score_mate: Option<i32>,
        multipv: Option<usize>,
        pv: Option<Vec<String>>,
        hashfull: Option<u32>,
        #[serde(rename = "currMove", skip_serializing_if = "Option::is_none")]
        curr_move: Option<String>,
        #[serde(rename = "currMoveNumber", skip_serializing_if = "Option::is_none")]
        curr_move_number: Option<usize>,
    },
    #[serde(rename = "bestmove")]
    BestMove {
        #[serde(rename = "move")]
        mv: String,
        ponder: Option<String>,
    },
    #[serde(rename = "error")]
    Error {
        message: String,
        /// 画面が表示言語の文を引くためのコード (engine-client の `EngineErrorCode`)。
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<&'static str>,
    },
}

const ENGINE_PROCESS_EXITED: &str = "ENGINE_PROCESS_EXITED";

fn process_exited() -> CommandError {
    CommandError::coded(
        ErrorCode::ProcessExited,
        "Engine process exited unexpectedly",
    )
}

fn usi_timeout() -> CommandError {
    CommandError::coded(ErrorCode::UsiTimeout, "Engine did not answer usiok in time")
}

fn session_not_found() -> CommandError {
    CommandError::coded(ErrorCode::SessionNotFound, "Engine session not found")
}

// ── Parsers ────────────────────────────────────────────────────────

/// Parse "id name ..." line. Returns the name string.
pub fn parse_id_name(line: &str) -> Option<String> {
    let rest = line.strip_prefix("id name ")?;
    let name = rest.trim();
    if name.is_empty() {
        return None;
    }
    Some(name.to_string())
}

/// Parse "id author ..." line. Returns the author string.
pub fn parse_id_author(line: &str) -> Option<String> {
    let rest = line.strip_prefix("id author ")?;
    let author = rest.trim();
    if author.is_empty() {
        return None;
    }
    Some(author.to_string())
}

/// Parse "option name ... type ..." line.
pub fn parse_option(line: &str) -> Option<UsiOptionDef> {
    let rest = line.strip_prefix("option name ")?;

    // Find "type " to split name and the rest
    let type_idx = rest.find(" type ")?;
    let name = rest[..type_idx].trim().to_string();
    let after_name = &rest[type_idx + 6..]; // skip " type "

    // Split into type keyword and remaining tokens
    let mut parts = after_name.splitn(2, ' ');
    let type_str = parts.next()?;
    let remainder = parts.next().unwrap_or("");

    match type_str {
        "check" => {
            let default = parse_kv_bool(remainder, "default").unwrap_or(false);
            Some(UsiOptionDef::Check { name, default })
        }
        "spin" => {
            let default = parse_kv_i64(remainder, "default").unwrap_or(0);
            let min = parse_kv_i64(remainder, "min").unwrap_or(i64::MIN);
            let max = parse_kv_i64(remainder, "max").unwrap_or(i64::MAX);
            Some(UsiOptionDef::Spin {
                name,
                default,
                min,
                max,
            })
        }
        "combo" => {
            let default = parse_kv_default_str(remainder).unwrap_or_default();
            let vars = parse_combo_vars(remainder);
            Some(UsiOptionDef::Combo {
                name,
                default,
                vars,
            })
        }
        "string" => {
            let default = parse_kv_default_str(remainder).unwrap_or_default();
            Some(UsiOptionDef::String { name, default })
        }
        "filename" => {
            let default = parse_kv_default_str(remainder).unwrap_or_default();
            Some(UsiOptionDef::Filename { name, default })
        }
        "button" => Some(UsiOptionDef::Button { name }),
        _ => None,
    }
}

/// Parse "info ..." line into UsiEngineEvent::Info.
pub fn parse_info(line: &str) -> Option<UsiEngineEvent> {
    let rest = line.strip_prefix("info ")?;
    let tokens: Vec<&str> = rest.split_whitespace().collect();

    let mut depth = None;
    let mut seldepth = None;
    let mut nodes = None;
    let mut nps = None;
    let mut time_ms = None;
    let mut score_cp = None;
    let mut score_mate = None;
    let mut multipv = None;
    let mut pv = None;
    let mut hashfull = None;
    let mut curr_move = None;
    let mut curr_move_number = None;

    let mut i = 0;
    while i < tokens.len() {
        match tokens[i] {
            "depth" => {
                i += 1;
                depth = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "seldepth" => {
                i += 1;
                seldepth = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "nodes" => {
                i += 1;
                nodes = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "nps" => {
                i += 1;
                nps = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "time" => {
                i += 1;
                time_ms = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "hashfull" => {
                i += 1;
                hashfull = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "multipv" => {
                i += 1;
                multipv = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "currmove" => {
                i += 1;
                curr_move = tokens.get(i).map(|v| (*v).to_string());
            }
            "currmovenumber" => {
                i += 1;
                curr_move_number = tokens.get(i).and_then(|v| v.parse().ok());
            }
            "score" => {
                i += 1;
                if let Some(&kind) = tokens.get(i) {
                    i += 1;
                    match kind {
                        "cp" => score_cp = tokens.get(i).and_then(|v| v.parse().ok()),
                        "mate" => score_mate = tokens.get(i).and_then(|v| v.parse().ok()),
                        _ => {
                            i -= 1; // rewind if unknown score kind
                        }
                    }
                }
            }
            "pv" => {
                // pv is always last, collect remaining tokens
                let moves: Vec<String> = tokens[i + 1..].iter().map(|s| (*s).to_string()).collect();
                if !moves.is_empty() {
                    pv = Some(moves);
                }
                break;
            }
            "string" => {
                // "info string ..." — skip, not structured
                break;
            }
            _ => {}
        }
        i += 1;
    }

    Some(UsiEngineEvent::Info {
        depth,
        seldepth,
        nodes,
        nps,
        time_ms,
        score_cp,
        score_mate,
        multipv,
        pv,
        hashfull,
        curr_move,
        curr_move_number,
    })
}

/// Parse "bestmove ..." line into UsiEngineEvent::BestMove.
pub fn parse_bestmove(line: &str) -> Option<UsiEngineEvent> {
    let rest = line.strip_prefix("bestmove ")?;
    let mut tokens = rest.split_whitespace();
    let mv = tokens.next()?.to_string();

    let ponder = if tokens.next() == Some("ponder") {
        tokens.next().map(|s| s.to_string())
    } else {
        None
    };

    Some(UsiEngineEvent::BestMove { mv, ponder })
}

/// Dispatch a single USI output line to the appropriate parser.
/// Returns None for lines that don't produce events (usiok, readyok, id, option, etc.)
pub fn parse_engine_line(line: &str) -> Option<UsiEngineEvent> {
    let line = line.trim();
    if line.starts_with("info ") {
        parse_info(line)
    } else if line.starts_with("bestmove ") {
        parse_bestmove(line)
    } else {
        None
    }
}

// ── Session Management ─────────────────────────────────────────────

const USI_TIMEOUT_SECS: u64 = 10;
const READY_TIMEOUT_SECS: u64 = 30;
// quit の後、置換表の解放などで終了に時間のかかるエンジンを待つ上限。
const QUIT_GRACE: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EngineStatus {
    Ready,
    Searching,
}

#[derive(Clone, Serialize)]
pub struct EngineRecordInfo {
    sha256: String,
    #[serde(rename = "evalSha256")]
    eval_sha256: String,
    name: String,
    version: String,
    defaults: HashMap<String, String>,
    options: HashMap<String, String>,
}

#[derive(Clone)]
struct EngineRecordSource {
    path: PathBuf,
    name: String,
    ranges: HashMap<String, (i64, i64)>,
    defaults: HashMap<String, String>,
    options: HashMap<String, String>,
}

impl EngineRecordSource {
    fn eval_path(&self) -> Result<PathBuf, CommandError> {
        let unresolved =
            || CommandError::coded(ErrorCode::EvalFileUnresolved, "Eval file is unresolved");
        if !self.defaults.contains_key("EvalFile") {
            return Err(unresolved());
        }
        let setting = |key: &str| self.options.get(key).or_else(|| self.defaults.get(key));
        let file = setting("EvalFile")
            .filter(|value| !value.is_empty() && value.as_str() != "<empty>")
            .ok_or_else(unresolved)?;
        let file = Path::new(file);
        if file.is_absolute() {
            return Ok(file.to_owned());
        }
        if self.options.contains_key("EvalDir") && !self.defaults.contains_key("EvalDir") {
            return Err(CommandError::coded(
                ErrorCode::EvalDirUnresolved,
                "Eval directory is unresolved",
            ));
        }
        let cwd = std::env::current_dir().map_err(|err| err.to_string())?;
        let engine = self.path.parent().ok_or_else(|| {
            CommandError::coded(
                ErrorCode::EngineDirUnresolved,
                "Engine directory is unresolved",
            )
        })?;
        let eval_dir = setting("EvalDir").filter(|value| value.as_str() != "<empty>");
        let mut matches = std::collections::HashSet::new();
        for base in [cwd.join(engine), cwd] {
            let mut candidates = vec![base.join(file)];
            if let Some(dir) = eval_dir {
                candidates.push(base.join(dir).join(file));
            }
            for candidate in candidates {
                match candidate.metadata() {
                    Ok(meta) if meta.is_file() => {
                        matches.insert(candidate.canonicalize().map_err(|err| err.to_string())?);
                    }
                    Ok(_) => {}
                    Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                    Err(err) => return Err(err.to_string().into()),
                }
            }
        }
        if matches.len() == 1 {
            return Ok(matches.into_iter().next().unwrap());
        }
        Err(CommandError::coded(
            ErrorCode::EvalFileAmbiguous,
            "Eval file is ambiguous",
        ))
    }
}

#[derive(Clone, PartialEq, Eq)]
struct FileStamp {
    path: PathBuf,
    modified: SystemTime,
    size: u64,
}

impl FileStamp {
    async fn read(path: &Path) -> Result<Self, CommandError> {
        if !path.is_absolute() {
            return Err(CommandError::coded(
                ErrorCode::LoadedPathUnresolved,
                "Loaded file path is not absolute",
            ));
        }
        let path = tokio::fs::canonicalize(path)
            .await
            .map_err(|err| err.to_string())?;
        let metadata = tokio::fs::metadata(&path)
            .await
            .map_err(|err| err.to_string())?;
        Ok(Self {
            path,
            modified: metadata.modified().map_err(|err| err.to_string())?,
            size: metadata.len(),
        })
    }

    async fn verify(&self, path: &Path) -> Result<(), CommandError> {
        if self != &Self::read(path).await? {
            return Err(CommandError::coded(
                ErrorCode::FileChangedAfterStart,
                "File changed after the engine started",
            ));
        }
        Ok(())
    }
}

struct UsiEngineSession {
    record_source: EngineRecordSource,
    executable_stamp: Result<FileStamp, CommandError>,
    eval_stamp: Result<FileStamp, CommandError>,
    registration_id: String,
    stdin: Arc<Mutex<tokio::process::ChildStdin>>,
    stdout_task: tauri::async_runtime::JoinHandle<()>,
    status: Arc<std::sync::Mutex<EngineStatus>>,
    child: tokio::process::Child,
}

/// `sessions` は全セッション共通なので、握っている間にエンジンとの入出力や終了を待たない。
pub struct UsiEngineManager {
    hashes: Mutex<HashMap<PathBuf, (SystemTime, u64, String)>>,
    sessions: Arc<Mutex<HashMap<String, UsiEngineSession>>>,
    /// map から取り除いたあと、まだ終了を待っているセッションの数。
    shutting_down: Arc<watch::Sender<usize>>,
    quit_grace: Duration,
}

impl Default for UsiEngineManager {
    fn default() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            hashes: Mutex::default(),
            shutting_down: Arc::new(watch::Sender::new(0)),
            quit_grace: QUIT_GRACE,
        }
    }
}

fn lock_status(status: &std::sync::Mutex<EngineStatus>) -> MutexGuard<'_, EngineStatus> {
    status.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Input parameters for the go command.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchParamsInput {
    pub max_depth: Option<u32>,
    pub nodes: Option<u64>,
    pub btime_ms: Option<u64>,
    pub wtime_ms: Option<u64>,
    pub byoyomi_ms: Option<u64>,
    pub binc_ms: Option<u64>,
    pub winc_ms: Option<u64>,
    pub movetime_ms: Option<u64>,
    pub infinite: Option<bool>,
}

fn build_go_command(params: &SearchParamsInput) -> String {
    let mut cmd = "go".to_string();
    if params.infinite == Some(true) {
        cmd.push_str(" infinite");
        return cmd;
    }
    if let Some(depth) = params.max_depth {
        cmd.push_str(&format!(" depth {depth}"));
    }
    if let Some(nodes) = params.nodes {
        cmd.push_str(&format!(" nodes {nodes}"));
    }
    if let Some(btime) = params.btime_ms {
        cmd.push_str(&format!(" btime {btime}"));
    }
    if let Some(wtime) = params.wtime_ms {
        cmd.push_str(&format!(" wtime {wtime}"));
    }
    if let Some(byoyomi) = params.byoyomi_ms {
        cmd.push_str(&format!(" byoyomi {byoyomi}"));
    }
    if let Some(binc) = params.binc_ms {
        cmd.push_str(&format!(" binc {binc}"));
    }
    if let Some(winc) = params.winc_ms {
        cmd.push_str(&format!(" winc {winc}"));
    }
    if let Some(movetime) = params.movetime_ms {
        cmd.push_str(&format!(" movetime {movetime}"));
    }
    cmd
}

/// Saved option value for an engine.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OptionValue {
    pub name: String,
    pub value: serde_json::Value,
}

/// Engine registration stored in tauri-plugin-store.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineRegistration {
    pub id: String,
    pub path: String,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub options: Vec<UsiOptionDef>,
}

fn event_channel(session_id: &str) -> String {
    format!("engine://usi/{session_id}")
}

/// Create a Command for spawning a USI engine process.
/// On Windows, sets CREATE_NO_WINDOW to suppress console window.
pub(crate) fn create_engine_command(path: &str) -> Command {
    let mut cmd = Command::new(path);
    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd
}

/// Validate that a USI parameter does not contain newline characters.
fn validate_usi_param(param: &str, code: ErrorCode) -> Result<(), CommandError> {
    if param.contains('\n') || param.contains('\r') {
        return Err(CommandError::coded(
            code,
            "USI parameter contains a newline",
        ));
    }
    Ok(())
}

/// Send a line to the engine's stdin.
pub(crate) async fn send_line(
    stdin: &Arc<Mutex<tokio::process::ChildStdin>>,
    line: &str,
) -> Result<(), String> {
    write_line(&mut *stdin.lock().await, line).await
}

async fn write_line(stdin: &mut tokio::process::ChildStdin, line: &str) -> Result<(), String> {
    let data = format!("{line}\n");
    stdin
        .write_all(data.as_bytes())
        .await
        .map_err(|e| format!("stdin write error: {e}"))?;
    stdin
        .flush()
        .await
        .map_err(|e| format!("stdin flush error: {e}"))
}

/// quit を送って終了を待ち、`grace` のうちに終わらなければ kill する。
/// 書き込みが詰まっているエンジンでは quit を書けないので、書き込みも猶予に含める。
async fn terminate(
    child: &mut tokio::process::Child,
    stdin: Arc<Mutex<tokio::process::ChildStdin>>,
    grace: Duration,
) -> std::io::Result<ExitStatus> {
    let exited = tokio::time::timeout(grace, async {
        let _ = send_line(&stdin, "quit").await;
        drop(stdin);
        child.wait().await
    })
    .await;
    match exited {
        Ok(status) => status,
        Err(_) => {
            child.kill().await?;
            child.wait().await
        }
    }
}

async fn shutdown(mut session: UsiEngineSession, grace: Duration) {
    let _ = terminate(&mut session.child, session.stdin, grace).await;
    // 終了までは stdout を読み続け、終了時に書くエンジンがパイプ切れで落ちないようにする。
    session.stdout_task.abort();
}

/// `sessions` から取り除いたその場で、ロックを握ったまま作る。ロックを放してから数えると、
/// その間に走った `quit_all` が終了待ちのエンジンを待たずに戻り、アプリが先に終わる。
struct ShutdownCount(Arc<watch::Sender<usize>>);

impl ShutdownCount {
    fn start(count: &Arc<watch::Sender<usize>>) -> Self {
        count.send_modify(|n| *n += 1);
        Self(Arc::clone(count))
    }
}

impl Drop for ShutdownCount {
    fn drop(&mut self) {
        self.0.send_modify(|n| *n -= 1);
    }
}

impl UsiEngineManager {
    /// Probe an engine binary: spawn, perform USI handshake, collect info, then quit.
    pub async fn probe(&self, path: &str) -> Result<ProbeResult, CommandError> {
        let mut child = create_engine_command(path).spawn().map_err(|e| {
            CommandError::coded_with(
                ErrorCode::ProcessSpawnFailed,
                "Failed to spawn engine",
                e.to_string(),
            )
        })?;

        let child_stdin = child.stdin.take().ok_or("Failed to take engine stdin")?;
        let child_stdout = child.stdout.take().ok_or("Failed to take engine stdout")?;

        let stdin = Arc::new(Mutex::new(child_stdin));
        let mut reader = BufReader::new(child_stdout).lines();

        // Send "usi"
        send_line(&stdin, "usi").await?;

        let mut name = String::new();
        let mut author = String::new();
        let mut options = Vec::new();

        // Wait for usiok with timeout
        let result =
            tokio::time::timeout(std::time::Duration::from_secs(USI_TIMEOUT_SECS), async {
                while let Some(line) = reader
                    .next_line()
                    .await
                    .map_err(|e| CommandError::from(format!("stdout read error: {e}")))?
                {
                    let trimmed = line.trim().to_string();
                    if trimmed == "usiok" {
                        return Ok(());
                    }
                    if let Some(n) = parse_id_name(&trimmed) {
                        name = n;
                    } else if let Some(a) = parse_id_author(&trimmed) {
                        author = a;
                    } else if let Some(opt) = parse_option(&trimmed) {
                        options.push(opt);
                    }
                }
                Err(process_exited())
            })
            .await;

        let drain = tauri::async_runtime::spawn(async move {
            while let Ok(Some(_)) = reader.next_line().await {}
        });
        let _ = terminate(&mut child, stdin, self.quit_grace).await;
        drain.abort();

        match result {
            Ok(Ok(())) => Ok(ProbeResult {
                name,
                author,
                options,
            }),
            Ok(Err(e)) => Err(e),
            Err(_) => Err(usi_timeout()),
        }
    }

    /// Start a new engine session. Returns the session ID.
    pub async fn start<R: tauri::Runtime>(
        &self,
        registration_id: &str,
        path: &str,
        saved_options: &[OptionValue],
        app_handle: &tauri::AppHandle<R>,
    ) -> Result<String, CommandError> {
        let session_id = Uuid::new_v4().to_string();

        let mut record_name = String::new();
        let mut defaults = HashMap::new();
        let mut applied = HashMap::new();
        let mut ranges = HashMap::new();
        let executable_stamp = FileStamp::read(Path::new(path)).await;
        let mut child = create_engine_command(path).spawn().map_err(|e| {
            CommandError::coded_with(
                ErrorCode::ProcessSpawnFailed,
                "Failed to spawn engine",
                e.to_string(),
            )
        })?;

        let child_stdin = child.stdin.take().ok_or("Failed to take engine stdin")?;
        let child_stdout = child.stdout.take().ok_or("Failed to take engine stdout")?;

        let stdin = Arc::new(Mutex::new(child_stdin));

        // Send "usi" and wait for "usiok"
        send_line(&stdin, "usi").await?;

        let mut reader = BufReader::new(child_stdout).lines();
        let usi_result =
            tokio::time::timeout(std::time::Duration::from_secs(USI_TIMEOUT_SECS), async {
                while let Some(line) = reader
                    .next_line()
                    .await
                    .map_err(|e| CommandError::from(format!("stdout read error: {e}")))?
                {
                    if let Some(name) = parse_id_name(line.trim()) {
                        record_name = name;
                    }
                    match parse_option(line.trim()) {
                        Some(UsiOptionDef::Spin {
                            name,
                            default,
                            min,
                            max,
                        }) => {
                            ranges.insert(name.clone(), (min, max));
                            defaults.insert(name, default.to_string());
                        }
                        Some(
                            UsiOptionDef::Filename { name, default }
                            | UsiOptionDef::String { name, default },
                        ) => {
                            defaults.insert(name, default);
                        }
                        _ => {}
                    }
                    if line.trim() == "usiok" {
                        return Ok(());
                    }
                }
                Err(process_exited())
            })
            .await;

        match usi_result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                let _ = child.kill().await;
                return Err(e);
            }
            Err(_) => {
                let _ = child.kill().await;
                return Err(usi_timeout());
            }
        }

        // Apply saved options before isready
        for opt in saved_options {
            let value_str = match &opt.value {
                serde_json::Value::Bool(b) => b.to_string(),
                serde_json::Value::Number(n) => n.to_string(),
                serde_json::Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            // Sanitize: skip options with newline characters
            if opt.name.contains('\n')
                || opt.name.contains('\r')
                || value_str.contains('\n')
                || value_str.contains('\r')
            {
                continue;
            }
            applied.insert(opt.name.clone(), value_str.clone());
            send_line(
                &stdin,
                &format!("setoption name {} value {}", opt.name, value_str),
            )
            .await?;
        }

        let record_source = EngineRecordSource {
            path: PathBuf::from(path),
            name: record_name,
            ranges,
            defaults,
            options: applied,
        };
        let eval_stamp = match record_source.eval_path() {
            Ok(path) => FileStamp::read(&path).await,
            Err(error) => Err(error),
        };

        // Send "isready" and wait for "readyok"
        send_line(&stdin, "isready").await?;

        let ready_result =
            tokio::time::timeout(std::time::Duration::from_secs(READY_TIMEOUT_SECS), async {
                while let Some(line) = reader
                    .next_line()
                    .await
                    .map_err(|e| CommandError::from(format!("stdout read error: {e}")))?
                {
                    if line.trim() == "readyok" {
                        return Ok(());
                    }
                }
                Err(process_exited())
            })
            .await;

        match ready_result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                let _ = child.kill().await;
                return Err(e);
            }
            Err(_) => {
                let _ = child.kill().await;
                return Err(CommandError::coded(
                    ErrorCode::ReadyTimeout,
                    "Engine did not answer readyok in time",
                ));
            }
        }

        // Start stdout reading task for events
        let channel = event_channel(&session_id);
        let app_handle_clone = app_handle.clone();
        let sessions_clone = Arc::clone(&self.sessions);
        let shutting_down = Arc::clone(&self.shutting_down);
        let sid_clone = session_id.clone();
        let status = Arc::new(std::sync::Mutex::new(EngineStatus::Ready));
        let status_clone = Arc::clone(&status);

        let mut sessions = self.sessions.lock().await;
        let stdout_task = tauri::async_runtime::spawn(async move {
            while let Ok(Some(line)) = reader.next_line().await {
                let trimmed = line.trim();
                if let Some(event) = parse_engine_line(trimmed) {
                    // bestmove 受信時にステータスを Ready に戻す
                    if matches!(event, UsiEngineEvent::BestMove { .. }) {
                        *lock_status(&status_clone) = EngineStatus::Ready;
                    }
                    if let Err(e) = app_handle_clone.emit(&channel, &event) {
                        eprintln!("Failed to emit event on {channel}: {e}");
                    }
                }
            }
            // quit で取り除かれたセッションの EOF は予定どおりの終了なので知らせない。
            let removed = {
                let mut sessions = sessions_clone.lock().await;
                sessions
                    .remove(&sid_clone)
                    .map(|session| (session, ShutdownCount::start(&shutting_down)))
            };
            if let Some((mut session, _count)) = removed {
                let error_event = UsiEngineEvent::Error {
                    message: "Engine process exited unexpectedly".to_string(),
                    code: Some(ENGINE_PROCESS_EXITED),
                };
                let _ = app_handle_clone.emit(&channel, &error_event);
                let _ = session.child.kill().await;
            }
        });

        let session = UsiEngineSession {
            record_source,
            executable_stamp,
            eval_stamp,
            registration_id: registration_id.to_string(),
            stdin: Arc::clone(&stdin),
            stdout_task,
            status,
            child,
        };

        sessions.insert(session_id.clone(), session);

        Ok(session_id)
    }

    pub async fn record_info(&self, session_id: &str) -> Result<EngineRecordInfo, CommandError> {
        let (source, executable_stamp, eval_stamp) = {
            let sessions = self.sessions.lock().await;
            let session = sessions.get(session_id).ok_or_else(|| {
                CommandError::coded(ErrorCode::EngineStopped, "Engine session has ended")
            })?;
            (
                session.record_source.clone(),
                session.executable_stamp.clone()?,
                session.eval_stamp.clone()?,
            )
        };
        let eval_file = source.eval_path()?;
        for key in ["Threads", "USI_Hash", "DrawValueBlack", "DrawValueWhite"] {
            let value = source
                .options
                .get(key)
                .or_else(|| source.defaults.get(key))
                .and_then(|value| value.parse::<i64>().ok());
            if !source
                .ranges
                .get(key)
                .zip(value)
                .is_some_and(|((min, max), n)| (*min..=*max).contains(&n))
            {
                return Err(CommandError::coded_with(
                    ErrorCode::OptionValueUnknown,
                    "Effective option value is unknown",
                    key,
                ));
            }
        }
        if source.name.is_empty() {
            return Err(CommandError::coded(
                ErrorCode::EngineNameUnknown,
                "Engine id name is unknown",
            ));
        }
        Ok(EngineRecordInfo {
            eval_sha256: self.cached_hash(&eval_file, &eval_stamp).await?,
            sha256: self.cached_hash(&source.path, &executable_stamp).await?,
            version: source.name.clone(),
            name: source.name,
            defaults: source.defaults,
            options: source.options,
        })
    }

    async fn cached_hash(&self, path: &Path, loaded: &FileStamp) -> Result<String, CommandError> {
        let mut hashes = self.hashes.lock().await;
        loaded.verify(path).await?;
        if let Some((time, size, hash)) = hashes.get(&loaded.path)
            && *time == loaded.modified
            && *size == loaded.size
        {
            return Ok(hash.clone());
        }
        let hash = crate::hash_file(&loaded.path).await?;
        loaded.verify(path).await?;
        hashes.insert(
            loaded.path.clone(),
            (loaded.modified, loaded.size, hash.clone()),
        );
        Ok(hash)
    }

    /// Clone the stdin handle for a session, releasing the sessions lock before awaiting I/O.
    fn get_stdin(
        sessions: &HashMap<String, UsiEngineSession>,
        session_id: &str,
    ) -> Result<Arc<Mutex<tokio::process::ChildStdin>>, CommandError> {
        let session = sessions.get(session_id).ok_or_else(session_not_found)?;
        Ok(Arc::clone(&session.stdin))
    }

    /// Send position command.
    pub async fn position(
        &self,
        session_id: &str,
        sfen: &str,
        moves: &[String],
    ) -> Result<(), CommandError> {
        let stdin = {
            let sessions = self.sessions.lock().await;
            Self::get_stdin(&sessions, session_id)?
        };
        let cmd = if moves.is_empty() {
            format!("position sfen {sfen}")
        } else {
            format!("position sfen {sfen} moves {}", moves.join(" "))
        };
        Ok(send_line(&stdin, &cmd).await?)
    }

    /// Send go command.
    pub async fn go(
        &self,
        session_id: &str,
        params: &SearchParamsInput,
    ) -> Result<(), CommandError> {
        let (stdin, status) = {
            let sessions = self.sessions.lock().await;
            let session = sessions.get(session_id).ok_or_else(session_not_found)?;
            (Arc::clone(&session.stdin), Arc::clone(&session.status))
        };

        let cmd = build_go_command(params);
        *lock_status(&status) = EngineStatus::Searching;
        Ok(send_line(&stdin, &cmd).await?)
    }

    /// Send stop command.
    pub async fn stop(&self, session_id: &str) -> Result<(), CommandError> {
        let stdin = {
            let sessions = self.sessions.lock().await;
            Self::get_stdin(&sessions, session_id)?
        };
        Ok(send_line(&stdin, "stop").await?)
    }

    /// Send setoption command (for check/spin/combo/string/filename types).
    pub async fn setoption(
        &self,
        session_id: &str,
        name: &str,
        value: &str,
    ) -> Result<(), CommandError> {
        validate_usi_param(name, ErrorCode::OptionNameContainsNewline)?;
        validate_usi_param(value, ErrorCode::OptionValueContainsNewline)?;
        let stdin = {
            let sessions = self.sessions.lock().await;
            Self::get_stdin(&sessions, session_id)?
        };
        // 記録する値の順序を書き込みの順序とそろえるため、記録し終えるまで stdin を握る。
        let mut stdin = stdin.lock().await;
        write_line(&mut stdin, &format!("setoption name {name} value {value}")).await?;
        let mut sessions = self.sessions.lock().await;
        let Some(session) = sessions.get_mut(session_id) else {
            return Ok(());
        };
        // 評価ファイルの切り替えは isready を経るまでロードされたと確認できない。
        if matches!(name, "EvalFile" | "EvalDir")
            && session
                .record_source
                .options
                .get(name)
                .or_else(|| session.record_source.defaults.get(name))
                .map(String::as_str)
                != Some(value)
        {
            session.record_source.defaults.remove("EvalFile");
        }
        session
            .record_source
            .options
            .insert(name.to_owned(), value.to_owned());
        Ok(())
    }

    /// Send button-type setoption command (no value).
    pub async fn send_button(&self, session_id: &str, name: &str) -> Result<(), CommandError> {
        validate_usi_param(name, ErrorCode::OptionNameContainsNewline)?;
        let stdin = {
            let sessions = self.sessions.lock().await;
            Self::get_stdin(&sessions, session_id)?
        };
        Ok(send_line(&stdin, &format!("setoption name {name}")).await?)
    }

    /// Query session status.
    pub async fn get_status(&self, session_id: &str) -> Result<EngineStatus, CommandError> {
        let sessions = self.sessions.lock().await;
        let session = sessions.get(session_id).ok_or_else(session_not_found)?;
        Ok(*lock_status(&session.status))
    }

    /// Get the registration ID for a session.
    pub async fn get_registration_id(&self, session_id: &str) -> Result<String, CommandError> {
        let sessions = self.sessions.lock().await;
        let session = sessions.get(session_id).ok_or_else(session_not_found)?;
        Ok(session.registration_id.clone())
    }

    /// 取り除いたセッションを、`sessions` を握ったまま渡す (`ShutdownCount` を参照)。
    fn spawn_shutdown(&self, session: UsiEngineSession) -> tauri::async_runtime::JoinHandle<()> {
        let count = ShutdownCount::start(&self.shutting_down);
        let grace = self.quit_grace;
        tauri::async_runtime::spawn(async move {
            let _count = count;
            shutdown(session, grace).await;
        })
    }

    /// Quit a session: remove it from the map, then let the engine exit or kill it.
    pub async fn quit(&self, session_id: &str) -> Result<(), CommandError> {
        let task = {
            let mut sessions = self.sessions.lock().await;
            sessions
                .remove(session_id)
                .map(|session| self.spawn_shutdown(session))
        };
        if let Some(task) = task {
            let _ = task.await;
        }
        Ok(())
    }

    /// Clean up all sessions (for app shutdown).
    /// 各セッションを並行に終わらせ、先に `quit` で終了を待っているものも含めて待つ。
    pub async fn quit_all(&self) {
        {
            let mut sessions = self.sessions.lock().await;
            for (_, session) in sessions.drain() {
                self.spawn_shutdown(session);
            }
        }
        let _ = self.shutting_down.subscribe().wait_for(|n| *n == 0).await;
    }
}

// ── Helper functions ───────────────────────────────────────────────

/// Extract a single-token value for a key from USI option remainder.
/// e.g. for "default 1 min 1 max 512", key="default" → "1"
fn parse_kv_token(s: &str, key: &str) -> Option<String> {
    let prefix = format!("{key} ");
    let start = s.find(&prefix)? + prefix.len();
    let rest = &s[start..];
    let end = rest.find(' ').unwrap_or(rest.len());
    let val = rest[..end].trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

/// Extract value for "default" key that may span until "var" or end of string.
/// Used for combo/string/filename types where default value may contain spaces.
fn parse_kv_default_str(s: &str) -> Option<String> {
    let prefix = "default ";
    let start = s.find(prefix)? + prefix.len();
    let rest = &s[start..];
    if let Some(var_idx) = rest.find(" var ") {
        Some(rest[..var_idx].trim().to_string())
    } else {
        Some(rest.trim().to_string())
    }
}

fn parse_kv_bool(s: &str, key: &str) -> Option<bool> {
    let val = parse_kv_token(s, key)?;
    match val.as_str() {
        "true" => Some(true),
        "false" => Some(false),
        _ => None,
    }
}

fn parse_kv_i64(s: &str, key: &str) -> Option<i64> {
    let val = parse_kv_token(s, key)?;
    val.parse().ok()
}

/// Parse "var" entries from combo option remainder.
/// e.g. "default Normal var Normal var Suicide var ..." → ["Normal", "Suicide", ...]
fn parse_combo_vars(s: &str) -> Vec<String> {
    let mut vars = Vec::new();
    // Split on " var " boundaries
    for part in s.split(" var ") {
        let trimmed = part.trim();
        // Skip the part before first "var" (which contains "default ...")
        if trimmed.starts_with("default ") || trimmed.is_empty() {
            continue;
        }
        vars.push(trimmed.to_string());
    }
    vars
}

#[cfg(test)]
mod tests {
    use super::*;

    const FAKE_ENGINE_ENV: &str = "RAMU_FAKE_USI_ENGINE";

    const FAKE_ENGINE_READY: &str = "fake-usi-engine ready";

    /// テストのバイナリを子プロセスとして起動したときだけ、偽のエンジンとして振る舞う。
    /// `stuck` は stdin を読まない。`polite` は quit を受けてから少し後に正常終了する。
    #[test]
    fn fake_usi_engine() {
        let Ok(mode) = std::env::var(FAKE_ENGINE_ENV) else {
            return;
        };
        println!("{FAKE_ENGINE_READY}");
        match mode.as_str() {
            "stuck" => std::thread::sleep(Duration::from_secs(60)),
            "polite" => {
                for line in std::io::stdin().lines().map_while(Result::ok) {
                    if line.trim() == "quit" {
                        std::thread::sleep(Duration::from_millis(300));
                        std::process::exit(0);
                    }
                }
            }
            _ => {}
        }
        std::process::exit(3);
    }

    /// 偽のエンジンが動き出したことを確かめてから返す。テスト名の絞り込みが外れて
    /// 何も動かないまま子プロセスが終わると、終了を確かめるテストが空振りで通るため。
    async fn spawn_fake_engine(mode: &str) -> UsiEngineSession {
        let exe = std::env::current_exe().unwrap();
        let mut command = create_engine_command(exe.to_str().unwrap());
        command
            .args([
                "usi_engine::tests::fake_usi_engine",
                "--exact",
                "--nocapture",
                "--test-threads=1",
            ])
            .env(FAKE_ENGINE_ENV, mode);
        let mut child = command.spawn().unwrap();
        let stdin = Arc::new(Mutex::new(child.stdin.take().unwrap()));
        let mut reader = BufReader::new(child.stdout.take().unwrap()).lines();
        tokio::time::timeout(Duration::from_secs(10), async {
            while let Some(line) = reader.next_line().await.unwrap() {
                if line.contains(FAKE_ENGINE_READY) {
                    return;
                }
            }
            panic!("偽のエンジンが動かないまま終了した");
        })
        .await
        .expect("偽のエンジンが動き出さない");
        let stdout_task = tauri::async_runtime::spawn(async move {
            while let Ok(Some(_)) = reader.next_line().await {}
        });
        UsiEngineSession {
            record_source: EngineRecordSource {
                path: exe,
                name: String::new(),
                ranges: HashMap::new(),
                defaults: HashMap::new(),
                options: HashMap::new(),
            },
            executable_stamp: Err("fake".into()),
            eval_stamp: Err("fake".into()),
            registration_id: mode.to_owned(),
            stdin,
            stdout_task,
            status: Arc::new(std::sync::Mutex::new(EngineStatus::Ready)),
            child,
        }
    }

    /// ロックの扱いが壊れたときに、テストが止まらず失敗するよう待ち時間を区切る。
    async fn sessions(
        manager: &UsiEngineManager,
    ) -> tokio::sync::MutexGuard<'_, HashMap<String, UsiEngineSession>> {
        tokio::time::timeout(Duration::from_secs(5), manager.sessions.lock())
            .await
            .expect("sessions のロックが空かない")
    }

    async fn insert(manager: &UsiEngineManager, id: &str, session: UsiEngineSession) {
        sessions(manager).await.insert(id.to_owned(), session);
    }

    /// stdin のパイプが満ちて書き込みが止まるまで、読まないエンジンに長い値を送り続ける。
    async fn block_writes(manager: &Arc<UsiEngineManager>, id: &str) {
        let stdin = UsiEngineManager::get_stdin(&*sessions(manager).await, id).unwrap();
        let writer = Arc::clone(manager);
        let target = id.to_owned();
        tokio::spawn(async move {
            let value = "x".repeat(16 << 20);
            let _ = writer.setoption(&target, "Filler", &value).await;
        });
        tokio::time::timeout(Duration::from_secs(10), async {
            while stdin.try_lock().is_ok() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("書き込みが始まらない");
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(stdin.try_lock().is_err(), "書き込みが詰まらなかった");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn stuck_engine_does_not_block_other_sessions() {
        let manager = Arc::new(UsiEngineManager {
            quit_grace: Duration::from_millis(500),
            ..UsiEngineManager::default()
        });
        insert(&manager, "stuck", spawn_fake_engine("stuck").await).await;
        insert(&manager, "polite", spawn_fake_engine("polite").await).await;
        block_writes(&manager, "stuck").await;

        let others = async {
            manager.position("polite", "startpos", &[]).await.unwrap();
            manager.setoption("polite", "USI_Hash", "16").await.unwrap();
            assert_eq!(manager.get_status("polite").await, Ok(EngineStatus::Ready));
            manager.quit("polite").await.unwrap();
            manager.quit("stuck").await.unwrap();
        };
        tokio::time::timeout(Duration::from_secs(5), others)
            .await
            .expect("詰まったエンジンが他のセッションの操作を止めた");
        assert!(sessions(&manager).await.is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn quit_all_finishes_with_stuck_engines() {
        let manager = Arc::new(UsiEngineManager {
            quit_grace: Duration::from_millis(500),
            ..UsiEngineManager::default()
        });
        for id in ["a", "b"] {
            insert(&manager, id, spawn_fake_engine("stuck").await).await;
            block_writes(&manager, id).await;
        }
        tokio::time::timeout(Duration::from_secs(5), manager.quit_all())
            .await
            .expect("応答しないエンジンでアプリの終了が止まった");
        assert!(sessions(&manager).await.is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn quit_all_waits_for_a_quit_in_progress() {
        let grace = Duration::from_secs(1);
        let manager = Arc::new(UsiEngineManager {
            quit_grace: grace,
            ..UsiEngineManager::default()
        });
        insert(&manager, "stuck", spawn_fake_engine("stuck").await).await;
        block_writes(&manager, "stuck").await;

        let started = tokio::time::Instant::now();
        let quitter = Arc::clone(&manager);
        tokio::spawn(async move { quitter.quit("stuck").await });
        tokio::time::timeout(Duration::from_secs(5), async {
            while sessions(&manager).await.contains_key("stuck") {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("quit がセッションを取り除かない");
        tokio::time::timeout(Duration::from_secs(5), manager.quit_all())
            .await
            .expect("応答しないエンジンでアプリの終了が止まった");
        assert!(
            started.elapsed() >= grace,
            "quit が終了を待っているエンジンを残してアプリの終了に進んだ"
        );
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn terminate_lets_the_engine_exit_by_itself() {
        let mut session = spawn_fake_engine("polite").await;
        let status = terminate(&mut session.child, session.stdin, QUIT_GRACE)
            .await
            .unwrap();
        assert!(status.success(), "{status:?}");
    }

    #[tokio::test]
    async fn rejects_replaced_files_even_with_a_cached_hash() {
        let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
        tokio::fs::write(&path, b"loaded").await.unwrap();
        let loaded = FileStamp::read(&path).await.unwrap();
        let manager = UsiEngineManager::default();
        manager.cached_hash(&path, &loaded).await.unwrap();
        tokio::fs::write(&path, b"replacement").await.unwrap();
        assert!(manager.cached_hash(&path, &loaded).await.is_err());
        let next = FileStamp::read(&path).await.unwrap();
        manager.cached_hash(&path, &next).await.unwrap();
        tokio::fs::remove_file(&path).await.unwrap();
    }

    #[test]
    fn requires_a_unique_existing_relative_eval_file() {
        let directory = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir_all(directory.join("eval")).unwrap();
        let mut source = EngineRecordSource {
            path: directory.join("shogi"),
            name: "engine".into(),
            defaults: HashMap::from([
                ("EvalDir".into(), "eval".into()),
                ("EvalFile".into(), "<empty>".into()),
            ]),
            ranges: HashMap::new(),
            options: HashMap::new(),
        };
        assert!(source.eval_path().is_err());
        source
            .options
            .insert("EvalFile".into(), "network.bin".into());
        assert!(source.eval_path().is_err());
        let nested = directory.join("eval").join("network.bin");
        let direct = directory.join("network.bin");
        std::fs::write(&nested, b"nested").unwrap();
        assert_eq!(source.eval_path().unwrap(), nested.canonicalize().unwrap());
        std::fs::write(&direct, b"direct").unwrap();
        assert!(source.eval_path().is_err());
        std::fs::remove_file(&nested).unwrap();
        assert_eq!(source.eval_path().unwrap(), direct.canonicalize().unwrap());
        source
            .options
            .insert("EvalFile".into(), direct.to_string_lossy().into_owned());
        assert_eq!(source.eval_path().unwrap(), direct);
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn build_go_command_orders_clock_limits_before_byoyomi() {
        let params = SearchParamsInput {
            max_depth: None,
            nodes: None,
            btime_ms: Some(12_000),
            wtime_ms: Some(6_500),
            byoyomi_ms: Some(1_000),
            binc_ms: None,
            winc_ms: None,
            movetime_ms: None,
            infinite: Some(false),
        };

        assert_eq!(
            build_go_command(&params),
            "go btime 12000 wtime 6500 byoyomi 1000"
        );
    }

    #[test]
    fn build_go_command_writes_fischer_increment() {
        let params = SearchParamsInput {
            max_depth: None,
            nodes: None,
            btime_ms: Some(60_000),
            wtime_ms: Some(55_000),
            byoyomi_ms: None,
            binc_ms: Some(1_000),
            winc_ms: Some(2_000),
            movetime_ms: None,
            infinite: Some(false),
        };

        assert_eq!(
            build_go_command(&params),
            "go btime 60000 wtime 55000 binc 1000 winc 2000"
        );
    }

    #[test]
    fn build_go_command_keeps_byoyomi_only_compatible() {
        let params = SearchParamsInput {
            max_depth: None,
            nodes: None,
            btime_ms: None,
            wtime_ms: None,
            byoyomi_ms: Some(1_000),
            binc_ms: None,
            winc_ms: None,
            movetime_ms: None,
            infinite: Some(false),
        };

        assert_eq!(build_go_command(&params), "go byoyomi 1000");
    }

    // ── id name / id author ────────────────────────────────────────

    #[test]
    fn test_parse_id_name() {
        assert_eq!(
            parse_id_name("id name YaneuraOu NNUE 7.63"),
            Some("YaneuraOu NNUE 7.63".to_string())
        );
    }

    #[test]
    fn test_parse_id_name_with_spaces() {
        assert_eq!(
            parse_id_name("id name Suisho 7 kai"),
            Some("Suisho 7 kai".to_string())
        );
    }

    #[test]
    fn test_parse_id_name_empty() {
        assert_eq!(parse_id_name("id name "), None);
    }

    #[test]
    fn test_parse_id_name_not_matching() {
        assert_eq!(parse_id_name("id author someone"), None);
    }

    #[test]
    fn test_parse_id_author() {
        assert_eq!(
            parse_id_author("id author yaneurao"),
            Some("yaneurao".to_string())
        );
    }

    // ── option parsing ─────────────────────────────────────────────

    #[test]
    fn test_parse_option_check() {
        let opt = parse_option("option name USI_Ponder type check default false").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Check {
                name: "USI_Ponder".to_string(),
                default: false,
            }
        );
    }

    #[test]
    fn test_parse_option_spin() {
        let opt = parse_option("option name Threads type spin default 1 min 1 max 512").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Spin {
                name: "Threads".to_string(),
                default: 1,
                min: 1,
                max: 512,
            }
        );
    }

    #[test]
    fn test_parse_option_combo() {
        let opt = parse_option(
            "option name BookEvalBlackLimit type combo default 0 var -99999 var -200 var 0 var 200",
        )
        .unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Combo {
                name: "BookEvalBlackLimit".to_string(),
                default: "0".to_string(),
                vars: vec![
                    "-99999".to_string(),
                    "-200".to_string(),
                    "0".to_string(),
                    "200".to_string(),
                ],
            }
        );
    }

    #[test]
    fn test_parse_option_string() {
        let opt = parse_option("option name BookFile type string default book.db").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::String {
                name: "BookFile".to_string(),
                default: "book.db".to_string(),
            }
        );
    }

    #[test]
    fn test_parse_option_string_empty_default() {
        let opt = parse_option("option name EvalDir type string default ").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::String {
                name: "EvalDir".to_string(),
                default: "".to_string(),
            }
        );
    }

    #[test]
    fn test_parse_option_filename() {
        let opt = parse_option("option name EvalFile type filename default nn.bin").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Filename {
                name: "EvalFile".to_string(),
                default: "nn.bin".to_string(),
            }
        );
    }

    #[test]
    fn test_parse_option_button() {
        let opt = parse_option("option name ClearHash type button").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Button {
                name: "ClearHash".to_string(),
            }
        );
    }

    #[test]
    fn test_parse_option_name_with_spaces() {
        let opt =
            parse_option("option name USI_Hash type spin default 256 min 1 max 33554432").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Spin {
                name: "USI_Hash".to_string(),
                default: 256,
                min: 1,
                max: 33554432,
            }
        );
    }

    // ── info parsing ───────────────────────────────────────────────

    #[test]
    fn test_parse_info_full() {
        let event = parse_info(
            "info depth 20 seldepth 30 score cp 123 nodes 1000000 nps 500000 time 2000 multipv 1 currmove 7g7f currmovenumber 3 hashfull 500 pv 7g7f 3c3d 2g2f",
        )
        .unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(20),
                seldepth: Some(30),
                nodes: Some(1000000),
                nps: Some(500000),
                time_ms: Some(2000),
                score_cp: Some(123),
                score_mate: None,
                multipv: Some(1),
                pv: Some(vec![
                    "7g7f".to_string(),
                    "3c3d".to_string(),
                    "2g2f".to_string()
                ]),
                hashfull: Some(500),
                curr_move: Some("7g7f".to_string()),
                curr_move_number: Some(3),
            }
        );
    }

    #[test]
    fn test_parse_info_mate() {
        let event = parse_info("info depth 15 score mate 5 pv 7g7f").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(15),
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: Some(5),
                multipv: None,
                pv: Some(vec!["7g7f".to_string()]),
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_negative_mate() {
        let event = parse_info("info depth 10 score mate -3").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(10),
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: Some(-3),
                multipv: None,
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_string() {
        let event = parse_info("info string evaluating... currmove 7g7f currmovenumber 3").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: None,
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: None,
                multipv: None,
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_minimal() {
        let event = parse_info("info depth 1").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(1),
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: None,
                multipv: None,
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_not_info() {
        assert!(parse_info("bestmove 7g7f").is_none());
    }

    #[test]
    fn test_parse_info_currmove_json() {
        let event = parse_engine_line("info currmove 7g7f currmovenumber 3").unwrap();
        let json = serde_json::to_value(event).unwrap();
        assert_eq!(json["type"], "info");
        assert_eq!(json["currMove"], "7g7f");
        assert_eq!(json["currMoveNumber"], 3);
    }

    #[test]
    fn test_parse_info_currmove_fields_are_optional() {
        let event = parse_info("info currmove 7g7f").unwrap();
        let json = serde_json::to_value(event).unwrap();
        assert_eq!(json["currMove"], "7g7f");
        assert!(json.get("currMoveNumber").is_none());

        let event = parse_info("info currmovenumber 3").unwrap();
        let json = serde_json::to_value(event).unwrap();
        assert_eq!(json["currMoveNumber"], 3);
        assert!(json.get("currMove").is_none());
    }

    // ── bestmove parsing ───────────────────────────────────────────

    #[test]
    fn test_parse_bestmove_normal() {
        let event = parse_bestmove("bestmove 7g7f").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "7g7f".to_string(),
                ponder: None,
            }
        );
    }

    #[test]
    fn test_parse_bestmove_with_ponder() {
        let event = parse_bestmove("bestmove 7g7f ponder 3c3d").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "7g7f".to_string(),
                ponder: Some("3c3d".to_string()),
            }
        );
    }

    #[test]
    fn test_parse_bestmove_resign() {
        let event = parse_bestmove("bestmove resign").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "resign".to_string(),
                ponder: None,
            }
        );
    }

    #[test]
    fn test_parse_bestmove_win() {
        let event = parse_bestmove("bestmove win").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "win".to_string(),
                ponder: None,
            }
        );
    }

    // ── parse_engine_line dispatch ─────────────────────────────────

    #[test]
    fn test_parse_engine_line_info() {
        let event = parse_engine_line("info depth 5 score cp 30").unwrap();
        assert!(matches!(event, UsiEngineEvent::Info { .. }));
    }

    #[test]
    fn test_parse_engine_line_bestmove() {
        let event = parse_engine_line("bestmove 2g2f").unwrap();
        assert!(matches!(event, UsiEngineEvent::BestMove { .. }));
    }

    #[test]
    fn test_parse_engine_line_usiok() {
        assert!(parse_engine_line("usiok").is_none());
    }

    #[test]
    fn test_parse_engine_line_readyok() {
        assert!(parse_engine_line("readyok").is_none());
    }

    // ── JSON serialization ─────────────────────────────────────────

    #[test]
    fn test_engine_event_info_json() {
        let event = UsiEngineEvent::Info {
            depth: Some(10),
            seldepth: None,
            nodes: Some(50000),
            nps: None,
            time_ms: None,
            score_cp: Some(42),
            score_mate: None,
            multipv: None,
            pv: Some(vec!["7g7f".to_string()]),
            hashfull: None,
            curr_move: None,
            curr_move_number: None,
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["type"], "info");
        assert_eq!(json["depth"], 10);
        assert_eq!(json["scoreCp"], 42);
        assert_eq!(json["pv"], serde_json::json!(["7g7f"]));
        assert!(json["scoreMate"].is_null());
    }

    #[test]
    fn test_engine_event_bestmove_json() {
        let event = UsiEngineEvent::BestMove {
            mv: "2g2f".to_string(),
            ponder: Some("8c8d".to_string()),
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["type"], "bestmove");
        assert_eq!(json["move"], "2g2f");
        assert_eq!(json["ponder"], "8c8d");
    }

    #[test]
    fn test_engine_event_error_json() {
        let event = UsiEngineEvent::Error {
            message: "process died".to_string(),
            code: None,
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["type"], "error");
        assert_eq!(json["message"], "process died");
        assert!(json.get("code").is_none());

        let exited = UsiEngineEvent::Error {
            message: "exited".to_string(),
            code: Some(ENGINE_PROCESS_EXITED),
        };
        assert_eq!(
            serde_json::to_value(&exited).unwrap()["code"],
            "ENGINE_PROCESS_EXITED"
        );
    }

    // ── 追加テスト: option parsing edge cases ──────────────────────

    #[test]
    fn test_parse_option_check_default_true() {
        let opt = parse_option("option name USI_Ponder type check default true").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Check {
                name: "USI_Ponder".to_string(),
                default: true,
            }
        );
    }

    #[test]
    fn test_parse_option_spin_negative_min() {
        let opt =
            parse_option("option name Contempt type spin default 2 min -100 max 100").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Spin {
                name: "Contempt".to_string(),
                default: 2,
                min: -100,
                max: 100,
            }
        );
    }

    #[test]
    fn test_parse_option_spin_large_values() {
        let opt =
            parse_option("option name USI_Hash type spin default 16 min 1 max 1048576").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Spin {
                name: "USI_Hash".to_string(),
                default: 16,
                min: 1,
                max: 1048576,
            }
        );
    }

    #[test]
    fn test_parse_option_combo_single_var() {
        let opt =
            parse_option("option name BookDir type combo default standard var standard").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Combo {
                name: "BookDir".to_string(),
                default: "standard".to_string(),
                vars: vec!["standard".to_string()],
            }
        );
    }

    #[test]
    fn test_parse_option_string_with_path() {
        let opt =
            parse_option("option name EvalDir type string default /usr/local/share/eval").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::String {
                name: "EvalDir".to_string(),
                default: "/usr/local/share/eval".to_string(),
            }
        );
    }

    #[test]
    fn test_parse_option_filename_with_path() {
        let opt =
            parse_option("option name BookFile type filename default /home/user/book.db").unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Filename {
                name: "BookFile".to_string(),
                default: "/home/user/book.db".to_string(),
            }
        );
    }

    #[test]
    fn test_parse_option_invalid_type() {
        assert!(parse_option("option name Foo type unknown default bar").is_none());
    }

    #[test]
    fn test_parse_option_no_option_prefix() {
        assert!(parse_option("id name something type check default true").is_none());
    }

    // ── 追加テスト: info parsing edge cases ────────────────────────

    #[test]
    fn test_parse_info_only_nodes() {
        let event = parse_info("info nodes 12345678").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: None,
                seldepth: None,
                nodes: Some(12345678),
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: None,
                multipv: None,
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_multipv_with_score() {
        let event = parse_info("info depth 10 multipv 2 score cp -50 pv 3c3d 7g7f").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(10),
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: Some(-50),
                score_mate: None,
                multipv: Some(2),
                pv: Some(vec!["3c3d".to_string(), "7g7f".to_string()]),
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_hashfull_only() {
        let event = parse_info("info hashfull 999").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: None,
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: None,
                multipv: None,
                pv: None,
                hashfull: Some(999),
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_negative_score_cp() {
        let event = parse_info("info depth 5 score cp -300").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(5),
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: Some(-300),
                score_mate: None,
                multipv: None,
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    #[test]
    fn test_parse_info_empty_pv() {
        // "pv" with no moves after it
        let event = parse_info("info depth 1 pv").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::Info {
                depth: Some(1),
                seldepth: None,
                nodes: None,
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: None,
                multipv: None,
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            }
        );
    }

    // ── 追加テスト: bestmove edge cases ────────────────────────────

    #[test]
    fn test_parse_bestmove_promotion() {
        let event = parse_bestmove("bestmove 7g7f+").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "7g7f+".to_string(),
                ponder: None,
            }
        );
    }

    #[test]
    fn test_parse_bestmove_drop() {
        let event = parse_bestmove("bestmove P*5e").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "P*5e".to_string(),
                ponder: None,
            }
        );
    }

    #[test]
    fn test_parse_bestmove_with_ponder_promotion() {
        let event = parse_bestmove("bestmove 2h2f ponder 8c8d").unwrap();
        assert_eq!(
            event,
            UsiEngineEvent::BestMove {
                mv: "2h2f".to_string(),
                ponder: Some("8c8d".to_string()),
            }
        );
    }

    #[test]
    fn test_parse_bestmove_empty() {
        assert!(parse_bestmove("bestmove ").is_none());
    }

    // ── 追加テスト: EngineEvent JSON normalization ─────────────────

    #[test]
    fn test_info_event_all_null_json() {
        let event = UsiEngineEvent::Info {
            depth: None,
            seldepth: None,
            nodes: None,
            nps: None,
            time_ms: None,
            score_cp: None,
            score_mate: None,
            multipv: None,
            pv: None,
            hashfull: None,
            curr_move: None,
            curr_move_number: None,
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["type"], "info");
        assert!(json["depth"].is_null());
        assert!(json["pv"].is_null());
    }

    #[test]
    fn test_bestmove_resign_json() {
        let event = UsiEngineEvent::BestMove {
            mv: "resign".to_string(),
            ponder: None,
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["type"], "bestmove");
        assert_eq!(json["move"], "resign");
        assert!(json["ponder"].is_null());
    }

    #[test]
    fn test_option_def_serialization() {
        let opt = UsiOptionDef::Spin {
            name: "Threads".to_string(),
            default: 4,
            min: 1,
            max: 128,
        };
        let json = serde_json::to_value(&opt).unwrap();
        assert_eq!(json["type"], "spin");
        assert_eq!(json["name"], "Threads");
        assert_eq!(json["default"], 4);
        assert_eq!(json["min"], 1);
        assert_eq!(json["max"], 128);
    }

    #[test]
    fn test_option_def_button_serialization() {
        let opt = UsiOptionDef::Button {
            name: "ClearHash".to_string(),
        };
        let json = serde_json::to_value(&opt).unwrap();
        assert_eq!(json["type"], "button");
        assert_eq!(json["name"], "ClearHash");
    }

    #[test]
    fn test_option_def_deserialization() {
        let json = serde_json::json!({
            "type": "check",
            "name": "USI_Ponder",
            "default": false
        });
        let opt: UsiOptionDef = serde_json::from_value(json).unwrap();
        assert_eq!(
            opt,
            UsiOptionDef::Check {
                name: "USI_Ponder".to_string(),
                default: false,
            }
        );
    }
}
