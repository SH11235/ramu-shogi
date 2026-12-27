//! アプリの command とイベントが画面とやり取りする値のうち、ジョブの管理 (`host`) に属さないもの。
//! TypeScript 側の型 (`apps/desktop/src/tools/api.ts`) と、試験が生成する見本で照らし合わせる。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnClose {
    #[default]
    Ask,
    KeepRunning,
    Stop,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolsSettings {
    #[serde(default)]
    pub external_tools_dir: Option<String>,
    /// 同梱と外部の両方にあるツールのうち、外部のものを使う名前。
    #[serde(default)]
    pub prefer_external: Vec<String>,
    #[serde(default)]
    pub on_close: OnClose,
}

#[derive(Debug, Clone, Serialize)]
pub struct Platform {
    pub keeps_running_after_exit: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct EngineChoice {
    /// `bundled` か、登録済みの USI エンジンの id。
    pub id: String,
    pub display_name: String,
    pub available: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct NnuePaths {
    pub nnue_path: String,
    pub progress_coeff_path: Option<String>,
}

/// 対局評価のジョブの出力先を、集計のツールで読んだ結果。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MatchSummary {
    /// 集計のツールが出した JSON そのまま。出せなかったときは `null`。
    pub analysis: serde_json::Value,
    /// 途中までの対局だけの集計 (正式な採否には使えない)。
    pub partial: bool,
    /// 集計を出せなかった理由。
    pub error: Option<String>,
}

/// イベント `tools://job-updated`
#[derive(Debug, Clone, Serialize)]
pub struct JobUpdated {
    pub job_id: String,
}

/// イベント `tools://close-requested`
#[derive(Debug, Clone, Serialize)]
pub struct CloseRequested {
    pub job_ids: Vec<String>,
    pub on_close: OnClose,
    pub keeps_running_after_exit: bool,
}

#[cfg(test)]
mod tests {
    use serde::Serialize;
    use serde_json::{Value, json};

    use super::*;
    use crate::argv::{ValuesError, ValuesErrorReason};
    use crate::error::{ToolsError, ToolsErrorCode};
    use crate::files::{
        JobResult, LogGenerations, Request, RequestTool, Resources, RunnerPhase, RunnerState,
        SCHEMA, StopMode,
    };
    use crate::host::{
        Conflict, FreeSpace, JobDetail, JobPage, JobStarted, JobSummary, LogSizes, RestartOption,
        RestartPlan, ToolSource, ToolSummary, ValidateReport,
    };
    use crate::joblog::{LogChunk, LogCursor};
    use crate::judge::JobState;

    fn export(out: &mut String, name: &str, ts_type: &str, samples: Vec<Value>) {
        out.push_str(&format!("\nexport const {name} = [\n"));
        for sample in samples {
            out.push_str(&format!("    {sample},\n"));
        }
        out.push_str(&format!("] satisfies {ts_type}[];\n"));
    }

    fn values<T: Serialize>(samples: &[T]) -> Vec<Value> {
        samples
            .iter()
            .map(|sample| serde_json::to_value(sample).unwrap())
            .collect()
    }

    fn job_states() -> Vec<JobState> {
        use JobState::*;
        let all = vec![
            Launching,
            Running,
            Stopping,
            Finished,
            Orphaned,
            Interrupted,
            Unknown,
        ];
        for state in &all {
            // 状態を増やしたら、ここでコンパイルが止まる。
            match state {
                Launching | Running | Stopping | Finished | Orphaned | Interrupted | Unknown => {}
            }
        }
        all
    }

    fn error_codes() -> Vec<ToolsErrorCode> {
        use ToolsErrorCode::*;
        let all = vec![
            ToolNotFound,
            ToolUnavailable,
            InvalidValues,
            ValidationFailed,
            ValidationUnavailable,
            OverwriteNotConfirmed,
            OutputConflict,
            OutputInAppData,
            OutputNotSpecified,
            NnueNotFound,
            RunnerUnavailable,
            JobNotFound,
            JobActive,
            ResumeUnavailable,
            PathNotInJob,
            JobsStillRunning,
            JobRecordUnreadable,
            NotAMatchJob,
            StopFailed,
            AppClosing,
            Io,
        ];
        for code in &all {
            match code {
                ToolNotFound
                | ToolUnavailable
                | InvalidValues
                | ValidationFailed
                | ValidationUnavailable
                | OverwriteNotConfirmed
                | OutputConflict
                | OutputInAppData
                | OutputNotSpecified
                | NnueNotFound
                | RunnerUnavailable
                | JobNotFound
                | JobActive
                | ResumeUnavailable
                | PathNotInJob
                | JobsStillRunning
                | JobRecordUnreadable
                | NotAMatchJob
                | StopFailed
                | AppClosing
                | Io => {}
            }
        }
        all
    }

