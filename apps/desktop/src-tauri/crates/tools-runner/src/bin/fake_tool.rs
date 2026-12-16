//! 試験用の、ツールの代役。ツール側の 4 つの入口 (`--describe-json`・`--validate-only`・
//! `--job-status-file`・`--job-stop-file`) を持ち、引数で終わり方を選べる。

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::time::{Duration, Instant};

use ramu_tools_runner::files::write_replace;
use ramu_tools_runner::time::now_rfc3339;
use serde_json::{Value, json};

#[derive(Default)]
struct Args {
    validate_only: bool,
    status_file: Option<PathBuf>,
    stop_file: Option<PathBuf>,
    seconds: f64,
    spawn_child: bool,
    leave_child: bool,
    child_pid_file: Option<PathBuf>,
    flood_bytes: u64,
    fail: bool,
    no_status: bool,
    ignore_stop: bool,
    validate_crash: bool,
    input: Option<String>,
    out: Option<String>,
    out_dir: Option<String>,
    /// 出力先を作業ディレクトリから決める (出力先を省くと既定の場所に書くツールの代役)。
    default_out: bool,
    engines: Vec<String>,
    echo: Vec<String>,
    child_sleep: Option<f64>,
    /// 指定されたら、このファイルが現れるまで終わらない (試験が終わる時を決める)。
    hold_file: Option<PathBuf>,
    /// 検証の結果の形を変える: `null`・`broken`・`truncated`・`claims_new`
    validate_plan: Option<String>,
    validate_hang: bool,
    /// 標準出力と標準エラーを握ったままの子を残す。
    hold_pipes_child: bool,
    /// 動いている間も、状態ファイルで続きから再開できると知らせる。
    resumable: bool,
    force_unlock: bool,
}

/// `out_dir` の中に置く、gensfen の出力先の lock の代役。強制停止で残る。
const LOCK_NAME: &str = ".fake.lock";

fn lock_path(args: &Args) -> Option<PathBuf> {
    args.out_dir
        .as_ref()
        .map(|dir| Path::new(dir).join(LOCK_NAME))
}

fn tool_name() -> String {
    std::env::current_exe()
        .ok()
        .and_then(|path| Some(path.file_stem()?.to_str()?.to_owned()))
        .unwrap_or_else(|| "fake_tool".to_owned())
}

fn parse(raw: &[String]) -> Result<Args, String> {
    let mut args = Args {
        seconds: 0.2,
        ..Args::default()
    };
    let mut tokens = raw.iter();
    while let Some(token) = tokens.next() {
        if token == "--" {
            args.echo.extend(tokens.by_ref().cloned());
            break;
        }
        let (name, inline) = match token.split_once('=') {
            Some((name, value)) => (name, Some(value.to_owned())),
            None => (token.as_str(), None),
        };
        let mut value = || {
            inline
                .clone()
                .or_else(|| tokens.next().cloned())
                .ok_or_else(|| format!("{name} needs a value"))
        };
        let number = |text: String| {
            text.parse::<f64>()
                .map_err(|_| format!("{name}: not a number"))
        };
        match name {
            "--validate-only" => args.validate_only = true,
            "--job-status-file" => args.status_file = Some(value()?.into()),
            "--job-stop-file" => args.stop_file = Some(value()?.into()),
            "--seconds" => args.seconds = number(value()?)?,
            "--spawn-child" => args.spawn_child = true,
            "--leave-child" => args.leave_child = true,
            "--child-pid-file" => args.child_pid_file = Some(value()?.into()),
            "--flood-bytes" => args.flood_bytes = number(value()?)? as u64,
            "--fail" => args.fail = true,
            "--no-status" => args.no_status = true,
            "--ignore-stop" => args.ignore_stop = true,
            "--validate-crash" => args.validate_crash = true,
            "--resume" => {}
            "--input" => args.input = Some(value()?),
            "--out" => args.out = Some(value()?),
            "--out-dir" => args.out_dir = Some(value()?),
            "--sprt" => {}
            "--default-out" => args.default_out = true,
            "--engine" => args.engines.push(value()?),
            "--child-sleep" => args.child_sleep = Some(number(value()?)?),
            "--hold-file" => args.hold_file = Some(value()?.into()),
            "--validate-plan" => args.validate_plan = Some(value()?),
            "--validate-hang" => args.validate_hang = true,
            "--hold-pipes-child" => args.hold_pipes_child = true,
            "--resumable" => args.resumable = true,
            "--force-unlock" => args.force_unlock = true,
            _ => return Err(format!("unexpected argument {token}")),
        }
    }
    Ok(args)
}

