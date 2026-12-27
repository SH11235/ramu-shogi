//! ジョブ 1 件の見張り: lock を握り、ツールを起動し、停止の指示を読み、終わりを `result.json` に残す。

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde_json::Value;

use crate::catalog::sha256_file;
use crate::files::{
    CONTROL_FILE, Control, JobResult, LogGenerations, REQUEST_FILE, RESULT_FILE, Request,
    RunnerPhase, RunnerState, SCHEMA, STATE_FILE, STATUS_FILE, STOP_FILE, StopMode, read_json,
    read_json_value, write_json_replace,
};
use crate::joblog::{DEFAULT_LOG_MAX_BYTES, LogStream, RotatingLog};
use crate::judge::within_launch_grace;
use crate::lock;
use crate::process::Supervisor;
use crate::time::{monotonic_ms, now_rfc3339};

const LOCK_ATTEMPTS: u32 = 5;
const LOCK_RETRY: Duration = Duration::from_millis(100);
/// ツールの終了後、パイプの残りを読み切るのを待つ上限。子孫が書き口を持ち続けると終わらない。
const DRAIN_LIMIT: Duration = Duration::from_secs(2);

#[derive(Debug, Clone)]
pub struct RunnerOptions {
    pub log_max_bytes: u64,
    pub poll_interval: Duration,
    pub heartbeat_interval: Duration,
    /// 強制停止の後、ツールが消えるのを待つ上限。
    pub kill_wait: Duration,
}

impl Default for RunnerOptions {
    fn default() -> Self {
        Self {
            log_max_bytes: DEFAULT_LOG_MAX_BYTES,
            poll_interval: Duration::from_millis(200),
            heartbeat_interval: Duration::from_secs(5),
            kill_wait: Duration::from_secs(10),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum RunExit {
    /// `result.json` を書いて終わった。
    Finished,
    /// 他の runner が lock を握っていたので、何もしなかった。
    LockUnavailable,
    /// 起動の猶予を過ぎていた (アプリはもう「中断された」とみなしている) ので、何もしなかった。
    LaunchExpired,
    /// ジョブのディレクトリを扱えず、記録も残せなかった。
    Failed(String),
}

struct StateFile {
    path: PathBuf,
    state: RunnerState,
}

impl StateFile {
    fn update(&mut self, change: impl FnOnce(&mut RunnerState)) -> io::Result<()> {
        change(&mut self.state);
        self.state.updated_at = now_rfc3339();
        write_json_replace(&self.path, &self.state, false)
    }
}

fn update_state(
    state: &Arc<Mutex<StateFile>>,
    change: impl FnOnce(&mut RunnerState),
) -> io::Result<()> {
    state
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .update(change)
}

pub fn acquire_lock(job_dir: &Path) -> Result<Option<File>, String> {
    // 状態を確かめる側が一瞬だけ lock を握るので、その間に当たっても起動をあきらめない。
    for attempt in 0..LOCK_ATTEMPTS {
        match lock::acquire(job_dir) {
            Ok(Some(file)) => return Ok(Some(file)),
            Ok(None) => {}
            Err(error) => return Err(format!("failed to lock the job directory: {error}")),
        }
        if attempt + 1 < LOCK_ATTEMPTS {
            std::thread::sleep(LOCK_RETRY);
        }
    }
    Ok(None)
}

/// 読み切ったら、ログに書けずに捨てた量を知らせる。
fn pump(mut pipe: impl Read + Send + 'static, mut log: RotatingLog) -> Receiver<u64> {
    let (done, finished) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            match pipe.read(&mut buffer) {
                Ok(0) => break,
                Ok(read) => log.write(&buffer[..read]),
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                // 終わりまで読めなかったときは完了を知らせず、待つ側に欠けを気付かせる。
                Err(_) => return,
            }
        }
        let _ = done.send(log.lost_bytes());
    });
    finished
}

/// パイプを読み切ったかを、流れごとに覚える (待ち直すときに、済んだ流れをもう一度待たない)。
struct Drain {
    pending: Vec<Receiver<u64>>,
    broken: bool,
    /// 読み切った流れのうち、ログに書けずに捨てた量の合計。
    lost: u64,
}

