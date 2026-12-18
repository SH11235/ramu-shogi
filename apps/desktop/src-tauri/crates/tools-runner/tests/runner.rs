//! runner を試験用のツールで動かし、ジョブのディレクトリに残る記録と、プロセスの後始末を確かめる。

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime};

use ramu_tools_runner::catalog::sha256_file;

use ramu_tools_runner::files::{
    CONTROL_FILE, Control, JobResult, LOCK_FILE, REQUEST_FILE, RESULT_FILE, Request, RequestTool,
    Resources, RunnerPhase, RunnerState, SCHEMA, STATE_FILE, STATUS_FILE, STOP_FILE, StopMode,
    read_json, read_json_value, write_json_replace,
};
use ramu_tools_runner::joblog::{LogCursor, LogStream, read_log};
use ramu_tools_runner::judge::{JobState, snapshot};
use ramu_tools_runner::lock::{self, LockProbe};
use ramu_tools_runner::process;
use ramu_tools_runner::runner::{RunnerOptions, Terminator, supervise};
use ramu_tools_runner::time::{format_rfc3339, now_rfc3339};

const RUNNER: &str = env!("CARGO_BIN_EXE_ramu-tools-runner");
const FAKE_TOOL: &str = env!("CARGO_BIN_EXE_fake_tool");
/// ツールに渡す引数の中で、ジョブのディレクトリの `child.pid` に置き換える目印。
const CHILD_PID_FILE: &str = "{child.pid}";
/// 同じく、ツールが終わるのを止めておくファイル (`Job::release` が作る) に置き換える目印。
const HOLD_FILE: &str = "{hold}";

fn fake_tool_sha256() -> String {
    static HASH: OnceLock<String> = OnceLock::new();
    HASH.get_or_init(|| sha256_file(Path::new(FAKE_TOOL)).unwrap())
        .clone()
}
const LIMIT: Duration = Duration::from_secs(60);