fn arg(id: &str, kind: &str, role: &str, gui: &str) -> Value {
    json!({
        "id": id, "long": id.replace('_', "-"), "short": null, "positional": false, "index": null,
        "help": null, "long_help": null,
        "value": {
            "kind": kind, "min_values": if kind == "flag" { 0 } else { 1 },
            "max_values": if kind == "flag" { 0 } else { 1 }, "repeatable": id == "engine",
            "default_missing": null, "delimiter": null, "possible_values": [], "range": null,
        },
        "required": false, "default": null, "conflicts_with": [], "requires": [],
        "required_unless": [], "hidden": gui == "internal", "available": true,
        "unavailable_reason": null,
        "ui": {
            "role": role, "file_kinds": [], "format_hint": null, "unit": null,
            "section": if gui == "internal" { "job" } else { "basic" }, "dangers": [], "gui": gui,
        },
    })
}

fn removes_lock(mut arg: Value) -> Value {
    arg["ui"]["dangers"] = json!(["removes_lock"]);
    arg
}

fn describe() -> Value {
    let name = tool_name();
    json!({
        "schema": 1, "tool": name, "package_version": env!("CARGO_PKG_VERSION"),
        "build": { "commit": null, "features": [] },
        "capabilities": {
            "validate_only": true, "job_status_file": true, "job_stop_file": true,
            "resume": { "mode": "flag", "args": ["resume"] },
        },
        "command": {
            "name": name, "about": "Stand-in tool for tests", "long_about": null,
            "args": [
                arg("seconds", "float", "plain", "allowed"),
                arg("spawn_child", "flag", "plain", "allowed"),
                arg("leave_child", "flag", "plain", "allowed"),
                arg("child_pid_file", "path", "output_file", "allowed"),
                arg("flood_bytes", "int", "plain", "allowed"),
                arg("fail", "flag", "plain", "allowed"),
                arg("no_status", "flag", "plain", "allowed"),
                arg("ignore_stop", "flag", "plain", "allowed"),
                arg("validate_crash", "flag", "plain", "allowed"),
                arg("hold_file", "string", "plain", "allowed"),
                arg("validate_plan", "string", "plain", "allowed"),
                arg("resume", "flag", "plain", "allowed"),
                arg("resumable", "flag", "plain", "allowed"),
                removes_lock(arg("force_unlock", "flag", "plain", "blocked")),
                arg("input", "path", "input_file", "allowed"),
                arg("out", "path", "output_file", "allowed"),
                arg("out_dir", "path", "output_dir", "allowed"),
                arg("sprt", "flag", "plain", "allowed"),
                arg("default_out", "flag", "plain", "allowed"),
                arg("engine", "path", "engine_executable", "allowed"),
                arg("validate_only", "flag", "plain", "internal"),
                arg("job_status_file", "path", "plain", "internal"),
                arg("job_stop_file", "path", "plain", "internal"),
            ],
            "subcommands": [], "subcommand_required": false,
        },
    })
}

