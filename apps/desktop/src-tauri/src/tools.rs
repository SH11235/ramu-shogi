//! rshogi のツールを別プロセスのジョブとして動かす機能の、Tauri との配線。
//! 中身 (引数の組み立て・ジョブのファイル・runner) は `ramu-tools-runner` にある。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use ramu_tools_runner::api::{
    CloseRequested, EngineChoice, JobUpdated, MatchSummary, NnuePaths, OnClose, Platform,
    ToolsSettings,
};
use ramu_tools_runner::error::{ToolsError, ToolsErrorCode};
use ramu_tools_runner::files::{SavedEngineOptions, StopMode};
use ramu_tools_runner::host::{
    Exclusive, JobDetail, JobPage, JobStarted, RestartPlan, RevealTarget, StartArgs, ToolSummary,
    ToolsHost, ValidateReport,
};
use ramu_tools_runner::joblog::{LogChunk, LogCursor, LogStream};
use ramu_tools_runner::judge::{JobSnapshot, JobState};
use serde::Deserialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Window, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_store::StoreExt;
use uuid::Uuid;

use crate::command_error::{CommandError, ErrorCode};
use crate::engine_store;

const SETTINGS_KEY: &str = "tools-settings";
const BUNDLE_RESOURCE_DIR: &str = "tools-bundle";
const JOB_UPDATED_EVENT: &str = "tools://job-updated";
const CLOSE_REQUESTED_EVENT: &str = "tools://close-requested";
const WATCH_INTERVAL: Duration = Duration::from_secs(1);
/// 別のアプリの窓が起動したジョブを拾うために、全部のジョブを調べ直す間隔 (見張りの回数)。
const RESCAN_EVERY: u32 = 30;
const DEFAULT_LOG_BYTES: u64 = 64 * 1024;
const CLOSING_HOLD: Duration = Duration::from_secs(10);
/// 閉じる要求の処理の中で、停止の指示の順番を待つ上限 (窓の操作を止めないよう短くする)。
const CLOSE_STOP_LOCK_WAIT: Duration = Duration::from_millis(250);

/// アプリのプロセスが終わった後も runner とツールが続くことを、実際のアプリの終了 (通常の終了と
/// 強制終了) で確かめた OS だけ true にする。
#[cfg(target_os = "linux")]
const KEEPS_RUNNING_AFTER_EXIT: bool = true;
#[cfg(target_os = "windows")]
const KEEPS_RUNNING_AFTER_EXIT: bool = false;
#[cfg(not(any(target_os = "linux", target_os = "windows")))]
const KEEPS_RUNNING_AFTER_EXIT: bool = false;

/// debug build では、実機で確かめる前の OS でも `RAMU_TOOLS_KEEP_RUNNING=1` で true にできる。
fn keeps_running_after_exit() -> bool {
    static FORCED: OnceLock<bool> = OnceLock::new();
    KEEPS_RUNNING_AFTER_EXIT
        || (cfg!(debug_assertions)
            && *FORCED.get_or_init(|| {
                std::env::var_os("RAMU_TOOLS_KEEP_RUNNING").is_some_and(|value| value == "1")
            }))
}

type ToolsResult<T> = Result<T, ToolsError>;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Uses {
    #[serde(default)]
    nnue_ids: Vec<String>,
    /// 画面が `values` に足した保存済みのオプション。ジョブの記録に残す。
    #[serde(default)]
    saved_engine_options: Option<SavedEngineOptions>,
}

/// 見張りが前回見たときの様子。変わったジョブだけを画面に知らせる。
#[derive(Debug, Clone, PartialEq, Eq)]
struct Seen {
    state: JobState,
    status_seq: Option<u64>,
    stopping: bool,
}

impl Seen {
    fn of(job: &JobSnapshot) -> Self {
        Self {
            state: job.state,
            status_seq: job
                .status
                .as_ref()
                .and_then(|status| status.get("seq")?.as_u64()),
            stopping: job
                .runner_state
                .as_ref()
                .is_some_and(|state| state.stop.is_some()),
        }
    }
}

