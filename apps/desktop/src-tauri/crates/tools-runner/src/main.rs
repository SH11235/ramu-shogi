use std::path::PathBuf;
use std::process::ExitCode;

use ramu_tools_runner::runner::{RunExit, RunnerOptions};

const EXIT_USAGE: u8 = 2;
const EXIT_LOCK_UNAVAILABLE: u8 = 3;
const EXIT_FAILED: u8 = 4;
const EXIT_LAUNCH_EXPIRED: u8 = 5;

fn exit_code(exit: RunExit) -> ExitCode {
    match exit {
        RunExit::Finished => ExitCode::SUCCESS,
        RunExit::LockUnavailable => ExitCode::from(EXIT_LOCK_UNAVAILABLE),
        RunExit::LaunchExpired => ExitCode::from(EXIT_LAUNCH_EXPIRED),
        RunExit::Failed(error) => {
            eprintln!("{error}");
            ExitCode::from(EXIT_FAILED)
        }
    }
}

/// Linux では、lock を握った親の下で本体を動かす。本体が落ちても、親が子孫を終わらせるまで lock が残る。
#[cfg(target_os = "linux")]
fn run(job_dir: &std::path::Path, options: &RunnerOptions, held_lock: Option<i32>) -> ExitCode {
    use ramu_tools_runner::files::LOCK_FILE;
    use ramu_tools_runner::process::{inherited_lock, run_under_keeper};
    use ramu_tools_runner::runner::{acquire_lock, record_leftover, run_job_locked};
    use std::os::unix::fs::MetadataExt;

    if let Some(fd) = held_lock {
        // 渡された fd が、このジョブの lock のファイルそのものかを確かめてから使う。
        let lock = inherited_lock(fd).and_then(|lock| {
            let (held, expected) = (lock.metadata()?, job_dir.join(LOCK_FILE).metadata()?);
            if (held.dev(), held.ino()) == (expected.dev(), expected.ino()) {
                Ok(lock)
            } else {
                Err(std::io::Error::other(
                    "the inherited lock is not this job's",
                ))
            }
        });
        return match lock {
            Ok(lock) => exit_code(run_job_locked(job_dir, options, lock)),
            Err(error) => exit_code(RunExit::Failed(error.to_string())),
        };
    }
    let lock = match acquire_lock(job_dir) {
        Ok(Some(lock)) => lock,
        Ok(None) => return exit_code(RunExit::LockUnavailable),
        Err(error) => return exit_code(RunExit::Failed(error)),
    };
    let inner = std::env::current_exe().map(|program| {
        let mut inner = std::process::Command::new(program);
        inner.args(std::env::args_os().skip(1));
        inner
    });
    match inner.and_then(|mut inner| {
        run_under_keeper(&mut inner, lock, |pids| record_leftover(job_dir, pids))
    }) {
        Ok(Some(code)) => ExitCode::from(u8::try_from(code).unwrap_or(EXIT_FAILED)),
        Ok(None) => ExitCode::from(EXIT_FAILED),
        Err(error) => exit_code(RunExit::Failed(error.to_string())),
    }
}

#[cfg(not(target_os = "linux"))]
fn run(job_dir: &std::path::Path, options: &RunnerOptions, _held_lock: Option<i32>) -> ExitCode {
    exit_code(ramu_tools_runner::runner::run_job(job_dir, options))
}

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let Some(job_dir) = args.next().map(PathBuf::from) else {
        eprintln!("usage: ramu-tools-runner <job-dir> [--log-max-bytes <N>]");
        return ExitCode::from(EXIT_USAGE);
    };
    let mut options = RunnerOptions::default();
    let mut held_lock = None;
    while let Some(arg) = args.next() {
        let value = args
            .next()
            .and_then(|value| value.to_str()?.parse::<u64>().ok());
        match (arg.to_str(), value) {
            (Some("--log-max-bytes"), Some(bytes)) => options.log_max_bytes = bytes,
            (Some("--held-lock"), Some(fd)) => held_lock = i32::try_from(fd).ok(),
            _ => {
                eprintln!("unknown or incomplete argument: {}", arg.to_string_lossy());
                return ExitCode::from(EXIT_USAGE);
            }
        }
    }
    run(&job_dir, &options, held_lock)
}