fn validate(parsed: Result<Args, String>) -> ExitCode {
    let mut errors = Vec::new();
    let plan = match &parsed {
        Err(message) => {
            errors.push(json!({ "code": "parse", "args": [], "message": message }));
            Value::Null
        }
        Ok(args) => {
            let mut inputs = Vec::new();
            if let Some(input) = &args.input {
                match std::fs::metadata(input) {
                    Ok(meta) => {
                        inputs.push(json!({ "path": input, "bytes": meta.len(), "records": null }))
                    }
                    Err(_) => errors.push(json!({
                        "code": "input_not_found", "args": ["input"],
                        "message": format!("{input} does not exist"),
                    })),
                }
            }
            if !args.force_unlock && lock_path(args).is_some_and(|lock| lock.exists()) {
                errors.push(json!({
                    "code": "output_conflict", "args": ["out_dir"],
                    "message": "out-dir is locked by another process",
                }));
            }
            let shape = args.validate_plan.as_deref();
            let outputs: Vec<Value> = args
                .out
                .iter()
                .map(|out| {
                    if shape == Some("broken") {
                        return json!({ "path": out });
                    }
                    json!({
                        "path": out, "kind": "file",
                        "exists": shape != Some("claims_new") && Path::new(out).exists(),
                        "on_existing": "overwrite",
                    })
                })
                .collect();
            let mut outputs = outputs;
            outputs.extend(args.out_dir.iter().map(|dir| {
                json!({
                    "path": dir, "kind": "dir", "exists": Path::new(dir).exists(),
                    "on_existing": "refuse",
                })
            }));
            if args.default_out
                && let Ok(cwd) = std::env::current_dir()
            {
                outputs.push(json!({
                    "path": cwd.join("runs").join("default"), "kind": "dir", "exists": false,
                    "on_existing": "refuse",
                }));
            }
            let truncated = shape == Some("truncated");
            if truncated {
                inputs.clear();
            }
            match shape {
                Some("null") => Value::Null,
                _ => json!({
                    "inputs": inputs, "inputs_truncated": truncated, "outputs": outputs,
                    "temp_dirs": [], "estimated_memory_bytes": null,
                    "estimated_output_bytes": null, "estimated_temp_bytes": null,
                }),
            }
        }
    };
    if let Ok(args) = &parsed
        && args.hold_pipes_child
    {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command.arg("--child-sleep=600").stdin(Stdio::null());
        if let Ok(child) = command.spawn() {
            record_child(args, &child);
        }
    }
    if matches!(&parsed, Ok(args) if args.validate_hang) {
        std::thread::sleep(Duration::from_secs(600));
    }
    if matches!(&parsed, Ok(args) if args.validate_crash) {
        println!("not json");
        return ExitCode::from(1);
    }
    let ok = errors.is_empty();
    let report = json!({
        "schema": 1, "ok": ok, "errors": errors, "warnings": [], "deferred_checks": [],
        "plan": plan,
    });
    println!("{report}");
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(2)
    }
}

struct Status {
    path: Option<PathBuf>,
    seq: u64,
    out: Option<String>,
    resumable: bool,
}

impl Status {
    fn write(&mut self, state: &str, outcome: Option<&str>, error: Option<&str>, done: u64) {
        let Some(path) = &self.path else { return };
        self.seq += 1;
        let finished = outcome == Some("completed");
        let artifacts: Vec<Value> = self
            .out
            .iter()
            .map(|out| json!({ "role": "output", "path": out, "complete": finished }))
            .collect();
        let status = json!({
            "schema": 1, "seq": self.seq, "tool": tool_name(), "pid": std::process::id(),
            "state": state, "outcome": outcome, "error": error,
            "phase": { "id": "work", "label": "work", "index": 1, "count": 1 },
            "progress": {
                "completed": done, "total": 100, "skipped": 0, "unit": "records", "rate": null,
                "eta_secs": null,
            },
            "current": null, "message": null, "metrics": {}, "artifacts": artifacts,
            "resumable": self.resumable || outcome == Some("stopped"), "updated_at": now_rfc3339(),
        });
        let _ = write_replace(path, status.to_string().as_bytes(), false);
    }
}

fn spawn_child(args: &Args) -> Option<std::process::Child> {
    let mut command = Command::new(std::env::current_exe().ok()?);
    command.arg("--child-sleep=600").stdin(Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0000_0200);
    let child = command.spawn().ok()?;
    record_child(args, &child);
    Some(child)
}

/// 子の PID と開始時刻を書く。持っている `Child` が PID を押さえている間に開始時刻を取るので、
/// 読んだ側は PID が使い回された後のプロセスと取り違えない。
fn record_child(args: &Args, child: &std::process::Child) {
    if let Some(path) = &args.child_pid_file {
        let start_id = ramu_tools_runner::process::start_id(child.id()).unwrap_or_default();
        let text = format!("{} {start_id}", child.id());
        let _ = write_replace(path, text.as_bytes(), false);
    }
}

fn flood(bytes: u64) {
    use std::io::Write;
    let line = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcde\n";
    let (mut stdout, mut stderr) = (std::io::stdout().lock(), std::io::stderr().lock());
    let mut written = 0;
    while written < bytes {
        let _ = stdout.write_all(line.as_bytes());
        let _ = stderr.write_all(line.as_bytes());
        written += line.len() as u64;
    }
    let _ = stdout.flush();
}

