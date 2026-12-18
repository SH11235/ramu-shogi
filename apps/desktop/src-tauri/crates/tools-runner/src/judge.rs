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
use crate::time::{monotonic_ms, parse_rfc3339};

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
    let state = if let Some(result) = &result {
        finished_or_stuck(result, runner_state.as_ref())
    } else if runner_state.is_none()
        && request
            .as_ref()
            .is_some_and(|request| within_launch_grace(request, now, monotonic_ms()))
    {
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
                if let Some(result) = &result {
                    finished_or_stuck(result, runner_state.as_ref())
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

/// 起動の猶予の中か。アプリはこれが偽になったジョブを「中断された」とみなし、runner も lock を
/// 取った後に同じ判定をして、偽なら何もしない (両方が同じ規則を使うので、アプリが見放したジョブが
/// 後から動き出さない)。
pub fn within_launch_grace(request: &Request, now: SystemTime, now_mono_ms: Option<u64>) -> bool {
    if let (Some(created), Some(now)) = (request.created_mono_ms, now_mono_ms) {
        // 作成より前を指すのは機械を起動し直した後で、そのときの runner はもういない。
        return now
            .checked_sub(created)
            .is_some_and(|apart| u128::from(apart) <= LAUNCH_GRACE.as_millis());
    }
    let Some(created) = parse_rfc3339(&request.created_at) else {
        return false;
    };
    // 単調な時計の記録が無い要求は壁の時計で数える。時計が戻された場合に備え、未来に見える時刻も
    // 同じ幅までしか猶予に含めない。
    let apart = now
        .duration_since(created)
        .or_else(|_| created.duration_since(now));
    apart.is_ok_and(|apart| apart <= LAUNCH_GRACE)
}

/// 結果は書かれたが、強制停止でも消えなかったツールがまだ生きているなら「ツールだけ残っている」。
/// 終わった扱いにすると、出力先と評価関数の保護が外れ、強制停止もやり直せない。
fn finished_or_stuck(result: &JobResult, runner_state: Option<&RunnerState>) -> JobState {
    let left_behind = runner_state
        .and_then(|state| state.tool_pid)
        .is_some_and(|pid| result.leftover_processes.contains(&pid));
    if left_behind && tool_survives(runner_state) {
        JobState::Orphaned
    } else {
        JobState::Finished
    }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::{RequestTool, Resources, SCHEMA};
    use crate::time::format_rfc3339;

    fn request(created: SystemTime, created_mono_ms: Option<u64>) -> Request {
        Request {
            schema: SCHEMA,
            job_id: String::new(),
            created_at: format_rfc3339(created),
            created_mono_ms,
            title: String::new(),
            tool: RequestTool {
                id: String::new(),
                name: String::new(),
                program: String::new(),
                sha256: String::new(),
                bundle_id: None,
                rshogi_commit: None,
            },
            argv: Vec::new(),
            cwd: String::new(),
            env: Default::default(),
            values: Default::default(),
            plan: Value::Null,
            resources: Resources::default(),
            parent_job_id: None,
            saved_engine_options: None,
        }
    }

    #[test]
    fn launch_grace_follows_the_monotonic_clock_when_it_is_recorded() {
        let now = SystemTime::now();
        let grace = LAUNCH_GRACE.as_millis() as u64;
        let hour = Duration::from_secs(3600);
        let recorded = request(now - hour, Some(1_000));
        assert!(within_launch_grace(&recorded, now, Some(1_000 + grace)));
        assert!(!within_launch_grace(&recorded, now, Some(1_001 + grace)));
        assert!(
            !within_launch_grace(&recorded, now, Some(999)),
            "the machine restarted"
        );
        assert!(
            !within_launch_grace(&request(now, Some(1_000)), now - hour, Some(2_000 + grace)),
            "turning the wall clock back does not reopen the window"
        );

        let unrecorded = request(now, None);
        assert!(within_launch_grace(
            &unrecorded,
            now + LAUNCH_GRACE - Duration::from_secs(1),
            Some(5)
        ));
        assert!(!within_launch_grace(
            &unrecorded,
            now + LAUNCH_GRACE + Duration::from_secs(2),
            None
        ));
        assert!(!within_launch_grace(
            &unrecorded,
            now - LAUNCH_GRACE - Duration::from_secs(2),
            None
        ));
    }
}