pub(crate) struct ToolsState {
    host: Arc<ToolsHost>,
    /// 見張りが追っている、実行中かもしれないジョブ。
    active: Mutex<HashMap<String, Seen>>,
    /// 画面が、閉じる前の確認を出せる状態か。
    close_handler_ready: AtomicBool,
    close_allowed: AtomicBool,
    /// 開始の途中 (検証中で、まだ記録が無い) のジョブの数。閉じる判断で、実行中と同じに数える。
    starting: AtomicUsize,
    /// 閉じると決めた時刻。しばらくの間、新しいジョブの開始を断る。
    closing_since: Mutex<Option<Instant>>,
}

/// 持っている間、開始の途中のジョブとして数えられる。
struct Starting<'a>(&'a AtomicUsize);

impl<'a> Starting<'a> {
    fn begin(counter: &'a AtomicUsize) -> Self {
        counter.fetch_add(1, Ordering::SeqCst);
        Self(counter)
    }
}

impl Drop for Starting<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

impl ToolsState {
    pub(crate) fn new<R: Runtime>(app: &AppHandle<R>) -> Self {
        let data_dir = app
            .path()
            .app_data_dir()
            .expect("failed to get app data dir");
        // 開発中は、手元で build した runner を環境変数で指せる (同梱物を作らずにジョブを動かせる)。
        let runner = std::env::var_os("RAMU_TOOLS_RUNNER")
            .filter(|_| cfg!(debug_assertions))
            .map(PathBuf::from);
        let host = ToolsHost::new(data_dir, bundle_source(app)).with_runner_override(runner);
        Self {
            host: Arc::new(host),
            active: Mutex::default(),
            close_handler_ready: AtomicBool::new(false),
            close_allowed: AtomicBool::new(false),
            starting: AtomicUsize::new(0),
            closing_since: Mutex::default(),
        }
    }

    /// 閉じると決めた直後か。閉じる操作がほかの理由で取りやめになっても、少し経てば開始できる。
    fn is_closing(&self) -> bool {
        self.close_allowed.load(Ordering::SeqCst)
            || lock(&self.closing_since).is_some_and(|since| since.elapsed() < CLOSING_HOLD)
    }

    fn active_ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = lock(&self.active).keys().cloned().collect();
        ids.sort();
        ids
    }

    /// 停止を頼めば止まるジョブ。状態を確かめられないジョブは、閉じる妨げにしない。見張りの覚えは
    /// 始まったばかりのジョブや別の窓が始めたジョブを含まないことがあるので、その場で調べ直す。
    /// 調べられなかったときだけ、見張りの覚えを使う。
    fn stoppable_ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = match self.host.active_jobs() {
            Ok(jobs) => jobs
                .into_iter()
                .filter(|(job, _)| job.state != JobState::Unknown)
                .map(|(_, request)| request.job_id)
                .collect(),
            Err(_) => lock(&self.active)
                .iter()
                .filter(|(_, seen)| seen.state != JobState::Unknown)
                .map(|(job_id, _)| job_id.clone())
                .collect(),
        };
        ids.sort();
        ids
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn bundle_source<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    // 開発中は、手元で作った同梱物の置き場を環境変数で指せる。
    if cfg!(debug_assertions)
        && let Some(dir) = std::env::var_os("RAMU_TOOLS_BUNDLE_DIR")
    {
        return Some(PathBuf::from(dir));
    }
    app.path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join(BUNDLE_RESOURCE_DIR))
}

fn io_error(context: &str, error: impl std::fmt::Display) -> ToolsError {
    ToolsError::io(context, error)
}

fn load_settings<R: Runtime>(app: &AppHandle<R>) -> ToolsResult<ToolsSettings> {
    let store = app
        .store("store.json")
        .map_err(|error| io_error("store", error))?;
    Ok(store
        .get(SETTINGS_KEY)
        .and_then(|value| serde_json::from_value(value).ok())
        .unwrap_or_default())
}

fn external_dir(settings: &ToolsSettings) -> Option<PathBuf> {
    settings
        .external_tools_dir
        .as_deref()
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
}

/// 登録済みの USI エンジンの id を、実行ファイルのパスにする。
fn registered_engine_path<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<String, String> {
    let store = app.store("store.json").map_err(|error| error.to_string())?;
    let registration = engine_store::find_registration(&*store, id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("no registered engine {id}"))?;
    if !std::path::Path::new(&registration.path).is_file() {
        return Err(format!(
            "the engine executable is missing: {}",
            registration.path
        ));
    }
    Ok(registration.path)
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> ToolsResult<T> + Send + 'static,
) -> ToolsResult<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| io_error("background task", error))?
}