fn wait_for<T>(what: &str, mut probe: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + LIMIT;
    loop {
        if let Some(value) = probe() {
            return value;
        }
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// 試験が途中で失敗しても、起動したプロセスとディレクトリを残さない。
struct Job {
    dir: PathBuf,
    children: Vec<Child>,
    /// 自分の子でないプロセス。PID と開始時刻の両方が合うものだけを片付ける。
    tracked: Vec<(u32, String)>,
}

impl Job {
    fn new(name: &str, tool_args: &[&str]) -> Self {
        Self::created_at(name, tool_args, SystemTime::now())
    }

    fn created_at(name: &str, tool_args: &[&str], created: SystemTime) -> Self {
        let dir = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("runner-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let mut argv: Vec<String> = tool_args
            .iter()
            .map(|arg| {
                arg.replace(CHILD_PID_FILE, &dir.join("child.pid").display().to_string())
                    .replace(HOLD_FILE, &dir.join("hold").display().to_string())
            })
            .collect();
        argv.push(format!(
            "--job-status-file={}",
            dir.join(STATUS_FILE).display()
        ));
        argv.push(format!("--job-stop-file={}", dir.join(STOP_FILE).display()));
        let request = Request {
            schema: SCHEMA,
            job_id: name.to_owned(),
            created_at: format_rfc3339(created),
            created_mono_ms: None,
            title: name.to_owned(),
            tool: RequestTool {
                id: "bundled:fake_tool".to_owned(),
                name: "fake_tool".to_owned(),
                program: FAKE_TOOL.to_owned(),
                sha256: fake_tool_sha256(),
                bundle_id: None,
                rshogi_commit: None,
            },
            argv,
            cwd: dir.display().to_string(),
            env: Default::default(),
            values: Default::default(),
            plan: serde_json::Value::Null,
            resources: Resources::default(),
            parent_job_id: None,
            saved_engine_options: None,
        };
        write_json_replace(&dir.join(REQUEST_FILE), &request, true).unwrap();
        Self {
            dir,
            children: Vec::new(),
            tracked: Vec::new(),
        }
    }

    /// `--hold-file` で止めてあるツールを終わらせる。
    fn release(&self) {
        fs::write(self.path("hold"), "").unwrap();
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    fn start_runner(&mut self, extra: &[&str]) -> usize {
        let child = Command::new(RUNNER)
            .arg(&self.dir)
            .args(extra)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        self.children.push(child);
        self.children.len() - 1
    }

    fn state(&self) -> Option<RunnerState> {
        read_json(&self.path(STATE_FILE))
    }

    /// runner は結果を書いた後に状態を書き終えるので、そこまで待ってから読む。
    fn final_state(&self) -> RunnerState {
        wait_for("the runner to finish", || {
            self.state()
                .filter(|state| state.phase == RunnerPhase::Finished)
        })
    }

    fn judged(&self) -> JobState {
        snapshot(&self.dir, SystemTime::now()).state
    }

    fn wait_running(&self) -> RunnerState {
        wait_for("the tool to report progress", || {
            let state = self.state().filter(|state| state.tool_pid.is_some())?;
            let status = read_json_value(&self.path(STATUS_FILE))?;
            (status["state"] == "running").then_some(state)
        })
    }

    fn wait_result(&self) -> JobResult {
        wait_for("result.json", || read_json(&self.path(RESULT_FILE)))
    }

    fn request_stop(&self, stop: StopMode) {
        let control = Control {
            schema: SCHEMA,
            stop,
            at: now_rfc3339(),
        };
        write_json_replace(&self.path(CONTROL_FILE), &control, false).unwrap();
    }

    fn recorded_child(&self) -> Option<(u32, String)> {
        let text = fs::read_to_string(self.path("child.pid")).ok()?;
        let (pid, start_id) = text.trim().split_once(' ')?;
        Some((pid.parse().ok()?, start_id.to_owned()))
    }

    fn child(&self) -> (u32, String) {
        wait_for("the tool's child", || self.recorded_child())
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        let mut tracked = std::mem::take(&mut self.tracked);
        tracked.extend(
            self.state()
                .and_then(|state| Some((state.tool_pid?, state.tool_start_id?))),
        );
        tracked.extend(self.recorded_child());
        for child in &mut self.children {
            let _ = child.kill();
            let _ = child.wait();
        }
        for (pid, start_id) in tracked {
            let _ = process::kill_verified(pid, &start_id);
        }
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn wait_gone((pid, start_id): &(u32, String)) {
    wait_for("the process to exit", || {
        (!process::is_alive_with(*pid, start_id)).then_some(())
    });
}

fn tool_of(state: &RunnerState) -> (u32, String) {
    (
        state.tool_pid.unwrap(),
        state.tool_start_id.clone().unwrap(),
    )
}

fn wait_exit(child: &mut Child) -> Option<i32> {
    wait_for("the process to exit", || child.try_wait().unwrap()).code()
}

#[test]
fn completed_job_leaves_result_state_and_logs() {
    let mut job = Job::new("completed", &["--seconds=0.1", "--hold-file={hold}"]);
    let runner = job.start_runner(&[]);
    assert!(job.wait_running().tool_start_id.is_some());
    job.release();
    assert_eq!(wait_exit(&mut job.children[runner]), Some(0));

    let result = job.wait_result();
    assert_eq!(result.outcome, "completed");
    assert_eq!(result.tool_outcome.as_deref(), Some("completed"));
    assert_eq!((result.exit_code, result.signal), (Some(0), None));
    assert_eq!(result.error, None);
    assert!(result.leftover_processes.is_empty());
    assert!(result.started_at.is_some());

    let state = job.final_state();
    assert_eq!(state.phase, RunnerPhase::Finished);
    assert_eq!(state.stop, None);
    assert!(state.tool_start_id.is_some());
    assert!(matches!(lock::probe(&job.dir), LockProbe::Free));
    assert_eq!(job.judged(), JobState::Finished);

    let stdout = read_log(&job.dir, LogStream::Stdout, None, 4096).text;
    assert!(stdout.contains("fake tool started") && stdout.contains("fake tool finished"));
    let stderr = read_log(&job.dir, LogStream::Stderr, None, 4096).text;
    assert!(stderr.contains("fake tool stderr"));
}

#[test]
fn graceful_stop_creates_the_stop_file_and_reports_stopped() {
    let mut job = Job::new("graceful", &["--seconds=120"]);
    job.start_runner(&[]);
    job.wait_running();
    assert_eq!(job.judged(), JobState::Running);
    assert!(!job.path(STOP_FILE).exists());

    job.request_stop(StopMode::Graceful);
    let result = job.wait_result();
    assert_eq!(result.outcome, "stopped");
    assert!(result.resumable);
    assert_eq!(result.exit_code, Some(0));
    assert!(job.path(STOP_FILE).exists());
    assert_eq!(job.final_state().stop, Some(StopMode::Graceful));
}

#[test]
fn force_stop_kills_the_tool_and_its_detached_child() {
    let mut job = Job::new(
        "force",
        &[
            "--seconds=120",
            "--ignore-stop",
            "--spawn-child",
            "--child-pid-file={child.pid}",
        ],
    );
    job.start_runner(&[]);
    let tool = tool_of(&job.wait_running());
    let child = job.child();

    job.request_stop(StopMode::Graceful);
    wait_for("the stop request to be noticed", || {
        (job.state()?.stop == Some(StopMode::Graceful)).then_some(())
    });
    assert_eq!(job.judged(), JobState::Stopping);
    assert!(process::is_alive_with(tool.0, &tool.1));

    job.request_stop(StopMode::Force);
    let result = job.wait_result();
    assert_eq!(result.outcome, "killed");
    assert_eq!(result.leftover_processes, Vec::<u32>::new());
    assert_eq!(result.error, None);
    wait_gone(&tool);
    wait_gone(&child);
    assert_eq!(job.final_state().stop, Some(StopMode::Force));
}

#[test]
fn stop_never_goes_back_from_force_to_graceful() {
    let mut job = Job::new("one-way", &["--seconds=120", "--ignore-stop"]);
    job.request_stop(StopMode::Force);
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "killed");
    job.request_stop(StopMode::Graceful);
    assert_eq!(job.final_state().stop, Some(StopMode::Force));
}

#[test]
fn tool_that_exits_without_a_final_status_is_a_failure() {
    let mut job = Job::new("no-status", &["--seconds=0.1", "--no-status"]);
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "failed");
    assert_eq!(result.tool_outcome, None);
    assert_eq!(result.exit_code, Some(0));
    assert!(result.error.unwrap().contains("exit code 0"));
}

#[test]
fn tool_failure_keeps_its_own_error_and_exit_code() {
    let mut job = Job::new("failure", &["--seconds=0.1", "--fail"]);
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "failed");
    assert_eq!(result.tool_outcome.as_deref(), Some("failed"));
    assert_eq!(result.exit_code, Some(1));
    assert_eq!(result.error.as_deref(), Some("failed on purpose"));
}

#[test]
fn missing_program_is_recorded_as_a_failure() {
    let mut job = Job::new("missing-program", &[]);
    let mut request: Request = read_json(&job.path(REQUEST_FILE)).unwrap();
    request.tool.program = job.path("no-such-tool").display().to_string();
    write_json_replace(&job.path(REQUEST_FILE), &request, false).unwrap();
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "failed");
    assert!(
        result
            .error
            .unwrap()
            .starts_with("Failed to start the tool")
    );
    assert_eq!(job.judged(), JobState::Finished);
}

#[test]
fn large_output_rotates_the_log_and_keeps_one_generation() {
    let mut job = Job::new("rotation", &["--seconds=0.1", "--flood-bytes=400000"]);
    job.start_runner(&["--log-max-bytes", "65536"]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "completed");

    let generations = job.final_state().log_generations;
    assert!(
        generations.stdout >= 2 && generations.stderr >= 2,
        "{generations:?}"
    );
    for name in ["stdout.log", "stdout.log.1", "stderr.log", "stderr.log.1"] {
        let len = fs::metadata(job.path(name)).unwrap().len();
        assert!(len <= 65536 + 64 * 1024, "{name}: {len}");
    }
    assert!(!job.path("stdout.log.2").exists());

    let lost = read_log(
        &job.dir,
        LogStream::Stdout,
        Some(LogCursor {
            generation: 0,
            offset: 0,
        }),
        1024,
    );
    assert!(lost.truncated);
    assert_eq!(lost.next_cursor.generation, generations.stdout);
    let tail = read_log(&job.dir, LogStream::Stdout, None, 1024);
    assert!(tail.text.ends_with("fake tool finished\n"));
}

#[test]
fn leftover_child_holding_the_pipes_is_cleaned_up() {
    let mut job = Job::new(
        "leftover",
        &[
            "--seconds=0.2",
            "--spawn-child",
            "--leave-child",
            "--child-pid-file={child.pid}",
        ],
    );
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "completed");
    assert_eq!(result.leftover_processes, Vec::<u32>::new());
    assert_eq!(result.error, None, "the logs were read to the end");
    wait_gone(&job.child());
}

#[test]
fn runner_does_nothing_while_another_holds_the_lock() {
    let mut job = Job::new("locked", &["--seconds=0.1"]);
    let held = lock::acquire(&job.dir).unwrap().unwrap();
    let runner = job.start_runner(&[]);
    assert_eq!(wait_exit(&mut job.children[runner]), Some(3));
    assert!(!job.path(STATE_FILE).exists());
    assert!(!job.path(RESULT_FILE).exists());
    assert!(!job.path("stdout.log").exists());
    drop(held);
}

#[test]
fn killed_runner_leaves_neither_the_tool_nor_its_detached_child() {
    let mut job = Job::new(
        "runner-killed",
        &[
            "--seconds=120",
            "--spawn-child",
            "--child-pid-file={child.pid}",
        ],
    );
    let runner = job.start_runner(&[]);
    let state = job.wait_running();
    let tool = tool_of(&state);
    let child = job.child();
    // Linux では、起動したプロセスは見張りの親で、ジョブを動かす本体はその子。本体を落とす。
    let runner_start_id = process::start_id(state.runner_pid).unwrap();
    assert!(process::kill_verified(state.runner_pid, &runner_start_id).unwrap());
    job.children[runner].wait().unwrap();

    // ツールと子孫を道連れにできる OS では中断、できない OS ではツールだけが残る。
    if cfg!(target_os = "linux") {
        // 見張りの親は、子孫を全部終わらせてから lock を放して終わる。待たずに確かめる。
        assert!(!process::is_alive_with(tool.0, &tool.1));
        assert!(!process::is_alive_with(child.0, &child.1));
    } else if cfg!(windows) {
        wait_gone(&tool);
        wait_gone(&child);
    } else {
        assert_eq!(job.judged(), JobState::Orphaned);
        process::kill_verified(tool.0, &tool.1).unwrap();
        process::kill_verified(child.0, &child.1).unwrap();
        wait_gone(&tool);
    }
    assert_eq!(job.judged(), JobState::Interrupted);
    assert!(!job.path(RESULT_FILE).exists());
}

#[cfg(target_os = "linux")]
#[test]
fn job_goes_on_when_only_the_keeper_above_the_runner_is_killed() {
    let mut job = Job::new("keeper-killed", &["--seconds=0.1", "--hold-file={hold}"]);
    let runner = job.start_runner(&[]);
    let state = job.wait_running();
    assert_ne!(state.runner_pid, job.children[runner].id());
    job.tracked.push((
        state.runner_pid,
        process::start_id(state.runner_pid).unwrap(),
    ));
    job.children[runner].kill().unwrap();
    job.children[runner].wait().unwrap();
    assert_eq!(
        job.judged(),
        JobState::Running,
        "the runner still holds the lock"
    );

    job.release();
    assert_eq!(job.wait_result().outcome, "completed");
    job.final_state();
}

#[test]
fn runner_that_starts_after_the_launch_grace_does_nothing() {
    let mut job = Job::created_at(
        "expired",
        &["--seconds=0.1"],
        SystemTime::now() - Duration::from_secs(120),
    );
    assert_eq!(job.judged(), JobState::Interrupted);
    let runner = job.start_runner(&[]);
    assert_eq!(wait_exit(&mut job.children[runner]), Some(5));
    for name in [STATE_FILE, RESULT_FILE, STATUS_FILE, "stdout.log"] {
        assert!(!job.path(name).exists(), "{name}");
    }
    assert_eq!(job.judged(), JobState::Interrupted);
}

#[test]
fn tool_that_changed_after_validation_is_not_started() {
    let mut job = Job::new("changed-tool", &["--seconds=0.1"]);
    let mut request: Request = read_json(&job.path(REQUEST_FILE)).unwrap();
    request.tool.sha256 = "0".repeat(64);
    write_json_replace(&job.path(REQUEST_FILE), &request, false).unwrap();
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "failed");
    assert!(
        result
            .error
            .unwrap()
            .contains("changed after it was validated")
    );
    assert!(!job.path(STATUS_FILE).exists());
}

