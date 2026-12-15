//! ジョブ 1 件の見張り: lock を握り、ツールを起動し、停止の指示を読み、終わりを `result.json` に残す。

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::files::{
    CONTROL_FILE, Control, JobResult, LogGenerations, REQUEST_FILE, RESULT_FILE, Request,
    RunnerPhase, RunnerState, SCHEMA, STATE_FILE, STATUS_FILE, STOP_FILE, StopMode, read_json,
    read_json_value, write_json_replace,
};
use crate::joblog::{DEFAULT_LOG_MAX_BYTES, LogStream, RotatingLog};
use crate::lock;
use crate::process::{self, Supervisor};
use crate::time::now_rfc3339;

const LOCK_ATTEMPTS: u32 = 5;
const LOCK_RETRY: Duration = Duration::from_millis(100);
/// ツールの終了後、パイプの残りを読み切るのを待つ上限。子孫が書き口を持ち続けると終わらない。
const DRAIN_LIMIT: Duration = Duration::from_secs(2);

#[derive(Debug, Clone)]
pub struct RunnerOptions {
    pub log_max_bytes: u64,
    pub poll_interval: Duration,
    pub heartbeat_interval: Duration,
}

impl Default for RunnerOptions {
    fn default() -> Self {
        Self {
            log_max_bytes: DEFAULT_LOG_MAX_BYTES,
            poll_interval: Duration::from_millis(200),
            heartbeat_interval: Duration::from_secs(5),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum RunExit {
    /// `result.json` を書いて終わった。
    Finished,
    /// 他の runner が lock を握っていたので、何もしなかった。
    LockUnavailable,
    /// ジョブのディレクトリを扱えず、記録も残せなかった。
    Failed(String),
}

struct StateFile {
    path: PathBuf,
    state: RunnerState,
}

impl StateFile {
    fn update(&mut self, change: impl FnOnce(&mut RunnerState)) {
        change(&mut self.state);
        self.state.updated_at = now_rfc3339();
        let _ = write_json_replace(&self.path, &self.state, false);
    }
}

fn update_state(state: &Arc<Mutex<StateFile>>, change: impl FnOnce(&mut RunnerState)) {
    state
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .update(change);
}

fn acquire_lock(job_dir: &Path) -> Result<Option<File>, String> {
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

fn pump(mut pipe: impl Read + Send + 'static, mut log: RotatingLog) -> Receiver<()> {
    let (done, finished) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            match pipe.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(read) => log.write(&buffer[..read]),
            }
        }
        let _ = done.send(());
    });
    finished
}

fn wait_drained(streams: &[Receiver<()>], limit: Duration) -> bool {
    let deadline = Instant::now() + limit;
    streams.iter().all(|stream| {
        stream
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .is_ok()
    })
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

fn supervise(
    job_dir: &Path,
    options: &RunnerOptions,
    state: &Arc<Mutex<StateFile>>,
    supervisor: &mut Supervisor,
    tool: &mut Child,
) -> (Option<ExitStatus>, bool) {
    let mut stop: Option<StopMode> = None;
    let mut killed = false;
    let mut last_heartbeat = Instant::now();
    loop {
        match tool.try_wait() {
            Ok(Some(status)) => return (Some(status), killed),
            Ok(None) => {}
            Err(_) => {
                supervisor.kill_all(tool);
                return (tool.wait().ok(), true);
            }
        }
        let target = stop.max(requested_stop(job_dir));
        if target != stop {
            if stop.is_none() {
                let _ = File::create(job_dir.join(STOP_FILE));
            }
            if target == Some(StopMode::Force) {
                supervisor.kill_all(tool);
                killed = true;
            }
            stop = target;
            update_state(state, |state| {
                state.phase = RunnerPhase::Stopping;
                state.stop = stop;
            });
            last_heartbeat = Instant::now();
        }
        supervisor.observe();
        if last_heartbeat.elapsed() >= options.heartbeat_interval {
            update_state(state, |_| {});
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
            });
        }),
    )
}

/// 呼んだスレッドが runner の寿命になる (Linux ではこのスレッドが終わるとツールも終わる)。
pub fn run_job(job_dir: &Path, options: &RunnerOptions) -> RunExit {
    let lock = match acquire_lock(job_dir) {
        Ok(Some(lock)) => lock,
        Ok(None) => return RunExit::LockUnavailable,
        Err(error) => return RunExit::Failed(error),
    };
    if job_dir.join(RESULT_FILE).exists() {
        return RunExit::Failed("the job already has a result".to_owned());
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
    update_state(&state, |_| {});

    let mut finish = Finish {
        killed: false,
        status: None,
        leftover: Vec::new(),
        started_at: None,
        start_error: None,
    };
    match start_tool(job_dir, options, &state) {
        Ok((mut supervisor, mut tool, streams)) => {
            finish.started_at = Some(now_rfc3339());
            let tool_pid = tool.id();
            let start_id = process::start_id(tool_pid);
            update_state(&state, |state| {
                state.phase = RunnerPhase::Running;
                state.tool_pid = Some(tool_pid);
                state.tool_started_at = finish.started_at.clone();
                state.tool_start_id = start_id;
            });
            let (status, killed) = supervise(job_dir, options, &state, &mut supervisor, &mut tool);
            finish.status = status;
            finish.killed = killed;
            let drained = !killed && wait_drained(&streams, DRAIN_LIMIT);
            finish.leftover = supervisor.reap_leftovers(drained);
            if !drained {
                wait_drained(&streams, DRAIN_LIMIT);
            }
        }
        Err(error) => finish.start_error = Some(error),
    }

    let result = build_result(job_dir, finish);
    let written = write_json_replace(&job_dir.join(RESULT_FILE), &result, true);
    update_state(&state, |state| state.phase = RunnerPhase::Finished);
    drop(lock);
    match written {
        Ok(()) => RunExit::Finished,
        Err(error) => RunExit::Failed(format!("failed to write the result: {error}")),
    }
}

type Started = (Supervisor, Child, [Receiver<()>; 2]);

fn start_tool(
    job_dir: &Path,
    options: &RunnerOptions,
    state: &Arc<Mutex<StateFile>>,
) -> Result<Started, String> {
    let request: Request = read_json(&job_dir.join(REQUEST_FILE))
        .ok_or_else(|| "The job request is missing or unreadable".to_owned())?;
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
    Ok((supervisor, tool, streams))
}