fn emit_job_updated<R: Runtime>(app: &AppHandle<R>, job_id: &str) {
    let _ = app.emit(
        JOB_UPDATED_EVENT,
        JobUpdated {
            job_id: job_id.to_owned(),
        },
    );
}

/// 見張りを 1 回分進める。`rescan` のときは全部のジョブから実行中のものを拾い直す。
fn watch_once<R: Runtime>(app: &AppHandle<R>, state: &ToolsState, rescan: bool) {
    let mut jobs: Vec<JobSnapshot> = if rescan {
        state
            .host
            .active_jobs()
            .unwrap_or_default()
            .into_iter()
            .map(|(mut job, request)| {
                job.request = Some(request);
                job
            })
            .collect()
    } else {
        Vec::new()
    };
    let known: Vec<String> = state.active_ids();
    for job_id in &known {
        let already = jobs.iter().any(|job| {
            job.request
                .as_ref()
                .is_some_and(|request| &request.job_id == job_id)
        });
        if !already && let Ok((_, mut job, request)) = state.host.job_snapshot(job_id) {
            job.request = Some(request);
            jobs.push(job);
        }
    }
    let mut changed = Vec::new();
    {
        let mut active = lock(&state.active);
        for job_id in &known {
            let gone = !jobs.iter().any(|job| {
                job.request
                    .as_ref()
                    .is_some_and(|request| &request.job_id == job_id)
            });
            if gone {
                active.remove(job_id);
                changed.push(job_id.clone());
            }
        }
        for job in &jobs {
            let Some(request) = &job.request else {
                continue;
            };
            let seen = Seen::of(job);
            if job.state.is_active() {
                if active.insert(request.job_id.clone(), seen.clone()) != Some(seen) {
                    changed.push(request.job_id.clone());
                }
            } else if active.remove(&request.job_id).is_some() {
                changed.push(request.job_id.clone());
            }
        }
    }
    for job_id in changed {
        emit_job_updated(app, &job_id);
    }
}

pub(crate) fn spawn_watcher<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || {
        let mut tick = 0u32;
        loop {
            let state = app.state::<ToolsState>();
            watch_once(&app, &state, tick.is_multiple_of(RESCAN_EVERY));
            tick = tick.wrapping_add(1);
            std::thread::sleep(WATCH_INTERVAL);
        }
    });
}

/// 実行中のジョブが使っている評価関数は、消すことも置き換えることも係数を変えることもできない。
pub(crate) fn ensure_nnue_not_in_use<R: Runtime>(
    app: &AppHandle<R>,
    nnue_id: &str,
) -> Result<(), CommandError> {
    // 使われているかを確かめられないときも、使われているものとして断る。
    match app.state::<ToolsState>().host.nnue_in_use(nnue_id) {
        Ok(false) => Ok(()),
        Ok(true) | Err(_) => Err(nnue_in_use_error()),
    }
}

fn nnue_in_use_error() -> CommandError {
    CommandError::coded(
        ErrorCode::EvaluatorInUseByToolsJob,
        "The evaluation file is in use by a running tools job",
    )
}