#[test]
fn tool_is_not_started_when_the_runner_state_cannot_be_recorded() {
    let mut job = Job::new("no-state", &["--seconds=0.1"]);
    fs::create_dir_all(job.path(STATE_FILE).join("in-the-way")).unwrap();
    job.start_runner(&[]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "failed");
    assert!(
        result
            .error
            .unwrap()
            .starts_with("Failed to record the runner state")
    );
    assert!(!job.path(STATUS_FILE).exists() && !job.path("stdout.log").exists());
}

#[test]
fn processes_left_after_the_runner_died_are_recorded() {
    let job = Job::new("left-behind", &[]);
    ramu_tools_runner::runner::record_leftover(&job.dir, &[41, 0, 42]);
    let result = job.wait_result();
    assert_eq!(result.outcome, "failed");
    assert_eq!(result.leftover_processes, [41, 42]);
    assert!(result.error.is_some());

    ramu_tools_runner::runner::record_leftover(&job.dir, &[43]);
    assert_eq!(job.wait_result().leftover_processes, [41, 42, 43]);
}

struct CannotKill;

impl Terminator for CannotKill {
    fn kill_all(&mut self, _tool: &mut Child) -> std::io::Result<()> {
        Err(std::io::Error::other("not permitted"))
    }

    fn observe(&mut self) {}
}