impl Drain {
    fn new(streams: impl IntoIterator<Item = Receiver<u64>>) -> Self {
        Self {
            pending: streams.into_iter().collect(),
            broken: false,
            lost: 0,
        }
    }

    /// 全部の流れを終わりまで読めたら `true`。
    fn wait(&mut self, limit: Duration) -> bool {
        let deadline = Instant::now() + limit;
        let mut broken = self.broken;
        let mut lost = self.lost;
        self.pending.retain(|stream| {
            match stream.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(bytes) => {
                    lost = lost.saturating_add(bytes);
                    false
                }
                Err(RecvTimeoutError::Timeout) => true,
                Err(RecvTimeoutError::Disconnected) => {
                    broken = true;
                    false
                }
            }
        });
        self.broken = broken;
        self.lost = lost;
        self.pending.is_empty() && !self.broken
    }
}

fn exit_signal(status: &ExitStatus) -> Option<i32> {
    #[cfg(unix)]
    {
        std::os::unix::process::ExitStatusExt::signal(status)
    }
    #[cfg(not(unix))]
    {
        let _ = status;
        None
    }
}

fn describe_exit(status: Option<&ExitStatus>) -> String {
    match status {
        Some(status) => match (status.code(), exit_signal(status)) {
            (Some(code), _) => format!("exit code {code}"),
            (None, Some(signal)) => format!("signal {signal}"),
            (None, None) => "unknown exit status".to_owned(),
        },
        None => "unknown exit status".to_owned(),
    }
}

struct Finish {
    killed: bool,
    status: Option<ExitStatus>,
    leftover: Vec<u32>,
    started_at: Option<String>,
    start_error: Option<String>,
    /// 結果そのものは変えないが、記録に残す不具合 (ログの欠け・残ったプロセスなど)。
    notes: Vec<String>,
}

fn build_result(job_dir: &Path, finish: Finish) -> JobResult {
    let tool_status = read_json_value(&job_dir.join(STATUS_FILE));
    let field = |name: &str| {
        tool_status
            .as_ref()
            .and_then(|status| status.get(name))
            .cloned()
    };
    let tool_outcome = field("outcome")
        .and_then(|value| value.as_str().map(str::to_owned))
        .filter(|outcome| matches!(outcome.as_str(), "completed" | "stopped" | "failed"));
    let tool_error = field("error").and_then(|value| value.as_str().map(str::to_owned));
    let (outcome, error) = if let Some(error) = finish.start_error {
        ("failed".to_owned(), Some(error))
    } else if finish.killed {
        ("killed".to_owned(), tool_error)
    } else if let Some(outcome) = tool_outcome.clone() {
        (outcome, tool_error)
    } else {
        (
            "failed".to_owned(),
            Some(format!(
                "The tool exited without writing its final status ({})",
                describe_exit(finish.status.as_ref())
            )),
        )
    };
    let error = match (error, finish.notes.is_empty()) {
        (error, true) => error,
        (None, false) => Some(finish.notes.join("; ")),
        (Some(error), false) => Some(format!("{error}; {}", finish.notes.join("; "))),
    };
    JobResult {
        schema: SCHEMA,
        outcome,
        exit_code: finish.status.as_ref().and_then(ExitStatus::code),
        signal: finish.status.as_ref().and_then(exit_signal),
        tool_outcome,
        error,
        leftover_processes: finish.leftover,
        artifacts: match field("artifacts") {
            Some(Value::Array(artifacts)) => artifacts,
            _ => Vec::new(),
        },
        resumable: field("resumable")
            .and_then(|value| value.as_bool())
            .unwrap_or(false),
        started_at: finish.started_at,
        finished_at: now_rfc3339(),
    }
}

fn requested_stop(job_dir: &Path) -> Option<StopMode> {
    read_json::<Control>(&job_dir.join(CONTROL_FILE)).map(|control| control.stop)
}

