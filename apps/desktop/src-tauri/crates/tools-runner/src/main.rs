use std::path::PathBuf;
use std::process::ExitCode;

use ramu_tools_runner::runner::{RunExit, RunnerOptions, run_job};

const EXIT_USAGE: u8 = 2;
const EXIT_LOCK_UNAVAILABLE: u8 = 3;
const EXIT_FAILED: u8 = 4;
const EXIT_LAUNCH_EXPIRED: u8 = 5;

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let raw: Vec<_> = std::env::args_os().skip(1).collect();
    if let [mode, marker] = raw.as_slice()
        && mode == "--watchdog"
    {
        ramu_tools_runner::process::run_watchdog(&marker.to_string_lossy());
        return ExitCode::SUCCESS;
    }
    let Some(job_dir) = args.next().map(PathBuf::from) else {
        eprintln!("usage: ramu-tools-runner <job-dir> [--log-max-bytes <N>]");
        return ExitCode::from(EXIT_USAGE);
    };
    let mut options = RunnerOptions::default();
    while let Some(arg) = args.next() {
        let value = args
            .next()
            .and_then(|value| value.to_str()?.parse::<u64>().ok());
        match (arg.to_str(), value) {
            (Some("--log-max-bytes"), Some(bytes)) => options.log_max_bytes = bytes,
            _ => {
                eprintln!("unknown or incomplete argument: {}", arg.to_string_lossy());
                return ExitCode::from(EXIT_USAGE);
            }
        }
    }
    match run_job(&job_dir, &options) {
        RunExit::Finished => ExitCode::SUCCESS,
        RunExit::LockUnavailable => ExitCode::from(EXIT_LOCK_UNAVAILABLE),
        RunExit::LaunchExpired => ExitCode::from(EXIT_LAUNCH_EXPIRED),
        RunExit::Failed(error) => {
            eprintln!("{error}");
            ExitCode::from(EXIT_FAILED)
        }
    }
}