#[test]
fn forced_stop_stops_waiting_for_a_tool_that_does_not_die() {
    let mut job = Job::new("stuck", &[]);
    let tool = Command::new(FAKE_TOOL)
        .arg("--child-sleep=600")
        .spawn()
        .unwrap();
    job.children.push(tool);
    job.request_stop(StopMode::Force);
    let options = RunnerOptions {
        poll_interval: Duration::from_millis(10),
        kill_wait: Duration::from_millis(300),
        ..RunnerOptions::default()
    };
    let mut recorded = Vec::new();
    let started = Instant::now();
    let dir = job.dir.clone();
    let supervised = supervise(
        &dir,
        &options,
        &mut |stop| recorded.push(stop),
        &mut CannotKill,
        &mut job.children[0],
        false,
    );
    assert!(supervised.killed && supervised.stuck && supervised.status.is_none());
    assert!(started.elapsed() < LIMIT);
    assert_eq!(recorded, [Some(StopMode::Force)]);
}

#[test]
fn judges_launching_orphaned_and_interrupted_without_a_runner() {
    let job = Job::new("launching", &[]);
    assert_eq!(job.judged(), JobState::Launching);

    let old = Job::created_at(
        "launch-failed",
        &[],
        SystemTime::now() - Duration::from_secs(120),
    );
    assert_eq!(old.judged(), JobState::Interrupted);

    let mut orphan = Job::created_at("orphan", &[], SystemTime::now() - Duration::from_secs(120));
    let tool = Command::new(FAKE_TOOL)
        .arg("--child-sleep=600")
        .spawn()
        .unwrap();
    let tool_pid = tool.id();
    orphan.children.push(tool);
    let start_id = wait_for("the start time", || process::start_id(tool_pid));
    let mut state = RunnerState {
        schema: SCHEMA,
        phase: RunnerPhase::Running,
        runner_pid: 1,
        tool_pid: Some(tool_pid),
        tool_started_at: Some(now_rfc3339()),
        tool_start_id: Some(start_id),
        started_at: now_rfc3339(),
        updated_at: now_rfc3339(),
        stop: None,
        log_generations: Default::default(),
    };
    write_json_replace(&orphan.path(STATE_FILE), &state, false).unwrap();
    fs::write(orphan.path(LOCK_FILE), "").unwrap();
    assert_eq!(orphan.judged(), JobState::Orphaned);

    state.tool_start_id = Some("another process".to_owned());
    write_json_replace(&orphan.path(STATE_FILE), &state, false).unwrap();
    assert_eq!(orphan.judged(), JobState::Interrupted);

    let held = lock::acquire(&orphan.dir).unwrap().unwrap();
    assert_eq!(orphan.judged(), JobState::Running);
    drop(held);
}