fn run(args: Args) -> ExitCode {
    let mut status = Status {
        path: args.status_file.clone().filter(|_| !args.no_status),
        seq: 0,
        out: args.out.clone(),
        resumable: args.resumable,
    };
    status.write("starting", None, None, 0);
    let lock = lock_path(&args);
    if let Some(lock) = &lock {
        let _ = std::fs::create_dir_all(lock.parent().unwrap());
        if args.force_unlock {
            let _ = std::fs::remove_file(lock);
        }
        let created = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(lock);
        if created.is_err() {
            status.write("finished", Some("failed"), Some("out-dir is locked"), 0);
            eprintln!("error: out-dir is locked");
            return ExitCode::from(1);
        }
    }
    let unlock = || {
        if let Some(lock) = &lock {
            let _ = std::fs::remove_file(lock);
        }
    };
    println!("fake tool started");
    eprintln!("fake tool stderr");
    let mut child = if args.spawn_child {
        spawn_child(&args)
    } else {
        None
    };
    if args.flood_bytes > 0 {
        flood(args.flood_bytes);
    }
    let started = Instant::now();
    let length = Duration::from_secs_f64(args.seconds.max(0.0));
    let mut stopped = false;
    let held = || args.hold_file.as_ref().is_some_and(|path| !path.exists());
    loop {
        let elapsed = started.elapsed();
        if elapsed >= length && !held() {
            break;
        }
        let done = if elapsed >= length {
            99
        } else {
            (elapsed.as_secs_f64() / length.as_secs_f64() * 100.0) as u64
        };
        let stop_requested = args.stop_file.as_ref().is_some_and(|path| path.exists());
        if stop_requested && !args.ignore_stop {
            status.write("stopping", None, None, done);
            stopped = true;
            break;
        }
        status.write("running", None, None, done);
        std::thread::sleep(Duration::from_millis(25));
    }
    if let Some(child) = child.as_mut()
        && !args.leave_child
    {
        let _ = child.kill();
        let _ = child.wait();
    }
    unlock();
    if args.fail && !stopped {
        status.write("finished", Some("failed"), Some("failed on purpose"), 50);
        eprintln!("error: failed on purpose");
        return ExitCode::from(1);
    }
    if let Some(out) = args.out.as_ref().filter(|_| !stopped) {
        let _ = std::fs::write(out, "done\n");
    }
    println!("fake tool finished");
    status.write(
        "finished",
        Some(if stopped { "stopped" } else { "completed" }),
        None,
        if stopped { 50 } else { 100 },
    );
    ExitCode::SUCCESS
}

/// 集計のツールの代役。受け取った引数と、出力先に置かれた印に応じた結果を出す。
fn summarize(raw: &[String]) -> ExitCode {
    let run_dir = Path::new(raw.last().map(String::as_str).unwrap_or_default());
    if run_dir.join("unreadable").exists() {
        println!("null");
        eprintln!("no games to summarize");
        return ExitCode::from(1);
    }
    let invalid = run_dir.join("partial").exists();
    println!(
        "{}",
        json!({ "args": raw, "extra": { "invalid": invalid } })
    );
    ExitCode::SUCCESS
}

/// runner を独立に起動して終わる (`hang` なら外から落とされるまで居座る) 起動役。
fn launch_runner(runner: &str, job_dir: &str, hang: bool) -> ExitCode {
    if ramu_tools_runner::launch::spawn_detached(Path::new(runner), Path::new(job_dir)).is_err() {
        return ExitCode::from(1);
    }
    if hang {
        std::thread::sleep(Duration::from_secs(600));
    }
    ExitCode::SUCCESS
}

fn main() -> ExitCode {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    if let [mode, runner, job_dir] = raw.as_slice()
        && (mode == "--launch-runner" || mode == "--launch-runner-and-hang")
    {
        return launch_runner(runner, job_dir, mode == "--launch-runner-and-hang");
    }
    if raw.first().is_some_and(|first| first == "--json") {
        return summarize(&raw);
    }
    if raw == ["--describe-json"] {
        println!("{}", describe());
        return ExitCode::SUCCESS;
    }
    let parsed = parse(&raw);
    if raw.iter().any(|token| token == "--validate-only") {
        return validate(parsed);
    }
    match parsed {
        Ok(Args {
            child_sleep: Some(seconds),
            ..
        }) => {
            std::thread::sleep(Duration::from_secs_f64(seconds));
            ExitCode::SUCCESS
        }
        Ok(args) => run(args),
        Err(message) => {
            eprintln!("error: {message}");
            ExitCode::from(2)
        }
    }
}