    fn value_error_reasons() -> Vec<ValuesErrorReason> {
        use ValuesErrorReason::*;
        let all = vec![
            UnknownArg,
            NotAllowed,
            Unavailable,
            WrongType,
            EmptyValue,
            InvalidCharacter,
            NotAPossibleValue,
            ContainsDelimiter,
            ValueCount,
            DashValue,
            InvalidEngineReference,
            EngineUnresolved,
            InvalidUsiOption,
            InvalidIndexedValue,
            NotAbsolute,
            UnknownSubcommand,
            MissingSubcommand,
        ];
        for reason in &all {
            match reason {
                UnknownArg
                | NotAllowed
                | Unavailable
                | WrongType
                | EmptyValue
                | InvalidCharacter
                | NotAPossibleValue
                | ContainsDelimiter
                | ValueCount
                | DashValue
                | InvalidEngineReference
                | EngineUnresolved
                | InvalidUsiOption
                | InvalidIndexedValue
                | NotAbsolute
                | UnknownSubcommand
                | MissingSubcommand => {}
            }
        }
        all
    }

    fn request() -> Request {
        Request {
            schema: SCHEMA,
            job_id: "j".into(),
            created_at: "2026-12-16T12:34:56Z".into(),
            created_mono_ms: Some(1),
            title: "t".into(),
            tool: RequestTool {
                id: "bundled:shuffle_psv".into(),
                name: "shuffle_psv".into(),
                program: "/p".into(),
                sha256: "s".into(),
                bundle_id: Some("b".into()),
                rshogi_commit: None,
            },
            argv: vec!["--force".into()],
            cwd: "/c".into(),
            env: [("K".to_owned(), "V".to_owned())].into(),
            values: json!({ "force": true, "input": "a", "tag": ["x"] })
                .as_object()
                .unwrap()
                .clone(),
            plan: plan(),
            resources: Resources {
                writes: vec!["/o".into()],
                read_roots: vec!["/i".into()],
                nnue_ids: vec!["n".into()],
                engine_ids: vec!["bundled".into()],
            },
            parent_job_id: None,
            saved_engine_options: None,
        }
    }

    fn plan() -> Value {
        json!({
            "inputs": [
                { "path": "/i", "bytes": 1, "records": null },
                { "path": "/j", "bytes": null, "records": null },
            ],
            "inputs_truncated": false,
            "outputs": [{ "path": "/o", "kind": "file", "exists": true, "on_existing": "overwrite" }],
            "temp_dirs": ["/t"],
            "estimated_memory_bytes": 1,
            "estimated_output_bytes": null,
            "estimated_temp_bytes": null,
        })
    }

    fn status() -> Value {
        json!({
            "schema": 1, "seq": 2, "tool": "shuffle_psv", "pid": 3, "state": "running",
            "outcome": null, "error": null,
            "phase": { "id": "work", "label": "work", "index": 1, "count": null },
            "progress": {
                "completed": 1, "total": null, "skipped": 0, "unit": "records", "rate": 0.5,
                "eta_secs": null,
            },
            "current": "a.psv", "message": null, "metrics": { "sprt_llr": 1.2 },
            "artifacts": [{ "role": "output", "path": "/o", "complete": false }],
            "resumable": false, "updated_at": "2026-12-16T12:34:56Z",
        })
    }

    fn runner_state() -> RunnerState {
        RunnerState {
            schema: SCHEMA,
            phase: RunnerPhase::Stopping,
            runner_pid: 1,
            tool_pid: Some(2),
            tool_started_at: Some("2026-12-16T12:34:56Z".into()),
            tool_start_id: Some("id".into()),
            started_at: "2026-12-16T12:34:55Z".into(),
            updated_at: "2026-12-16T12:35:00Z".into(),
            stop: Some(StopMode::Graceful),
            log_generations: LogGenerations {
                stdout: 1,
                stderr: 0,
            },
        }
    }

    fn result() -> JobResult {
        JobResult {
            schema: SCHEMA,
            outcome: "killed".into(),
            exit_code: None,
            signal: Some(9),
            tool_outcome: Some("stopped".into()),
            error: Some("e".into()),
            leftover_processes: vec![4],
            artifacts: vec![json!({ "role": "partial", "path": "/o", "complete": false })],
            resumable: true,
            started_at: Some("2026-12-16T12:34:56Z".into()),
            finished_at: "2026-12-16T12:40:00Z".into(),
        }
    }