fn job_survives_its_launcher(name: &str, kill_launcher: bool) {
    let mut job = Job::new(name, &["--seconds=120"]);
    let mode = if kill_launcher {
        "--launch-runner-and-hang"
    } else {
        "--launch-runner"
    };
    let launcher = Command::new(FAKE_TOOL)
        .args([mode, RUNNER])
        .arg(&job.dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    job.children.push(launcher);
    if kill_launcher {
        job.wait_running();
        job.children[0].kill().unwrap();
        job.children[0].wait().unwrap();
    } else {
        assert_eq!(wait_exit(&mut job.children[0]), Some(0));
    }

    let state = job.wait_running();
    if let Some(start_id) = process::start_id(state.runner_pid) {
        job.tracked.push((state.runner_pid, start_id));
    }
    let seq = |job: &Job| read_json_value(&job.path(STATUS_FILE)).and_then(|s| s["seq"].as_u64());
    let before = wait_for("the status", || seq(&job));
    wait_for("progress after the launcher is gone", || {
        (seq(&job)? > before + 5).then_some(())
    });
    assert!(process::start_id(state.runner_pid).is_some());
    assert_eq!(job.judged(), JobState::Running);

    job.request_stop(StopMode::Graceful);
    assert_eq!(job.wait_result().outcome, "stopped");
    job.final_state();
}

#[test]
fn runner_and_tool_continue_after_the_launcher_exits() {
    job_survives_its_launcher("launcher-exits", false);
}

#[test]
fn runner_and_tool_continue_after_the_launcher_is_killed() {
    job_survives_its_launcher("launcher-killed", true);
}

#[cfg(unix)]
#[test]
fn detached_exec_failure_reaches_launcher() {
    let job = Job::new("missing-runner", &[]);
    let error =
        ramu_tools_runner::launch::spawn_detached(&job.path("missing"), &job.dir).unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::NotFound);
}