/// 評価関数のファイルを書き換える直前に呼び、返り値を書き換えが終わるまで持つ。持っている間は新しい
/// ジョブが始まらないので、確かめた後に始まったジョブが書き換えの途中のファイルを読むことが無い。
pub(crate) async fn reserve_nnue_change<R: Runtime>(
    app: &AppHandle<R>,
    nnue_id: &str,
) -> Result<Exclusive, CommandError> {
    let host = Arc::clone(&app.state::<ToolsState>().host);
    let nnue_id = nnue_id.to_owned();
    let reserved =
        tauri::async_runtime::spawn_blocking(move || host.reserve_nnue_change(&nnue_id)).await;
    match reserved {
        Ok(Ok(Some(exclusive))) => Ok(exclusive),
        _ => Err(nnue_in_use_error()),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum CloseDecision {
    Close,
    /// 穏やかな停止を頼んでから閉じる (画面が確認を出せず、閉じた後は続けられない場合)。
    StopThenClose,
    Ask,
}

fn decide_close(
    active_jobs: usize,
    close_allowed: bool,
    handler_ready: bool,
    on_close: OnClose,
    keeps_running: bool,
) -> CloseDecision {
    if close_allowed || active_jobs == 0 {
        CloseDecision::Close
    } else if !handler_ready {
        if keeps_running {
            CloseDecision::Close
        } else {
            CloseDecision::StopThenClose
        }
    } else if keeps_running && on_close == OnClose::KeepRunning {
        CloseDecision::Close
    } else {
        CloseDecision::Ask
    }
}

/// 全部に停止を頼み、頼めなかったジョブの id を返す。
fn stop_all(
    host: &ToolsHost,
    job_ids: &[String],
    mode: StopMode,
    lock_wait: Duration,
) -> Vec<String> {
    job_ids
        .iter()
        .filter(|job_id| host.stop_job_within(job_id, mode, lock_wait).is_err())
        .cloned()
        .collect()
}

/// 閉じる・終了の要求を受けたときの扱いを決め、確認が要るなら画面に知らせて `true` を返す
/// (呼んだ側は要求を止める)。
fn intercept_close<R: Runtime>(app: &AppHandle<R>) -> bool {
    let state = app.state::<ToolsState>();
    // 先に開始を止めてから数える (開始の側は、数えられてから閉じる途中かを見る)。逆の順だと、数え
    // 終えた直後に始まったジョブを見落とす。開始の途中の数は、ジョブの一覧より先に読む: 一覧を読む
    // 間に開始が終われば一覧に載り、終わらなければ数に残っている。
    *lock(&state.closing_since) = Some(Instant::now());
    let starting = state.starting.load(Ordering::SeqCst);
    let job_ids = state.stoppable_ids();
    let on_close = load_settings(app)
        .map(|settings| settings.on_close)
        .unwrap_or_default();
    let decision = decide_close(
        job_ids.len() + starting,
        state.close_allowed.load(Ordering::SeqCst),
        state.close_handler_ready.load(Ordering::SeqCst),
        on_close,
        keeps_running_after_exit(),
    );
    match decision {
        CloseDecision::Close => false,
        CloseDecision::StopThenClose => {
            stop_all(
                &state.host,
                &job_ids,
                StopMode::Graceful,
                CLOSE_STOP_LOCK_WAIT,
            );
            false
        }
        CloseDecision::Ask => {
            let payload = CloseRequested {
                job_ids: job_ids.clone(),
                on_close,
                keeps_running_after_exit: keeps_running_after_exit(),
            };
            // 画面に知らせられなければ確認を出す相手がいないので、画面が無いときと同じに扱う。
            if app.emit(CLOSE_REQUESTED_EVENT, payload).is_ok() {
                // 閉じるのは利用者の答えを待ってからなので、その間の開始は止めない。
                *lock(&state.closing_since) = None;
                return true;
            }
            state.close_handler_ready.store(false, Ordering::SeqCst);
            if !keeps_running_after_exit() {
                stop_all(
                    &state.host,
                    &job_ids,
                    StopMode::Graceful,
                    CLOSE_STOP_LOCK_WAIT,
                );
            }
            false
        }
    }
}

/// ページを読み込み直した画面は確認を出す用意をやり直すので、前のページの申告を引き継がない
/// (引き継ぐと、受け取る相手のいない確認を待って閉じられなくなる)。
pub(crate) fn on_page_load<R: Runtime>(
    webview: &tauri::Webview<R>,
    payload: &tauri::webview::PageLoadPayload<'_>,
) {
    if payload.event() == tauri::webview::PageLoadEvent::Started
        && let Some(state) = webview.app_handle().try_state::<ToolsState>()
    {
        state.close_handler_ready.store(false, Ordering::SeqCst);
    }
}

pub(crate) fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event
        && intercept_close(window.app_handle())
    {
        api.prevent_close();
    }
}

/// 窓を通らない終了の要求 (アプリのメニューの終了など)。窓が残っているときだけ止められる。
pub(crate) fn on_exit_requested<R: Runtime>(app: &AppHandle<R>, api: &tauri::ExitRequestApi) {
    if !app.webview_windows().is_empty() && intercept_close(app) {
        api.prevent_exit();
    }
}

#[tauri::command]
pub(crate) async fn tools_list(
    app: AppHandle,
    state: State<'_, ToolsState>,
) -> ToolsResult<Vec<ToolSummary>> {
    let (host, settings) = (Arc::clone(&state.host), load_settings(&app)?);
    blocking(move || Ok(host.list_tools(external_dir(&settings).as_deref()))).await
}

#[tauri::command]
pub(crate) async fn tools_describe(
    app: AppHandle,
    state: State<'_, ToolsState>,
    tool_id: String,
) -> ToolsResult<Value> {
    let (host, settings) = (Arc::clone(&state.host), load_settings(&app)?);
    blocking(move || {
        let tool = host.resolve_tool(&tool_id, external_dir(&settings).as_deref())?;
        Ok(tool.describe.raw.clone())
    })
    .await
}

#[tauri::command]
pub(crate) async fn tools_validate(
    app: AppHandle,
    state: State<'_, ToolsState>,
    tool_id: String,
    values: Map<String, Value>,
    parent_job_id: Option<String>,
) -> ToolsResult<ValidateReport> {
    let (host, settings) = (Arc::clone(&state.host), load_settings(&app)?);
    blocking(move || {
        let external = external_dir(&settings);
        let resolver = |id: &str| registered_engine_path(&app, id);
        match parent_job_id {
            Some(parent) => {
                host.validate_restart(&tool_id, &values, &parent, external.as_deref(), &resolver)
            }
            None => {
                let tool = host.resolve_tool(&tool_id, external.as_deref())?;
                host.validate(&tool, &values, &resolver)
            }
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn tools_job_start(
    app: AppHandle,
    tool_id: String,
    values: Map<String, Value>,
    title: String,
    confirmed_overwrites: Vec<String>,
    uses: Option<Uses>,
    parent_job_id: Option<String>,
) -> ToolsResult<JobStarted> {
    let state = app.state::<ToolsState>();
    let host = Arc::clone(&state.host);
    // 先に数えてから閉じる途中かを見る。閉じる側は逆の順 (閉じると決めてから数を見る) なので、
    // どちらかが必ず相手に気付く。
    let _starting = Starting::begin(&state.starting);
    if state.is_closing() {
        return Err(ToolsError::new(
            ToolsErrorCode::AppClosing,
            "The app is closing",
        ));
    }
    let settings = load_settings(&app)?;
    let uses = uses.unwrap_or_default();
    let args = StartArgs {
        job_id: Uuid::new_v4().to_string(),
        tool_id,
        values,
        title,
        confirmed_overwrites,
        nnue_ids: uses.nnue_ids,
        parent_job_id,
        saved_engine_options: uses.saved_engine_options,
    };
    let (starter, resolver_app) = (Arc::clone(&host), app.clone());
    let started = blocking(move || {
        starter.start_job(args, external_dir(&settings).as_deref(), &|id| {
            registered_engine_path(&resolver_app, id)
        })
    })
    .await?;
    if let Ok((_, job, _)) = host.job_snapshot(&started.job_id) {
        lock(&state.active).insert(started.job_id.clone(), Seen::of(&job));
    }
    emit_job_updated(&app, &started.job_id);
    Ok(started)
}

#[tauri::command]
pub(crate) async fn tools_job_restart_plan(
    app: AppHandle,
    state: State<'_, ToolsState>,
    job_id: String,
) -> ToolsResult<RestartPlan> {
    let (host, settings) = (Arc::clone(&state.host), load_settings(&app)?);
    blocking(move || host.restart_plan(&job_id, external_dir(&settings).as_deref())).await
}

#[tauri::command]
pub(crate) async fn tools_job_list(
    state: State<'_, ToolsState>,
    limit: Option<usize>,
    before: Option<String>,
) -> ToolsResult<JobPage> {
    let host = Arc::clone(&state.host);
    blocking(move || Ok(host.list_jobs(limit.unwrap_or(50), before.as_deref()))).await
}

#[tauri::command]
pub(crate) async fn tools_job_get(
    state: State<'_, ToolsState>,
    job_id: String,
) -> ToolsResult<JobDetail> {
    let host = Arc::clone(&state.host);
    blocking(move || host.get_job(&job_id)).await
}

#[tauri::command]
pub(crate) async fn tools_job_log(
    state: State<'_, ToolsState>,
    job_id: String,
    stream: LogStream,
    cursor: Option<LogCursor>,
    max_bytes: Option<u64>,
) -> ToolsResult<LogChunk> {
    let host = Arc::clone(&state.host);
    blocking(move || {
        host.read_job_log(
            &job_id,
            stream,
            cursor,
            max_bytes.unwrap_or(DEFAULT_LOG_BYTES),
        )
    })
    .await
}

#[tauri::command]
pub(crate) async fn tools_job_stop(
    app: AppHandle,
    state: State<'_, ToolsState>,
    job_id: String,
    mode: StopMode,
) -> ToolsResult<()> {
    let host = Arc::clone(&state.host);
    let stopped_id = job_id.clone();
    blocking(move || host.stop_job(&job_id, mode)).await?;
    emit_job_updated(&app, &stopped_id);
    Ok(())
}

#[tauri::command]
pub(crate) async fn tools_job_mark_seen(
    state: State<'_, ToolsState>,
    job_ids: Vec<String>,
) -> ToolsResult<()> {
    let host = Arc::clone(&state.host);
    blocking(move || {
        host.mark_seen(&job_ids);
        Ok(())
    })
    .await
}

#[tauri::command]
pub(crate) async fn tools_job_remove(
    state: State<'_, ToolsState>,
    job_id: String,
) -> ToolsResult<()> {
    let host = Arc::clone(&state.host);
    blocking(move || host.remove_job(&job_id)).await
}

#[tauri::command]
pub(crate) async fn tools_reveal_path(
    app: AppHandle,
    state: State<'_, ToolsState>,
    job_id: String,
    target: RevealTarget,
    path: Option<String>,
) -> ToolsResult<()> {
    let path = state.host.reveal_path(&job_id, target, path.as_deref())?;
    app.opener()
        .reveal_item_in_dir(&path)
        .map_err(|error| io_error("Failed to reveal the path", error))
}

#[tauri::command]
pub(crate) async fn tools_engine_choices(
    app: AppHandle,
    state: State<'_, ToolsState>,
) -> ToolsResult<Vec<EngineChoice>> {
    let host = Arc::clone(&state.host);
    let bundled = blocking(move || Ok(host.bundled_engine().is_some())).await?;
    let mut choices = vec![EngineChoice {
        id: "bundled".to_owned(),
        display_name: "rshogi".to_owned(),
        available: bundled,
    }];
    let store = app
        .store("store.json")
        .map_err(|error| io_error("store", error))?;
    let registrations = engine_store::load_registrations(&*store)
        .map_err(|error| io_error("engine registrations", error))?;
    choices.extend(registrations.into_iter().map(|registration| EngineChoice {
        available: std::path::Path::new(&registration.path).is_file(),
        id: registration.id,
        display_name: registration.display_name,
    }));
    Ok(choices)
}

#[tauri::command]
pub(crate) async fn tools_nnue_paths(
    state: State<'_, ToolsState>,
    nnue_id: String,
) -> ToolsResult<NnuePaths> {
    let (nnue, progress) = state.host.nnue_paths(&nnue_id)?;
    Ok(NnuePaths {
        nnue_path: nnue.display().to_string(),
        progress_coeff_path: progress.map(|path| path.display().to_string()),
    })
}

/// 対局評価のジョブの、今までの対局の集計。
#[tauri::command]
pub(crate) async fn tools_match_summary(
    app: AppHandle,
    state: State<'_, ToolsState>,
    job_id: String,
) -> ToolsResult<MatchSummary> {
    let (host, settings) = (Arc::clone(&state.host), load_settings(&app)?);
    blocking(move || host.match_summary(&job_id, external_dir(&settings).as_deref())).await
}

#[tauri::command]
pub(crate) async fn tools_settings_get(app: AppHandle) -> ToolsResult<ToolsSettings> {
    load_settings(&app)
}

#[tauri::command]
pub(crate) async fn tools_settings_set(
    app: AppHandle,
    settings: ToolsSettings,
) -> ToolsResult<ToolsSettings> {
    let store = app
        .store("store.json")
        .map_err(|error| io_error("store", error))?;
    let value = serde_json::to_value(&settings).map_err(|error| io_error("settings", error))?;
    store.set(SETTINGS_KEY, value);
    store.save().map_err(|error| io_error("store", error))?;
    Ok(settings)
}

#[tauri::command]
pub(crate) async fn tools_platform() -> ToolsResult<Platform> {
    Ok(Platform {
        keeps_running_after_exit: keeps_running_after_exit(),
    })
}

/// 画面が、閉じる前の確認 (`tools://close-requested`) を受け取れるようになったことを知らせる。
#[tauri::command]
pub(crate) async fn tools_close_handler_ready(
    state: State<'_, ToolsState>,
    ready: bool,
) -> ToolsResult<()> {
    state.close_handler_ready.store(ready, Ordering::SeqCst);
    Ok(())
}

/// 実行中の全部のジョブに停止を頼み、頼んだジョブの id を返す。頼めなかったジョブがあれば、ほかの
/// ジョブには頼んだうえで失敗を返す (`detail` は頼めなかったジョブの id の JSON の配列)。
#[tauri::command]
pub(crate) async fn tools_close_stop_all(
    state: State<'_, ToolsState>,
    mode: StopMode,
) -> ToolsResult<Vec<String>> {
    let host = Arc::clone(&state.host);
    let job_ids = state.stoppable_ids();
    blocking(move || {
        let failed = stop_all(&host, &job_ids, mode, CLOSE_STOP_LOCK_WAIT * 20);
        if failed.is_empty() {
            Ok(job_ids)
        } else {
            Err(ToolsError::with_detail(
                ToolsErrorCode::StopFailed,
                "Some jobs could not be asked to stop",
                serde_json::to_string(&failed).unwrap_or_default(),
            ))
        }
    })
    .await
}

/// 確認を済ませた画面から呼ぶ。ジョブを残したまま閉じられるのは、それが続くと確かめた OS だけ。
#[tauri::command]
pub(crate) async fn tools_close_proceed(
    window: Window,
    state: State<'_, ToolsState>,
) -> ToolsResult<()> {
    // 先に閉じると決めてから数を見る (開始の側は逆の順)。
    state.close_allowed.store(true, Ordering::SeqCst);
    let busy = state.starting.load(Ordering::SeqCst) > 0
        || (!keeps_running_after_exit() && !state.stoppable_ids().is_empty());
    if busy {
        state.close_allowed.store(false, Ordering::SeqCst);
        return Err(ToolsError::new(
            ToolsErrorCode::JobsStillRunning,
            "Jobs are still running and cannot outlive the app on this OS",
        ));
    }
    window.destroy().map_err(|error| {
        // 閉じられなかった窓で、次の閉じる操作が確認なしに通らないようにする。
        state.close_allowed.store(false, Ordering::SeqCst);
        io_error("Failed to close the window", error)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn close_asks_only_when_jobs_run_and_the_screen_can_ask() {
        use CloseDecision::{Ask, Close, StopThenClose};
        let decide = decide_close;
        assert_eq!(decide(0, false, true, OnClose::Ask, false), Close);
        assert_eq!(decide(0, false, false, OnClose::Stop, true), Close);
        assert_eq!(decide(2, true, true, OnClose::Ask, false), Close);
        assert_eq!(decide(2, false, false, OnClose::Ask, false), StopThenClose);
        assert_eq!(decide(2, false, false, OnClose::Ask, true), Close);
        assert_eq!(decide(2, false, true, OnClose::Ask, true), Ask);
        assert_eq!(decide(2, false, true, OnClose::Stop, true), Ask);
        assert_eq!(decide(2, false, true, OnClose::KeepRunning, true), Close);
        assert_eq!(decide(2, false, true, OnClose::KeepRunning, false), Ask);
    }

    #[test]
    fn settings_default_when_missing_and_keep_every_key() {
        let settings: ToolsSettings = serde_json::from_value(serde_json::json!({})).unwrap();
        assert_eq!(settings, ToolsSettings::default());
        assert_eq!(
            serde_json::to_value(&settings).unwrap(),
            serde_json::json!({ "external_tools_dir": null, "prefer_external": [], "on_close": "ask" })
        );
    }
}