/// 停止の段階は `graceful → force` の向きにしか進めない。
fn next_stop(current: Option<StopMode>, requested: Option<StopMode>) -> Option<StopMode> {
    current.max(requested)
}

/// ツールと子孫を終わらせる手段。
pub trait Terminator {
    fn kill_all(&mut self, tool: &mut Child) -> io::Result<()>;
    fn observe(&mut self);
}

impl Terminator for Supervisor {
    fn kill_all(&mut self, tool: &mut Child) -> io::Result<()> {
        Supervisor::kill_all(self, tool)
    }

    fn observe(&mut self) {
        Supervisor::observe(self);
    }
}

#[derive(Debug)]
pub struct Supervised {
    /// 終了を受け取れなかったときは `None`。
    pub status: Option<ExitStatus>,
    pub killed: bool,
    /// 強制停止の後、上限まで待ってもツールが消えなかった。
    pub stuck: bool,
}

/// ツールが終わるまで、停止の指示を読んで伝える。`record` は停止の段階が進んだときと、定期の
/// 生存の印のたびに、今の段階で呼ばれる。`kill_now` なら最初から強制停止として扱う。
pub fn supervise(
    job_dir: &Path,
    options: &RunnerOptions,
    record: &mut dyn FnMut(Option<StopMode>),
    terminator: &mut dyn Terminator,
    tool: &mut Child,
    kill_now: bool,
) -> Supervised {
    let mut stop: Option<StopMode> = None;
    let mut killed_at = kill_now.then(Instant::now);
    let mut last_heartbeat = Instant::now();
    loop {
        match tool.try_wait() {
            Ok(Some(status)) => {
                return Supervised {
                    status: Some(status),
                    killed: killed_at.is_some(),
                    stuck: false,
                };
            }
            Ok(None) => {}
            // 終わったかを確かめられないツールは見張れないので、強制停止に切り替える。
            Err(_) => {
                killed_at.get_or_insert_with(Instant::now);
            }
        }
        if let Some(at) = killed_at {
            if at.elapsed() >= options.kill_wait {
                return Supervised {
                    status: None,
                    killed: true,
                    stuck: true,
                };
            }
            let _ = terminator.kill_all(tool);
        } else {
            let wanted = next_stop(stop, requested_stop(job_dir));
            if wanted != stop {
                let stop_file = job_dir.join(STOP_FILE);
                let told = stop_file.exists() || File::create(&stop_file).is_ok();
                if wanted == Some(StopMode::Force) {
                    let _ = terminator.kill_all(tool);
                    killed_at = Some(Instant::now());
                }
                // 停止要求のファイルを置けなかったら段階を進めず、次の回にやり直す。
                if told || killed_at.is_some() {
                    stop = wanted;
                    record(stop);
                    last_heartbeat = Instant::now();
                }
            }
        }
        terminator.observe();
        if last_heartbeat.elapsed() >= options.heartbeat_interval {
            record(stop);
            last_heartbeat = Instant::now();
        }
        std::thread::sleep(options.poll_interval);
    }
}

fn open_log(
    job_dir: &Path,
    stream: LogStream,
    options: &RunnerOptions,
    state: &Arc<Mutex<StateFile>>,
) -> RotatingLog {
    let state = Arc::clone(state);
    RotatingLog::create(
        job_dir.join(stream.file_name()),
        options.log_max_bytes,
        Box::new(move |generation| {
            update_state(&state, |state| match stream {
                LogStream::Stdout => state.log_generations.stdout = generation,
                LogStream::Stderr => state.log_generations.stderr = generation,
            })
            .is_ok()
        }),
    )
}

/// runner が落ちた後、終わらせられなかった子孫を記録に残す。結果がまだ無ければ、失敗として書く。
pub fn record_leftover(job_dir: &Path, pids: &[u32]) {
    let path = job_dir.join(RESULT_FILE);
    let pids = pids.iter().copied().filter(|&pid| pid != 0);
    let result = match read_json::<JobResult>(&path) {
        Some(mut result) => {
            result.leftover_processes.extend(pids);
            result
        }
        None => JobResult {
            schema: SCHEMA,
            outcome: "failed".to_owned(),
            exit_code: None,
            signal: None,
            tool_outcome: None,
            error: Some(
                "The runner stopped unexpectedly and some of its processes could not be ended"
                    .to_owned(),
            ),
            leftover_processes: pids.collect(),
            artifacts: Vec::new(),
            resumable: false,
            started_at: None,
            finished_at: now_rfc3339(),
        },
    };
    let _ = write_json_replace(&path, &result, true);
}