#[cfg(target_os = "linux")]
#[test]
fn detached_processes_leave_appimage() {
    check_detached_environment("appimage", true, false);
    check_detached_environment("appimage-only", true, true);
}

#[cfg(target_os = "linux")]
#[test]
fn detached_processes_keep_native_environment() {
    check_detached_environment("native", false, false);
}

#[cfg(target_os = "linux")]
fn check_detached_environment(name: &str, appimage: bool, only_mount: bool) {
    use std::os::fd::AsRawFd;
    use std::os::unix::process::CommandExt;

    let mut job = Job::new(name, &["--hold-file", HOLD_FILE]);
    let mount = job.path("mount");
    fs::create_dir_all(mount.join("usr")).unwrap();
    let root = mount.to_str().unwrap();
    let path = if only_mount {
        format!("{root}/usr/bin:")
    } else {
        format!("{root}/usr/bin:{root}-other/bin:/usr/bin")
    };
    let libs = format!("/opt/lib:{root}//usr/lib:");
    let directory = fs::File::open(&mount).unwrap();
    let fd = directory.as_raw_fd();
    let mut launcher = Command::new(FAKE_TOOL);
    launcher
        .args(["--launch-runner-and-hang", RUNNER])
        .arg(&job.dir)
        .current_dir(mount.join("usr"))
        .env("APPIMAGE", "/tmp/example.AppImage")
        .env("PATH", &path)
        .env("LD_LIBRARY_PATH", &libs)
        .env("GTK_DATA_PREFIX", root)
        .env("PYTHONPATH", format!("{root}/lib:"));
    if appimage {
        launcher.env("APPDIR", root);
    } else {
        launcher.env_remove("APPDIR");
    }
    unsafe {
        launcher.pre_exec(move || {
            if libc::fcntl(fd, libc::F_SETFD, 0) == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    job.children.push(launcher.spawn().unwrap());
    let state = job.wait_running();
    let parent = job.children[0].id();
    assert_eq!(
        fs::read_link(format!("/proc/{parent}/fd/{fd}")).unwrap(),
        mount
    );
    for pid in [state.runner_pid, state.tool_pid.unwrap()] {
        let proc = PathBuf::from(format!("/proc/{pid}"));
        assert_eq!(fs::read_link(proc.join("cwd")).unwrap(), job.dir);
        assert!(
            !fs::read_dir(proc.join("fd"))
                .unwrap()
                .any(|entry| fs::read_link(entry.unwrap().path()).ok().as_ref() == Some(&mount))
        );
        let bytes = fs::read(proc.join("environ")).unwrap();
        let vars: std::collections::HashMap<_, _> = bytes
            .split(|&b| b == 0)
            .filter_map(|s| std::str::from_utf8(s).ok()?.split_once('='))
            .collect();
        if appimage {
            for key in ["APPDIR", "APPIMAGE", "GTK_DATA_PREFIX", "PYTHONPATH"] {
                assert!(!vars.contains_key(key), "{key}");
            }
            if only_mount {
                assert_eq!(vars["PATH"], "/usr/local/bin:/usr/bin:/bin");
            } else {
                assert_eq!(vars["PATH"], format!("{root}-other/bin:/usr/bin"));
            }
            assert_eq!(vars["LD_LIBRARY_PATH"], "/opt/lib");
        } else {
            assert_eq!(vars["APPIMAGE"], "/tmp/example.AppImage");
            assert_eq!(vars["GTK_DATA_PREFIX"], root);
            assert_eq!(vars["PATH"], path);
            assert_eq!(vars["LD_LIBRARY_PATH"], libs);
            assert_eq!(vars["PYTHONPATH"], format!("{root}/lib:"));
        }
    }
    job.release();
    job.final_state();
}
