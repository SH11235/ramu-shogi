//! アプリの command の中身のうち、Tauri に依らない部分: ツールの一覧、検証、ジョブの開始と管理。

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::argv::{BuiltArgv, EngineResolver, build_argv};
use crate::capture::run_captured;
use crate::catalog::{
    DescribeCache, InstalledBundle, LoadedDescribe, install_bundle, scan_external,
};
use crate::describe::ResumeMode;
use crate::error::{ToolsError, ToolsErrorCode as Code};
use crate::files::{
    CONTROL_FILE, Control, REQUEST_FILE, Request, RequestTool, Resources, SCHEMA, SEEN_FILE,
    STATUS_FILE, STOP_FILE, StopMode, read_json, write_json_replace,
};
use crate::joblog::{LogChunk, LogCursor, LogStream, log_size, read_log, rotated_path};
use crate::judge::{JobSnapshot, JobState, snapshot};
use crate::launch::spawn_detached;
use crate::paths::{Target, available_bytes, is_within, normalize};
use crate::process;
use crate::time::now_rfc3339;

const VALIDATE_TIMEOUT: Duration = Duration::from_secs(60);
const VALIDATE_MAX_BYTES: usize = 16 * 1024 * 1024;
const VALIDATION_SCHEMA: u64 = 1;
const BUNDLED_ENGINE: &str = "bundled";
const MAX_PAGE: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolSource {
    Bundled,
    External,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ToolSummary {
    pub id: String,
    pub name: String,
    pub source: ToolSource,
    pub available: bool,
    pub unavailable_reason: Option<String>,
    pub about: Option<String>,
    /// 引数定義の `capabilities` そのまま。定義を取れなければ `null`。
    pub capabilities: Value,
    pub rshogi_commit: Option<String>,
    pub features: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Conflict {
    pub job_id: String,
    pub title: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FreeSpace {
    pub path: String,
    pub available_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ValidateReport {
    pub validation: Value,
    pub argv: Vec<String>,
    pub conflicts: Vec<Conflict>,
    pub free_space: Vec<FreeSpace>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct JobStarted {
    pub job_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RestartOption {
    pub available: bool,
    /// 出せない理由: `not_supported`・`not_resumable`・`job_active`・`tool_missing`・`tool_changed`
    pub reason: Option<String>,
    pub values: Option<Map<String, Value>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RestartPlan {
    pub resume: RestartOption,
    pub rerun: RestartOption,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JobSummary {
    pub job_id: String,
    pub title: String,
    pub tool_id: String,
    pub tool_name: String,
    pub state: JobState,
    pub outcome: Option<String>,
    pub error: Option<String>,
    pub progress: Value,
    pub phase: Value,
    pub current: Option<String>,
    pub created_at: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub seen: bool,
    pub resumable: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct LogSizes {
    pub stdout: u64,
    pub stderr: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JobDetail {
    #[serde(flatten)]
    pub summary: JobSummary,
    pub request: Value,
    pub runner_state: Value,
    pub status: Value,
    pub result: Value,
    pub artifacts: Vec<Value>,
    pub log_sizes: LogSizes,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JobPage {
    pub jobs: Vec<JobSummary>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RevealTarget {
    Artifact,
    Log,
    JobDir,
}

/// `tools_job_start` が画面から受け取るもの。`job_id` は呼ぶ側が新しく作る。
#[derive(Debug, Clone)]
pub struct StartArgs {
    pub job_id: String,
    pub tool_id: String,
    pub values: Map<String, Value>,
    pub title: String,
    pub confirmed_overwrites: Vec<String>,
    pub nnue_ids: Vec<String>,
    pub parent_job_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ResolvedTool {
    pub id: String,
    pub name: String,
    pub source: ToolSource,
    pub program: PathBuf,
    pub sha256: String,
    pub bundle_id: Option<String>,
    pub rshogi_commit: Option<String>,
    pub describe: Arc<LoadedDescribe>,
}

#[derive(Debug, Default, Deserialize)]
struct Plan {
    #[serde(default)]
    inputs: Vec<PlanInput>,
    #[serde(default)]
    outputs: Vec<PlanOutput>,
    #[serde(default)]
    temp_dirs: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct PlanInput {
    path: String,
}

#[derive(Debug, Deserialize)]
struct PlanOutput {
    path: String,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    exists: bool,
    #[serde(default)]
    on_existing: String,
}

impl Plan {
    fn from_value(plan: &Value) -> Self {
        serde_json::from_value(plan.clone()).unwrap_or_default()
    }

    fn writes(&self) -> Vec<(String, Target)> {
        self.outputs
            .iter()
            .map(|output| {
                (
                    output.path.clone(),
                    Target::new(&output.path, output.kind == "prefix"),
                )
            })
            .chain(
                self.temp_dirs
                    .iter()
                    .map(|dir| (dir.clone(), Target::new(dir, false))),
            )
            .collect()
    }

    fn reads(&self) -> Vec<(String, Target)> {
        self.inputs
            .iter()
            .map(|input| (input.path.clone(), Target::new(&input.path, false)))
            .collect()
    }
}

pub struct ToolsHost {
    data_dir: PathBuf,
    /// アプリの resources の中の、同梱物の置き場。
    bundle_source: Option<PathBuf>,
    bundle: OnceLock<Result<Option<Arc<InstalledBundle>>, String>>,
    describes: DescribeCache,
    /// 同梱物の代わりに使う runner (開発中に、手元で build したものを指す)。
    runner_override: Option<PathBuf>,
    /// 重なりの検査から `request.json` を置くまでを、他の開始と入れ違いにしない。
    start_guard: Mutex<()>,
}

fn is_job_id(text: &str) -> bool {
    text.len() == 36 && text.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

fn is_uuid(text: &str) -> bool {
    is_job_id(text)
        && text
            .bytes()
            .enumerate()
            .all(|(i, b)| (b == b'-') == matches!(i, 8 | 13 | 18 | 23))
}

impl ToolsHost {
    pub fn new(data_dir: PathBuf, bundle_source: Option<PathBuf>) -> Self {
        let describes = DescribeCache::new(data_dir.join("tools").join("describe-cache"));
        Self {
            data_dir,
            bundle_source,
            bundle: OnceLock::new(),
            describes,
            runner_override: None,
            start_guard: Mutex::new(()),
        }
    }

    pub fn with_runner_override(mut self, runner: Option<PathBuf>) -> Self {
        self.runner_override = runner;
        self
    }

    fn runner(&self) -> Result<PathBuf, ToolsError> {
        if let Some(runner) = &self.runner_override {
            return Ok(runner.clone());
        }
        self.bundled_program("runner", None)
            .map_err(|error| {
                ToolsError::with_detail(Code::RunnerUnavailable, "Runner unavailable", error)
            })?
            .ok_or_else(|| ToolsError::new(Code::RunnerUnavailable, "No bundled runner"))
    }

    pub fn tools_dir(&self) -> PathBuf {
        self.data_dir.join("tools")
    }

    pub fn jobs_dir(&self) -> PathBuf {
        self.tools_dir().join("jobs")
    }

    pub fn nnue_dir(&self) -> PathBuf {
        self.data_dir.join("nnue")
    }

    pub fn job_dir(&self, job_id: &str) -> Result<PathBuf, ToolsError> {
        let dir = self.jobs_dir().join(job_id);
        if is_job_id(job_id) && dir.join(REQUEST_FILE).is_file() {
            Ok(dir)
        } else {
            Err(ToolsError::new(Code::JobNotFound, "No such job"))
        }
    }

    /// 同梱物を (初回だけ) 写して返す。同梱物が無ければ `None`。
    pub fn bundle(&self) -> Result<Option<Arc<InstalledBundle>>, String> {
        self.bundle
            .get_or_init(|| match &self.bundle_source {
                Some(source) => install_bundle(source, &self.tools_dir().join("dist"))
                    .map(|bundle| bundle.map(Arc::new)),
                None => Ok(None),
            })
            .clone()
    }

    fn bundled_program(&self, kind: &str, name: Option<&str>) -> Result<Option<PathBuf>, String> {
        let Some(bundle) = self.bundle()? else {
            return Ok(None);
        };
        match bundle.file(kind, name) {
            Some(file) => bundle.verified_path(file).map(Some),
            None => Ok(None),
        }
    }

    pub fn bundled_engine(&self) -> Option<PathBuf> {
        self.bundled_program("engine", None).ok().flatten()
    }

    fn summarize(
        &self,
        id: String,
        name: &str,
        source: ToolSource,
        resolved: Result<ResolvedTool, ToolsError>,
    ) -> ToolSummary {
        match resolved {
            Ok(tool) => ToolSummary {
                id,
                name: name.to_owned(),
                source,
                available: true,
                unavailable_reason: None,
                about: tool.describe.parsed.command.about.clone(),
                capabilities: tool
                    .describe
                    .raw
                    .get("capabilities")
                    .cloned()
                    .unwrap_or(Value::Null),
                rshogi_commit: tool.rshogi_commit,
                features: tool.describe.parsed.build.features.clone(),
            },
            Err(error) => ToolSummary {
                id,
                name: name.to_owned(),
                source,
                available: false,
                unavailable_reason: Some(error.detail.unwrap_or(error.message)),
                about: None,
                capabilities: Value::Null,
                rshogi_commit: None,
                features: Vec::new(),
            },
        }
    }

    pub fn list_tools(&self, external_dir: Option<&Path>) -> Vec<ToolSummary> {
        let mut tools = Vec::new();
        if let Ok(Some(bundle)) = self.bundle() {
            for file in bundle
                .manifest
                .files
                .iter()
                .filter(|file| file.kind == "tool")
            {
                let id = format!("bundled:{}", file.name);
                let resolved = self.resolve_tool(&id, external_dir);
                tools.push(self.summarize(id, &file.name, ToolSource::Bundled, resolved));
            }
        }
        for (name, _) in external_dir.map(scan_external).unwrap_or_default() {
            let id = format!("external:{name}");
            let resolved = self.resolve_tool(&id, external_dir);
            tools.push(self.summarize(id, name, ToolSource::External, resolved));
        }
        tools
    }

    /// 実行ファイルの中身を確かめ、引数定義を取る。外部のツールは呼ぶたびに sha256 を見直す。
    pub fn resolve_tool(
        &self,
        tool_id: &str,
        external_dir: Option<&Path>,
    ) -> Result<ResolvedTool, ToolsError> {
        let not_found = || ToolsError::new(Code::ToolNotFound, format!("No such tool: {tool_id}"));
        let unavailable = |reason: String| {
            ToolsError::with_detail(Code::ToolUnavailable, "Tool unavailable", reason)
        };
        let (source, name) = match tool_id.split_once(':') {
            Some(("bundled", name)) => (ToolSource::Bundled, name),
            Some(("external", name)) => (ToolSource::External, name),
            _ => return Err(not_found()),
        };
        let (program, sha256, bundle_id, bundle_commit) = match source {
            ToolSource::Bundled => {
                let bundle = self.bundle().map_err(unavailable)?.ok_or_else(not_found)?;
                let file = bundle.file("tool", Some(name)).ok_or_else(not_found)?;
                let program = bundle.verified_path(file).map_err(unavailable)?;
                let commit = bundle.manifest.rshogi_commit.clone();
                (
                    program,
                    file.sha256.clone(),
                    Some(bundle.bundle_id.clone()),
                    commit,
                )
            }
            ToolSource::External => {
                let (_, program) = external_dir
                    .map(scan_external)
                    .unwrap_or_default()
                    .into_iter()
                    .find(|(known, _)| *known == name)
                    .ok_or_else(not_found)?;
                let sha256 = self
                    .describes
                    .sha256(&program)
                    .map_err(|error| unavailable(error.to_string()))?;
                (program, sha256, None, None)
            }
        };
        let describe = self
            .describes
            .load(&program, &sha256, name)
            .map_err(unavailable)?;
        let rshogi_commit = bundle_commit.or_else(|| describe.parsed.build.commit.clone());
        Ok(ResolvedTool {
            id: tool_id.to_owned(),
            name: name.to_owned(),
            source,
            program,
            sha256,
            bundle_id,
            rshogi_commit,
            describe,
        })
    }

    fn build(
        &self,
        tool: &ResolvedTool,
        values: &Map<String, Value>,
        resolve_registered_engine: EngineResolver<'_>,
    ) -> Result<BuiltArgv, ToolsError> {
        let resolve = |engine_id: &str| {
            if engine_id == BUNDLED_ENGINE {
                self.bundled_engine()
                    .map(|path| path.display().to_string())
                    .ok_or_else(|| "the bundled engine is not available".to_owned())
            } else {
                resolve_registered_engine(engine_id)
            }
        };
        build_argv(&tool.describe.parsed, values, &resolve).map_err(|error| {
            let detail = serde_json::to_string(&error).unwrap_or_default();
            ToolsError {
                code: Code::InvalidValues,
                message: format!("Invalid value for {}: {}", error.arg, error.message),
                detail: Some(detail),
            }
        })
    }

    fn run_validation(&self, tool: &ResolvedTool, built: &BuiltArgv) -> Result<Value, ToolsError> {
        let unavailable = |detail: String| {
            ToolsError::with_detail(
                Code::ValidationUnavailable,
                "Validation could not run",
                detail,
            )
        };
        let tools_dir = self.tools_dir();
        fs::create_dir_all(&tools_dir).map_err(|error| ToolsError::io("tools directory", error))?;
        let argv = built.assemble(&["--validate-only".to_owned()]);
        let captured = run_captured(
            &tool.program,
            &argv,
            Some(&tools_dir),
            VALIDATE_TIMEOUT,
            VALIDATE_MAX_BYTES,
        )
        .map_err(|error| unavailable(error.to_string()))?;
        let code = captured.status.and_then(|status| status.code());
        let report: Option<Value> = serde_json::from_slice(&captured.stdout).ok();
        match (code, report) {
            (Some(code @ (0 | 2)), Some(report))
                if report.get("schema").and_then(Value::as_u64) == Some(VALIDATION_SCHEMA)
                    && report.get("ok").and_then(Value::as_bool) == Some(code == 0) =>
            {
                Ok(report)
            }
            (code, _) => Err(unavailable(format!(
                "exit code {code:?}; {}",
                captured.stderr_tail.lines().last().unwrap_or_default()
            ))),
        }
    }

    fn conflicts(&self, plan: &Plan) -> Vec<Conflict> {
        let (reads, writes) = (plan.reads(), plan.writes());
        let mut conflicts = Vec::new();
        for job in self
            .snapshots()
            .into_iter()
            .filter(|job| job.state.is_active())
        {
            let Some(request) = &job.request else {
                continue;
            };
            let theirs = Plan::from_value(&request.plan);
            let mut their_writes = theirs.writes();
            if their_writes.is_empty() {
                their_writes = request
                    .resources
                    .writes
                    .iter()
                    .map(|path| (path.clone(), Target::new(path, false)))
                    .collect();
            }
            let their_reads = theirs.reads();
            let hit = writes
                .iter()
                .find(|(_, mine)| {
                    their_writes
                        .iter()
                        .chain(&their_reads)
                        .any(|(_, other)| mine.overlaps(other))
                })
                .or_else(|| {
                    reads.iter().find(|(_, mine)| {
                        their_writes.iter().any(|(_, other)| mine.overlaps(other))
                    })
                });
            if let Some((path, _)) = hit {
                conflicts.push(Conflict {
                    job_id: request.job_id.clone(),
                    title: request.title.clone(),
                    path: path.clone(),
                });
            }
        }
        conflicts
    }

    fn write_inside_app_data(&self, plan: &Plan) -> Option<String> {
        let reserved = [normalize(&self.nnue_dir()), normalize(&self.tools_dir())];
        plan.writes()
            .into_iter()
            .find(|(_, target)| reserved.iter().any(|dir| is_within(&target.path, dir)))
            .map(|(path, _)| path)
    }

    pub fn validate(
        &self,
        tool: &ResolvedTool,
        values: &Map<String, Value>,
        resolve_registered_engine: EngineResolver<'_>,
    ) -> Result<ValidateReport, ToolsError> {
        let built = self.build(tool, values, resolve_registered_engine)?;
        let validation = self.run_validation(tool, &built)?;
        let plan = Plan::from_value(validation.get("plan").unwrap_or(&Value::Null));
        let free_space = plan
            .writes()
            .into_iter()
            .map(|(path, target)| FreeSpace {
                available_bytes: available_bytes(&target.path),
                path,
            })
            .collect();
        Ok(ValidateReport {
            validation,
            argv: built.assemble(&[]),
            conflicts: self.conflicts(&plan),
            free_space,
        })
    }

    /// 続きからの実行なら、元のジョブと同じ実行ファイルを使う (再開の条件に実行ファイルが含まれる
    /// ツールがある)。それ以外は今のツール。
    fn tool_for_start(
        &self,
        args: &StartArgs,
        external_dir: Option<&Path>,
    ) -> Result<ResolvedTool, ToolsError> {
        let current = self.resolve_tool(&args.tool_id, external_dir);
        let parent: Option<Request> = args
            .parent_job_id
            .as_deref()
            .filter(|id| is_job_id(id))
            .and_then(|id| read_json(&self.jobs_dir().join(id).join(REQUEST_FILE)));
        let Some(parent) = parent.filter(|parent| parent.tool.id == args.tool_id) else {
            return current;
        };
        if current
            .as_ref()
            .is_ok_and(|tool| tool.sha256 == parent.tool.sha256)
        {
            return current;
        }
        let Some(original) = self.original_tool(&parent) else {
            // 元の実行ファイルが無いとき、続きからでない実行は今のツールで行う。
            return match current {
                Ok(tool) if !is_resume(&tool, &args.values) => Ok(tool),
                Ok(_) => Err(ToolsError::new(
                    Code::ResumeUnavailable,
                    "The executable that started this job is gone",
                )),
                Err(error) => Err(error),
            };
        };
        if is_resume(&original, &args.values) {
            Ok(original)
        } else {
            current
        }
    }

    fn original_tool(&self, parent: &Request) -> Option<ResolvedTool> {
        let program = PathBuf::from(&parent.tool.program);
        let sha256 = self.describes.sha256(&program).ok()?;
        if sha256 != parent.tool.sha256 {
            return None;
        }
        let describe = self
            .describes
            .load(&program, &sha256, &parent.tool.name)
            .ok()?;
        Some(ResolvedTool {
            id: parent.tool.id.clone(),
            name: parent.tool.name.clone(),
            source: if parent.tool.bundle_id.is_some() {
                ToolSource::Bundled
            } else {
                ToolSource::External
            },
            program,
            sha256,
            bundle_id: parent.tool.bundle_id.clone(),
            rshogi_commit: parent.tool.rshogi_commit.clone(),
            describe,
        })
    }

    pub fn start_job(
        &self,
        args: StartArgs,
        external_dir: Option<&Path>,
        resolve_registered_engine: EngineResolver<'_>,
    ) -> Result<JobStarted, ToolsError> {
        if !is_job_id(&args.job_id) {
            return Err(ToolsError::new(Code::Io, "Invalid job id"));
        }
        let tool = self.tool_for_start(&args, external_dir)?;
        let built = self.build(&tool, &args.values, resolve_registered_engine)?;
        let validation = self.run_validation(&tool, &built)?;
        if validation.get("ok").and_then(Value::as_bool) != Some(true) {
            return Err(ToolsError::new(
                Code::ValidationFailed,
                "Validation reported errors",
            ));
        }
        let plan_value = validation.get("plan").cloned().unwrap_or(Value::Null);
        let plan = Plan::from_value(&plan_value);
        if let Some(output) = plan.outputs.iter().find(|output| {
            output.exists
                && output.on_existing == "overwrite"
                && !args.confirmed_overwrites.contains(&output.path)
        }) {
            return Err(ToolsError::with_detail(
                Code::OverwriteNotConfirmed,
                "An existing output would be overwritten",
                output.path.clone(),
            ));
        }
        if let Some(path) = self.write_inside_app_data(&plan) {
            return Err(ToolsError::with_detail(
                Code::OutputInAppData,
                "Outputs cannot be placed inside the app data directory",
                path,
            ));
        }
        let runner = self.runner()?;

        let job_dir = self.jobs_dir().join(&args.job_id);
        let status_arg = format!("--job-status-file={}", job_dir.join(STATUS_FILE).display());
        let stop_arg = format!("--job-stop-file={}", job_dir.join(STOP_FILE).display());
        let argv = built.assemble(&[status_arg, stop_arg]);
        let nnue_ids = self.nnue_ids_in_use(&args.nnue_ids, &argv)?;

        let _guard = self
            .start_guard
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(conflict) = self.conflicts(&plan).into_iter().next() {
            return Err(ToolsError::with_detail(
                Code::OutputConflict,
                "A running job uses the same files",
                conflict.path,
            ));
        }
        let request = Request {
            schema: SCHEMA,
            job_id: args.job_id.clone(),
            created_at: now_rfc3339(),
            title: args.title,
            tool: RequestTool {
                id: tool.id.clone(),
                name: tool.name.clone(),
                program: tool.program.display().to_string(),
                sha256: tool.sha256.clone(),
                bundle_id: tool.bundle_id.clone(),
                rshogi_commit: tool.rshogi_commit.clone(),
            },
            argv,
            cwd: job_dir.display().to_string(),
            env: Default::default(),
            values: args.values,
            resources: Resources {
                writes: plan.writes().into_iter().map(|(path, _)| path).collect(),
                nnue_ids,
                engine_ids: built.engine_ids.clone(),
            },
            plan: plan_value,
            parent_job_id: args.parent_job_id,
        };
        fs::create_dir_all(&job_dir).map_err(|error| ToolsError::io("job directory", error))?;
        let launched = write_json_replace(&job_dir.join(REQUEST_FILE), &request, true)
            .and_then(|()| spawn_detached(&runner, &job_dir));
        if let Err(error) = launched {
            let _ = fs::remove_dir_all(&job_dir);
            return Err(ToolsError::io("Failed to start the job", error));
        }
        Ok(JobStarted {
            job_id: args.job_id,
        })
    }

    /// 画面が申告した評価関数に、引数の中に現れた管理下の評価関数のパスを足す。
    fn nnue_ids_in_use(
        &self,
        declared: &[String],
        argv: &[String],
    ) -> Result<Vec<String>, ToolsError> {
        let mut ids: BTreeSet<String> = BTreeSet::new();
        for id in declared {
            if !is_uuid(id) || !self.nnue_dir().join(format!("{id}.nnue")).is_file() {
                return Err(ToolsError::with_detail(
                    Code::NnueNotFound,
                    "No such evaluation file",
                    id,
                ));
            }
            ids.insert(id.to_ascii_lowercase());
        }
        let mut prefix = self.nnue_dir().display().to_string();
        prefix.push(std::path::MAIN_SEPARATOR);
        for word in argv {
            let mut rest = word.as_str();
            while let Some(at) = rest.find(&prefix) {
                rest = &rest[at + prefix.len()..];
                if let Some(id) = rest.get(..36).filter(|id| is_uuid(id)) {
                    ids.insert(id.to_ascii_lowercase());
                }
            }
        }
        Ok(ids.into_iter().collect())
    }

    fn snapshots(&self) -> Vec<JobSnapshot> {
        let now = SystemTime::now();
        fs::read_dir(self.jobs_dir())
            .into_iter()
            .flatten()
            .flatten()
            .filter(|entry| entry.file_name().to_str().is_some_and(is_job_id))
            .map(|entry| snapshot(&entry.path(), now))
            .filter(|job| job.request.is_some())
            .collect()
    }

    /// 評価関数や出力先を使っているかもしれないジョブ。
    pub fn active_jobs(&self) -> Vec<JobSnapshot> {
        self.snapshots()
            .into_iter()
            .filter(|job| job.state.is_active())
            .collect()
    }

    pub fn nnue_in_use(&self, nnue_id: &str) -> bool {
        self.active_jobs().iter().any(|job| {
            job.request.as_ref().is_some_and(|request| {
                request
                    .resources
                    .nnue_ids
                    .iter()
                    .any(|id| id.eq_ignore_ascii_case(nnue_id))
            })
        })
    }

    fn summary(&self, job: &JobSnapshot, request: &Request) -> JobSummary {
        let status = |name: &str| {
            job.status
                .as_ref()
                .and_then(|status| status.get(name))
                .cloned()
        };
        let text = |value: Option<Value>| value.and_then(|value| value.as_str().map(str::to_owned));
        let result = job.result.as_ref();
        JobSummary {
            job_id: request.job_id.clone(),
            title: request.title.clone(),
            tool_id: request.tool.id.clone(),
            tool_name: request.tool.name.clone(),
            state: job.state,
            outcome: result.map(|result| result.outcome.clone()),
            error: result
                .and_then(|result| result.error.clone())
                .or_else(|| text(status("error"))),
            progress: status("progress").unwrap_or(Value::Null),
            phase: status("phase").unwrap_or(Value::Null),
            current: text(status("current")),
            created_at: request.created_at.clone(),
            started_at: job
                .runner_state
                .as_ref()
                .and_then(|state| state.tool_started_at.clone()),
            finished_at: result.map(|result| result.finished_at.clone()),
            seen: self
                .jobs_dir()
                .join(&request.job_id)
                .join(SEEN_FILE)
                .exists(),
            resumable: match result {
                Some(result) => result.resumable,
                None => status("resumable")
                    .and_then(|value| value.as_bool())
                    .unwrap_or(false),
            },
        }
    }

    /// 新しい順。`before` は前のページの最後のジョブの id。
    pub fn list_jobs(&self, limit: usize, before: Option<&str>) -> JobPage {
        let mut jobs: Vec<(JobSnapshot, Request)> = self
            .snapshots()
            .into_iter()
            .filter_map(|mut job| job.request.take().map(|request| (job, request)))
            .collect();
        jobs.sort_by(|(_, a), (_, b)| (&b.created_at, &b.job_id).cmp(&(&a.created_at, &a.job_id)));
        let start = before
            .and_then(|before| {
                jobs.iter()
                    .position(|(_, request)| request.job_id == before)
            })
            .map_or(0, |index| index + 1);
        let limit = limit.clamp(1, MAX_PAGE);
        let page: Vec<JobSummary> = jobs
            .iter()
            .skip(start)
            .take(limit)
            .map(|(job, request)| self.summary(job, request))
            .collect();
        JobPage {
            has_more: jobs.len() > start + page.len(),
            jobs: page,
        }
    }

    pub fn job_snapshot(
        &self,
        job_id: &str,
    ) -> Result<(PathBuf, JobSnapshot, Request), ToolsError> {
        let dir = self.job_dir(job_id)?;
        let mut job = snapshot(&dir, SystemTime::now());
        let request = job
            .request
            .take()
            .ok_or_else(|| ToolsError::new(Code::JobNotFound, "The job request is unreadable"))?;
        Ok((dir, job, request))
    }

    pub fn get_job(&self, job_id: &str) -> Result<JobDetail, ToolsError> {
        let (dir, job, request) = self.job_snapshot(job_id)?;
        let artifacts = match &job.result {
            Some(result) => result.artifacts.clone(),
            None => job
                .status
                .as_ref()
                .and_then(|status| status.get("artifacts")?.as_array().cloned())
                .unwrap_or_default(),
        };
        Ok(JobDetail {
            summary: self.summary(&job, &request),
            request: to_value(&request),
            runner_state: job.runner_state.as_ref().map_or(Value::Null, to_value),
            status: job.status.clone().unwrap_or(Value::Null),
            result: job.result.as_ref().map_or(Value::Null, to_value),
            artifacts,
            log_sizes: LogSizes {
                stdout: log_size(&dir, LogStream::Stdout),
                stderr: log_size(&dir, LogStream::Stderr),
            },
        })
    }

    pub fn read_job_log(
        &self,
        job_id: &str,
        stream: LogStream,
        cursor: Option<LogCursor>,
        max_bytes: u64,
    ) -> Result<LogChunk, ToolsError> {
        Ok(read_log(&self.job_dir(job_id)?, stream, cursor, max_bytes))
    }

    pub fn stop_job(&self, job_id: &str, mode: StopMode) -> Result<(), ToolsError> {
        let (dir, job, _) = self.job_snapshot(job_id)?;
        match job.state {
            JobState::Finished | JobState::Interrupted => Ok(()),
            // runner がいないので、ツールに直接伝える。
            JobState::Orphaned => {
                let _ = fs::File::create(dir.join(STOP_FILE));
                if mode == StopMode::Force
                    && let Some(state) = &job.runner_state
                    && let (Some(pid), Some(start_id)) = (state.tool_pid, &state.tool_start_id)
                    && process::is_alive_with(pid, start_id)
                {
                    process::kill_pid(pid);
                }
                Ok(())
            }
            JobState::Launching | JobState::Running | JobState::Stopping | JobState::Unknown => {
                let current: Option<Control> = read_json(&dir.join(CONTROL_FILE));
                if current.is_some_and(|control| control.stop >= mode) {
                    return Ok(());
                }
                let control = Control {
                    schema: SCHEMA,
                    stop: mode,
                    at: now_rfc3339(),
                };
                write_json_replace(&dir.join(CONTROL_FILE), &control, false)
                    .map_err(|error| ToolsError::io("Failed to request the stop", error))
            }
        }
    }

    pub fn mark_seen(&self, job_ids: &[String]) {
        for job_id in job_ids {
            if let Ok(dir) = self.job_dir(job_id) {
                let _ = fs::File::create(dir.join(SEEN_FILE));
            }
        }
    }

    /// 記録だけを消す。成果物には触れない。
    pub fn remove_job(&self, job_id: &str) -> Result<(), ToolsError> {
        let (dir, job, _) = self.job_snapshot(job_id)?;
        if job.state.is_active() {
            return Err(ToolsError::new(Code::JobActive, "The job is still running"));
        }
        fs::remove_dir_all(&dir).map_err(|error| ToolsError::io("Failed to remove the job", error))
    }

    pub fn restart_plan(
        &self,
        job_id: &str,
        external_dir: Option<&Path>,
    ) -> Result<RestartPlan, ToolsError> {
        let (_, job, request) = self.job_snapshot(job_id)?;
        let refuse = |reason: &str| RestartOption {
            available: false,
            reason: Some(reason.to_owned()),
            values: None,
        };
        let offer = |values: Map<String, Value>| RestartOption {
            available: true,
            reason: None,
            values: Some(values),
        };
        let current = self.resolve_tool(&request.tool.id, external_dir).ok();
        let rerun = match &current {
            Some(_) => offer(request.values.clone()),
            None => refuse("tool_missing"),
        };
        let resumable = match &job.result {
            Some(result) => result.resumable,
            None => job
                .status
                .as_ref()
                .and_then(|status| status.get("resumable")?.as_bool())
                .unwrap_or(false),
        };
        let same_executable = current
            .clone()
            .filter(|tool| tool.sha256 == request.tool.sha256)
            .or_else(|| self.original_tool(&request));
        let resume = if job.state.is_active() {
            refuse("job_active")
        } else if !resumable {
            refuse("not_resumable")
        } else {
            match same_executable.as_ref().or(current.as_ref()) {
                None => refuse("tool_missing"),
                Some(tool) => {
                    let resume = &tool.describe.parsed.capabilities.resume;
                    match resume.mode {
                        ResumeMode::Rerun if current.is_some() => offer(request.values.clone()),
                        ResumeMode::Rerun => refuse("tool_missing"),
                        ResumeMode::Flag if same_executable.is_some() => {
                            let mut values = request.values.clone();
                            for id in &resume.args {
                                values.insert(id.clone(), Value::Bool(true));
                            }
                            offer(values)
                        }
                        ResumeMode::Flag => refuse("tool_changed"),
                        ResumeMode::None | ResumeMode::Unknown => refuse("not_supported"),
                    }
                }
            }
        };
        Ok(RestartPlan { resume, rerun })
    }

    /// OS のファイル管理で開いてよいパスを返す。そのジョブの記録に現れるパスだけを通す。
    pub fn reveal_path(
        &self,
        job_id: &str,
        target: RevealTarget,
        path: Option<&str>,
    ) -> Result<PathBuf, ToolsError> {
        let (dir, job, request) = self.job_snapshot(job_id)?;
        let refuse = || ToolsError::new(Code::PathNotInJob, "The path does not belong to the job");
        match target {
            RevealTarget::JobDir => Ok(dir),
            RevealTarget::Log => {
                let logs = [LogStream::Stdout, LogStream::Stderr]
                    .map(|stream| dir.join(stream.file_name()));
                let wanted = path.map_or_else(|| logs[0].clone(), PathBuf::from);
                logs.iter()
                    .flat_map(|log| [log.clone(), rotated_path(log)])
                    .find(|log| *log == wanted || log.file_name() == Some(wanted.as_os_str()))
                    .ok_or_else(refuse)
            }
            RevealTarget::Artifact => {
                let wanted = path.ok_or_else(refuse)?;
                let listed = |artifacts: Option<&Vec<Value>>| {
                    artifacts.is_some_and(|artifacts| {
                        artifacts
                            .iter()
                            .any(|artifact| artifact.get("path") == Some(&json!(wanted)))
                    })
                };
                let known = listed(job.result.as_ref().map(|result| &result.artifacts))
                    || listed(
                        job.status
                            .as_ref()
                            .and_then(|status| status.get("artifacts")?.as_array()),
                    )
                    || listed(request.plan.get("outputs").and_then(Value::as_array));
                if known {
                    Ok(PathBuf::from(wanted))
                } else {
                    Err(refuse())
                }
            }
        }
    }

    pub fn nnue_paths(&self, nnue_id: &str) -> Result<(PathBuf, Option<PathBuf>), ToolsError> {
        let nnue = self.nnue_dir().join(format!("{nnue_id}.nnue"));
        if !is_uuid(nnue_id) || !nnue.is_file() {
            return Err(ToolsError::with_detail(
                Code::NnueNotFound,
                "No such evaluation file",
                nnue_id,
            ));
        }
        let progress = self.nnue_dir().join(format!("{nnue_id}.progress"));
        Ok((nnue, progress.is_file().then_some(progress)))
    }
}

/// 元と同じ実行ファイルが要る「続きから」か。フラグで続けるツールの、そのフラグが全部立っているとき
/// (同じ引数でもう一度実行すると済んだ分を飛ばすツールは、今のツールで実行する)。
fn is_resume(tool: &ResolvedTool, values: &Map<String, Value>) -> bool {
    let resume = &tool.describe.parsed.capabilities.resume;
    resume.mode == ResumeMode::Flag
        && !resume.args.is_empty()
        && resume
            .args
            .iter()
            .all(|id| values.get(id) == Some(&Value::Bool(true)))
}

fn to_value(value: &impl Serialize) -> Value {
    serde_json::to_value(value).unwrap_or(Value::Null)
}