/// 呼んだスレッドが runner の寿命になる (Linux ではこのスレッドが終わるとツールも終わる)。
pub fn run_job(job_dir: &Path, options: &RunnerOptions) -> RunExit {
    match acquire_lock(job_dir) {
        Ok(Some(lock)) => run_job_locked(job_dir, options, lock),
        Ok(None) => RunExit::LockUnavailable,
        Err(error) => RunExit::Failed(error),
    }
}

/// `lock` は、このジョブの `runner.lock` を握ったファイル。
pub fn run_job_locked(job_dir: &Path, options: &RunnerOptions, lock: File) -> RunExit {
    if job_dir.join(RESULT_FILE).exists() {
        return RunExit::Failed("the job already has a result".to_owned());
    }
    let request: Option<Request> = read_json(&job_dir.join(REQUEST_FILE));
    // lock を取った後に確かめる。先に確かめると、アプリが「中断された」と見た後に動き出す隙が残る。
    if let Some(request) = &request
        && !within_launch_grace(request, SystemTime::now(), monotonic_ms())
    {
        return RunExit::LaunchExpired;
    }

    let started_at = now_rfc3339();
    let state = Arc::new(Mutex::new(StateFile {
        path: job_dir.join(STATE_FILE),
        state: RunnerState {
            schema: SCHEMA,
            phase: RunnerPhase::Starting,
            runner_pid: std::process::id(),
            tool_pid: None,
            tool_started_at: None,
            tool_start_id: None,
            started_at: started_at.clone(),
            updated_at: started_at,
            stop: None,
            log_generations: LogGenerations::default(),
        },
    }));

    let mut finish = Finish {
        killed: false,
        status: None,
        leftover: Vec::new(),
        started_at: None,
        start_error: None,
        notes: Vec::new(),
    };
    // 状態を残せないままツールを動かすと、runner が落ちたときにツールを見つける手掛かりが無い。
    let started = update_state(&state, |_| {})
        .map_err(|error| format!("Failed to record the runner state: {error}"))
        .and_then(|()| request.ok_or_else(|| "The job request is missing or unreadable".to_owned()))
        .and_then(|request| start_tool(job_dir, &request, options, &state));
    match started {
        Ok((mut supervisor, mut tool, mut drain)) => {
            finish.started_at = Some(now_rfc3339());
            let tool_pid = tool.id();
            let start_id = crate::process::start_id(tool_pid);
            let recorded = update_state(&state, |state| {
                state.phase = RunnerPhase::Running;
                state.tool_pid = Some(tool_pid);
                state.tool_started_at = finish.started_at.clone();
                state.tool_start_id = start_id;
            });
            if let Err(error) = &recorded {
                finish.start_error = Some(format!("Failed to record the tool process: {error}"));
            }
            let mut record = |stop: Option<StopMode>| {
                let _ = update_state(&state, |state| {
                    if stop.is_some() {
                        state.phase = RunnerPhase::Stopping;
                        state.stop = stop;
                    }
                });
            };
            let supervised = supervise(
                job_dir,
                options,
                &mut record,
                &mut supervisor,
                &mut tool,
                recorded.is_err(),
            );
            finish.status = supervised.status;
            finish.killed = supervised.killed;
            if supervised.stuck {
                finish.leftover.push(tool_pid);
                finish
                    .notes
                    .push("The tool did not exit after the forced stop".to_owned());
            } else {
                supervisor.tool_exited();
            }
            let drained = !supervised.killed && drain.wait(DRAIN_LIMIT);
            let leftovers = supervisor.reap_leftovers(drained);
            finish.leftover.extend(leftovers.pids);
            if let Some(error) = leftovers.scan_error {
                finish
                    .notes
                    .push(format!("Leftover processes could not be checked: {error}"));
            }
            if !drained && !drain.wait(DRAIN_LIMIT) {
                finish
                    .notes
                    .push("Part of the tool's output could not be read into the logs".to_owned());
            }
            if drain.lost > 0 {
                finish.notes.push(format!(
                    "{} bytes of the tool's output could not be written to the logs",
                    drain.lost
                ));
            }
        }
        Err(error) => finish.start_error = Some(error),
    }

    let result = build_result(job_dir, finish);
    // 結果を残せなかったジョブを「終わった」と書くと、結果の無い終了になる。
    let written = write_json_replace(&job_dir.join(RESULT_FILE), &result, true);
    if written.is_ok() {
        let _ = update_state(&state, |state| state.phase = RunnerPhase::Finished);
    }
    drop(lock);
    match written {
        Ok(()) => RunExit::Finished,
        Err(error) => RunExit::Failed(format!("failed to write the result: {error}")),
    }
}