    fn summary(state: JobState, finished: bool) -> JobSummary {
        JobSummary {
            job_id: "j".into(),
            title: "t".into(),
            tool_id: "bundled:shuffle_psv".into(),
            tool_name: "shuffle_psv".into(),
            state,
            outcome: finished.then(|| "failed".to_owned()),
            error: finished.then(|| "e".to_owned()),
            progress: if finished {
                Value::Null
            } else {
                status()["progress"].clone()
            },
            phase: if finished {
                Value::Null
            } else {
                status()["phase"].clone()
            },
            current: (!finished).then(|| "a.psv".to_owned()),
            created_at: "2026-12-16T12:34:50Z".into(),
            started_at: (!finished).then(|| "2026-12-16T12:34:56Z".to_owned()),
            finished_at: finished.then(|| "2026-12-16T12:40:00Z".to_owned()),
            seen: finished,
            resumable: finished,
        }
    }

    fn fixture() -> String {
        let mut out = String::from(
            "// Generated by tools_contract_matches_typescript_fixture.\n\
             import type {\n    \
             CloseRequested,\n    EngineChoice,\n    JobDetail,\n    JobPage,\n    JobStarted,\n    \
             JobState,\n    JobUpdated,\n    LogChunk,\n    MatchSummary,\n    NnuePaths,\n    RestartPlan,\n    \
             ToolSummary,\n    ToolsErrorCode,\n    ToolsErrorPayload,\n    ToolsPlatform,\n    \
             ToolsSettings,\n    ValidateReport,\n    ValuesError,\n    ValuesErrorReason,\n\
             } from \"../../../src/tools/api\";\n",
        );
        let capabilities = json!({
            "validate_only": true, "job_status_file": true, "job_stop_file": true,
            "resume": { "mode": "flag", "args": ["resume"] },
        });
        export(
            &mut out,
            "toolSummaries",
            "ToolSummary",
            values(&[
                ToolSummary {
                    id: "bundled:shuffle_psv".into(),
                    name: "shuffle_psv".into(),
                    source: ToolSource::Bundled,
                    available: true,
                    unavailable_reason: None,
                    about: Some("a".into()),
                    capabilities,
                    rshogi_commit: Some("c".into()),
                    features: vec!["nnue-arch".into()],
                },
                ToolSummary {
                    id: "external:gensfen".into(),
                    name: "gensfen".into(),
                    source: ToolSource::External,
                    available: false,
                    unavailable_reason: Some("r".into()),
                    about: None,
                    capabilities: Value::Null,
                    rshogi_commit: None,
                    features: Vec::new(),
                },
            ]),
        );
        let validation = json!({
            "schema": 1, "ok": false,
            "errors": [{ "code": "conflict", "args": ["a", "b"], "message": "m" }],
            "warnings": [{ "code": "memory", "args": [], "message": "m" }],
            "deferred_checks": [{ "code": "nnue_format", "message": "m" }],
            "plan": plan(),
        });
        let unparsed = json!({
            "schema": 1, "ok": false, "errors": [], "warnings": [], "deferred_checks": [],
            "plan": null,
        });
        export(
            &mut out,
            "validateReports",
            "ValidateReport",
            values(&[
                ValidateReport {
                    validation,
                    argv: vec!["--force".into()],
                    conflicts: vec![Conflict {
                        job_id: "j".into(),
                        title: "t".into(),
                        path: "/o".into(),
                    }],
                    free_space: vec![
                        FreeSpace {
                            path: "/o".into(),
                            available_bytes: Some(1),
                        },
                        FreeSpace {
                            path: "/t".into(),
                            available_bytes: None,
                        },
                    ],
                },
                ValidateReport {
                    validation: unparsed,
                    argv: Vec::new(),
                    conflicts: Vec::new(),
                    free_space: Vec::new(),
                },
            ]),
        );
        export(
            &mut out,
            "jobsStarted",
            "JobStarted",
            values(&[JobStarted { job_id: "j".into() }]),
        );
        let refuse = |reason: &str| RestartOption {
            available: false,
            reason: Some(reason.to_owned()),
            values: None,
            unlocks: false,
        };
        export(
            &mut out,
            "restartPlans",
            "RestartPlan",
            values(&[
                RestartPlan {
                    continuation_job_id: None,
                    resume: RestartOption {
                        available: true,
                        reason: None,
                        values: Some(request().values),
                        unlocks: false,
                    },
                    rerun: refuse("tool_missing"),
                },
                RestartPlan {
                    continuation_job_id: None,
                    resume: RestartOption {
                        available: true,
                        reason: None,
                        values: Some(request().values),
                        unlocks: true,
                    },
                    rerun: RestartOption {
                        available: true,
                        reason: None,
                        values: Some(request().values),
                        unlocks: false,
                    },
                },
                RestartPlan {
                    continuation_job_id: None,
                    resume: refuse("not_supported"),
                    rerun: refuse("tool_missing"),
                },
                RestartPlan {
                    continuation_job_id: None,
                    resume: refuse("not_resumable"),
                    rerun: refuse("tool_missing"),
                },
                RestartPlan {
                    continuation_job_id: None,
                    resume: refuse("job_active"),
                    rerun: refuse("tool_missing"),
                },
                RestartPlan {
                    continuation_job_id: None,
                    resume: refuse("tool_changed"),
                    rerun: refuse("tool_missing"),
                },
            ]),
        );
        export(&mut out, "jobStates", "JobState", values(&job_states()));
        export(
            &mut out,
            "jobPages",
            "JobPage",
            values(&[JobPage {
                jobs: vec![
                    summary(JobState::Running, false),
                    summary(JobState::Finished, true),
                ],
                has_more: true,
            }]),
        );
        export(
            &mut out,
            "jobDetails",
            "JobDetail",
            values(&[
                JobDetail {
                    summary: summary(JobState::Stopping, false),
                    request: serde_json::to_value(request()).unwrap(),
                    runner_state: serde_json::to_value(runner_state()).unwrap(),
                    status: status(),
                    result: Value::Null,
                    artifacts: status()["artifacts"].as_array().unwrap().clone(),
                    log_sizes: LogSizes {
                        stdout: 1,
                        stderr: 2,
                    },
                },
                JobDetail {
                    summary: summary(JobState::Finished, true),
                    request: serde_json::to_value(request()).unwrap(),
                    runner_state: Value::Null,
                    status: Value::Null,
                    result: serde_json::to_value(result()).unwrap(),
                    artifacts: result().artifacts,
                    log_sizes: LogSizes {
                        stdout: 0,
                        stderr: 0,
                    },
                },
            ]),
        );
        export(
            &mut out,
            "logChunks",
            "LogChunk",
            values(&[LogChunk {
                text: "x".into(),
                next_cursor: LogCursor {
                    generation: 1,
                    offset: 2,
                },
                truncated: true,
            }]),
        );
        export(
            &mut out,
            "engineChoices",
            "EngineChoice",
            values(&[EngineChoice {
                id: "bundled".into(),
                display_name: "rshogi".into(),
                available: true,
            }]),
        );
        export(
            &mut out,
            "matchSummaries",
            "MatchSummary",
            values(&[
                MatchSummary {
                    analysis: json!([{ "extra": { "invalid": true } }]),
                    partial: true,
                    error: None,
                },
                MatchSummary {
                    analysis: Value::Null,
                    partial: false,
                    error: Some("e".into()),
                },
            ]),
        );
        export(
            &mut out,
            "nnuePaths",
            "NnuePaths",
            values(&[
                NnuePaths {
                    nnue_path: "/n".into(),
                    progress_coeff_path: Some("/p".into()),
                },
                NnuePaths {
                    nnue_path: "/n".into(),
                    progress_coeff_path: None,
                },
            ]),
        );
        export(
            &mut out,
            "settings",
            "ToolsSettings",
            values(&[
                ToolsSettings::default(),
                ToolsSettings {
                    external_tools_dir: Some("/e".into()),
                    prefer_external: vec!["gensfen".into()],
                    on_close: OnClose::KeepRunning,
                },
                ToolsSettings {
                    on_close: OnClose::Stop,
                    ..ToolsSettings::default()
                },
            ]),
        );
        export(
            &mut out,
            "platforms",
            "ToolsPlatform",
            values(&[Platform {
                keeps_running_after_exit: false,
            }]),
        );
        export(
            &mut out,
            "jobUpdates",
            "JobUpdated",
            values(&[JobUpdated { job_id: "j".into() }]),
        );
        export(
            &mut out,
            "closeRequests",
            "CloseRequested",
            values(&[CloseRequested {
                job_ids: vec!["j".into()],
                on_close: OnClose::Ask,
                keeps_running_after_exit: false,
            }]),
        );
        export(
            &mut out,
            "errorCodes",
            "ToolsErrorCode",
            values(&error_codes()),
        );
        export(
            &mut out,
            "errors",
            "ToolsErrorPayload",
            values(&[
                ToolsError::new(ToolsErrorCode::JobNotFound, "m"),
                ToolsError::with_detail(ToolsErrorCode::OutputConflict, "m", "/o"),
            ]),
        );
        export(
            &mut out,
            "valueErrorReasons",
            "ValuesErrorReason",
            values(&value_error_reasons()),
        );
        export(
            &mut out,
            "valueErrors",
            "ValuesError",
            values(&[ValuesError {
                arg: "a".into(),
                reason: ValuesErrorReason::WrongType,
                message: "m".into(),
            }]),
        );
        out
    }

    #[test]
    fn tools_contract_matches_typescript_fixture() {
        let expected = fixture();
        let fixture = include_str!("../../../tests/fixtures/toolsContract.ts");
        assert!(
            fixture.replace("\r\n", "\n") == expected,
            "Update tests/fixtures/toolsContract.ts with:\n{expected}"
        );
    }
}
