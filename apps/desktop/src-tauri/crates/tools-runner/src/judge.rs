//! ジョブのディレクトリから、ジョブが今どの状態かを決める。

use std::path::Path;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::files::{
    JobResult, REQUEST_FILE, RESULT_FILE, Request, RunnerPhase, RunnerState, STATE_FILE,
    STATUS_FILE, read_json, read_json_value,
};
use crate::lock::{self, LockProbe};
use crate::process;
use crate::time::parse_rfc3339;

/// `request.json` を作ってからこの時間は、runner がまだ `state.json` を書いていなくても起動中とみなす。
pub const LAUNCH_GRACE: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobState {
    Launching,
    Running,
    Stopping,
    Finished,
    /// runner はいないが、ツールだけが残っている。
    Orphaned,
    /// runner ごと落ちた・機械が止まった。
    Interrupted,
    /// lock を確かめられなかった。
    Unknown,
}

impl JobState {
    /// 評価関数や出力先を使っているかもしれない状態。
    pub fn is_active(self) -> bool {
        matches!(
            self,
            Self::Launching | Self::Running | Self::Stopping | Self::Orphaned | Self::Unknown
        )
    }
}

#[derive(Debug, Clone)]
pub struct JobSnapshot {
    pub state: JobState,
    pub request: Option<Request>,
    pub runner_state: Option<RunnerState>,
    pub status: Option<Value>,
    pub result: Option<JobResult>,
}

pub fn snapshot(job_dir: &Path, now: SystemTime) -> JobSnapshot {
    let request: Option<Request> = read_json(&job_dir.join(REQUEST_FILE));
    let runner_state: Option<RunnerState> = read_json(&job_dir.join(STATE_FILE));
    let status = read_json_value(&job_dir.join(STATUS_FILE));
    let read_result = || read_json::<JobResult>(&job_dir.join(RESULT_FILE));
    let mut result = read_result();
    let state = if result.is_some() {
        JobState::Finished
    } else if runner_state.is_none() && launched_recently(request.as_ref(), now) {
        JobState::Launching
    } else {
        match lock::probe(job_dir) {
            LockProbe::Held => {
                if is_stopping(runner_state.as_ref(), status.as_ref()) {
                    JobState::Stopping
                } else {
                    JobState::Running
                }
            }
            LockProbe::Free => {
                // runner は結果を書いてから lock を放すので、放された後に無ければ結果は書かれていない。
                result = read_result();
                if result.is_some() {
                    JobState::Finished
                } else if tool_survives(runner_state.as_ref()) {
                    JobState::Orphaned
                } else {
                    JobState::Interrupted
                }
            }
            LockProbe::Failed(_) => JobState::Unknown,
        }
    };
    JobSnapshot {
        state,
        request,
        runner_state,
        status,
        result,
    }
}

fn launched_recently(request: Option<&Request>, now: SystemTime) -> bool {
    let Some(created) = request.and_then(|request| parse_rfc3339(&request.created_at)) else {
        return false;
    };
    // 時計が戻された場合に備え、未来に見える時刻も同じ幅までしか起動中に含めない。
    let apart = now
        .duration_since(created)
        .or_else(|_| created.duration_since(now));
    apart.is_ok_and(|apart| apart <= LAUNCH_GRACE)
}

fn is_stopping(runner_state: Option<&RunnerState>, status: Option<&Value>) -> bool {
    runner_state.is_some_and(|state| state.stop.is_some() || state.phase == RunnerPhase::Stopping)
        || status.and_then(|status| status.get("state")?.as_str()) == Some("stopping")
}

fn tool_survives(runner_state: Option<&RunnerState>) -> bool {
    runner_state
        .and_then(|state| Some((state.tool_pid?, state.tool_start_id.as_deref()?)))
        .is_some_and(|(pid, start_id)| process::is_alive_with(pid, start_id))
}