type Started = (Supervisor, Child, Drain);

fn start_tool(
    job_dir: &Path,
    request: &Request,
    options: &RunnerOptions,
    state: &Arc<Mutex<StateFile>>,
) -> Result<Started, String> {
    // 検証してから起動するまでの間に実行ファイルが入れ替わっていたら、検証していないものを動かさない。
    let actual = sha256_file(Path::new(&request.tool.program))
        .map_err(|error| format!("Failed to start the tool: {error}"))?;
    if actual != request.tool.sha256 {
        return Err("The tool executable changed after it was validated".to_owned());
    }
    let mut supervisor = Supervisor::new()
        .map_err(|error| format!("Failed to prepare process supervision: {error}"))?;
    let _ = fs::remove_file(job_dir.join(STOP_FILE));
    let mut command = Command::new(&request.tool.program);
    command
        .args(&request.argv)
        .current_dir(&request.cwd)
        .envs(&request.env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut tool = supervisor
        .spawn(&mut command)
        .map_err(|error| format!("Failed to start the tool: {error}"))?;
    let streams = [
        (
            tool.stdout
                .take()
                .map(|pipe| Box::new(pipe) as Box<dyn Read + Send>),
            LogStream::Stdout,
        ),
        (
            tool.stderr
                .take()
                .map(|pipe| Box::new(pipe) as Box<dyn Read + Send>),
            LogStream::Stderr,
        ),
    ]
    .map(|(pipe, stream)| {
        let log = open_log(job_dir, stream, options, state);
        pump(pipe.unwrap_or_else(|| Box::new(std::io::empty())), log)
    });
    Ok((supervisor, tool, Drain::new(streams)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drain_waits_again_only_for_the_streams_that_are_still_open() {
        let (done, finished) = mpsc::channel();
        let (held, open) = mpsc::channel::<u64>();
        done.send(3).unwrap();
        let short = Duration::from_millis(30);

        let mut drain = Drain::new([finished, open]);
        assert!(!drain.wait(short));
        assert!(!drain.wait(short), "the finished stream is not asked twice");
        held.send(4).unwrap();
        assert!(drain.wait(short));
        assert_eq!(drain.lost, 7, "the bytes each stream could not log add up");

        let (done, finished) = mpsc::channel();
        let (held, open) = mpsc::channel::<u64>();
        done.send(0).unwrap();
        let mut drain = Drain::new([open, finished]);
        assert!(!drain.wait(short));
        drop(held);
        assert!(
            !drain.wait(short),
            "a reader that died did not read to the end"
        );
    }

    #[test]
    fn stop_only_moves_from_graceful_to_force() {
        use StopMode::{Force, Graceful};
        assert_eq!(next_stop(None, None), None);
        assert_eq!(next_stop(None, Some(Graceful)), Some(Graceful));
        assert_eq!(next_stop(Some(Graceful), Some(Force)), Some(Force));
        assert_eq!(next_stop(Some(Force), Some(Graceful)), Some(Force));
        assert_eq!(next_stop(Some(Force), None), Some(Force));
    }
}
