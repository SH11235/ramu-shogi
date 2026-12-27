//! アプリの command の中身のうち、Tauri に依らない部分: ツールの一覧、検証、ジョブの開始と管理。

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::api::MatchSummary;
use crate::argv::{BuiltArgv, EngineResolver, build_argv};
use crate::capture::run_captured;
use crate::catalog::{
    DescribeCache, InstalledBundle, LoadedDescribe, ManifestFile, check_copied_dir, install_bundle,
    scan_external,
};
use crate::describe::ResumeMode;
use crate::error::{ToolsError, ToolsErrorCode as Code};
use crate::files::{
    CONTROL_FILE, CONTROL_LOCK_FILE, Control, REQUEST_FILE, Request, RequestTool, Resources,
    SCHEMA, SEEN_FILE, START_LOCK_FILE, STATUS_FILE, STOP_FILE, SavedEngineOptions, StopMode,
    read_json, write_json_replace,
};
use crate::joblog::{LogChunk, LogCursor, LogStream, log_size, read_log, rotated_path};
use crate::judge::{JobSnapshot, JobState, snapshot};
use crate::launch::spawn_detached;
use crate::lock;
use crate::paths::{Target, available_bytes, is_within, normalize};
use crate::process;
use crate::time::{monotonic_ms, now_rfc3339};

const VALIDATE_TIMEOUT: Duration = Duration::from_secs(60);
const VALIDATE_MAX_BYTES: usize = 16 * 1024 * 1024;
const VALIDATION_SCHEMA: u64 = 1;
const BUNDLED_ENGINE: &str = "bundled";
const MAX_PAGE: usize = 200;
const MATCH_TOOL: &str = "tournament";
const SUMMARY_TOOL: &str = "analyze_selfplay";
const SUMMARY_TIMEOUT: Duration = Duration::from_secs(30);
const SUMMARY_MAX_BYTES: usize = 8 * 1024 * 1024;
/// 別のアプリの窓が開始や評価関数の変更をしている間、順番を待つ上限。
const START_LOCK_WAIT: Duration = Duration::from_secs(30);
const CONTROL_LOCK_WAIT: Duration = Duration::from_secs(5);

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
    /// 前の実行が残した lock を、開始のときに外す見込み。決めるのは開始のときで、画面からは渡さない。
    pub unlocks: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RestartPlan {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub continuation_job_id: Option<String>,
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
    /// 画面が `values` に足した保存済みのオプション。そのままジョブの記録に残す。
    pub saved_engine_options: Option<SavedEngineOptions>,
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

/// 検証の結果の `plan`。安全の判断に使うので、鍵が欠けた・知らない値を持つものは読めない扱いにする。
#[derive(Debug, Default, Deserialize)]
struct Plan {
    inputs: Vec<PlanInput>,
    inputs_truncated: bool,
    outputs: Vec<PlanOutput>,
    temp_dirs: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct PlanInput {
    path: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
enum OutputKind {
    File,
    Dir,
    Prefix,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
enum OnExisting {
    Overwrite,
    Refuse,
    Resume,
    Skip,
}

#[derive(Debug, Deserialize)]
struct PlanOutput {
    path: String,
    kind: OutputKind,
    exists: bool,
    on_existing: OnExisting,
}

impl PlanOutput {
    fn target(&self) -> Target {
        Target::new(&self.path, self.kind == OutputKind::Prefix)
    }

    /// 今、上書きされるものがあるか。検証の後に別のジョブが作った出力を見落とさないために見直す。
    fn exists_now(&self) -> bool {
        let path = Path::new(&self.path);
        if self.kind != OutputKind::Prefix {
            return path.symlink_metadata().is_ok();
        }
        let (Some(parent), Some(stem)) = (path.parent(), path.file_name()) else {
            return false;
        };
        let stem = stem.to_string_lossy();
        fs::read_dir(parent).is_ok_and(|entries| {
            entries
                .flatten()
                .any(|entry| entry.file_name().to_string_lossy().starts_with(&*stem))
        })
    }
}

impl Plan {
    /// 形が合い、パスが全部絶対パスのときだけ返す。
    fn parse(plan: &Value) -> Option<Self> {
        let plan: Self = serde_json::from_value(plan.clone()).ok()?;
        let absolute = plan
            .inputs
            .iter()
            .map(|input| &input.path)
            .chain(plan.outputs.iter().map(|output| &output.path))
            .chain(&plan.temp_dirs)
            .all(|path| Path::new(path).is_absolute());
        absolute.then_some(plan)
    }

    fn writes(&self) -> Vec<(String, Target)> {
        self.outputs
            .iter()
            .map(|output| (output.path.clone(), output.target()))
            .chain(
                self.temp_dirs
                    .iter()
                    .map(|dir| (dir.clone(), Target::new(dir, false))),
            )
            .collect()
    }

    /// 読む先。入力の一覧が途中で切られていたら、載らなかった入力を見落とさないよう、入力の引数が
    /// 指す場所 (`roots`) も読む先に含める。
    fn reads(&self, roots: &[String]) -> Vec<(String, Target)> {
        let roots = roots.iter().filter(|_| self.inputs_truncated);
        self.inputs
            .iter()
            .map(|input| &input.path)
            .chain(roots)
            .map(|path| (path.clone(), Target::new(path, false)))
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
}

/// 握っている間、他の窓 (別のアプリのプロセスを含む) はジョブを始められず、評価関数も変えられない。
pub struct Exclusive {
    _lock: lock::Guard,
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

    /// ジョブの開始 (重なりの検査から runner の起動まで) と評価関数の変更の確定を、1 つずつにする。
    /// 時間のかかる処理 (検証・ファイルの写し) は握る前に済ませる。
    pub fn exclusive(&self) -> Result<Exclusive, ToolsError> {
        let tools_dir = self.tools_dir();
        fs::create_dir_all(&tools_dir).map_err(|error| ToolsError::io("tools directory", error))?;
        lock::acquire_within(&tools_dir.join(START_LOCK_FILE), START_LOCK_WAIT)
            .map(|lock| Exclusive { _lock: lock })
            .map_err(|error| ToolsError::io("Another start is in progress", error))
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
            Some(file) => self.verified(&bundle, file).map(Some),
            None => Ok(None),
        }
    }

    /// 置き場に manifest に無いファイルがあれば同梱物から写し直してから、実行ファイルを確かめる。
    fn verified(&self, bundle: &InstalledBundle, file: &ManifestFile) -> Result<PathBuf, String> {
        if !bundle.stray_files()?.is_empty() {
            let source = self
                .bundle_source
                .as_deref()
                .ok_or_else(|| "the bundle to copy from is gone".to_owned())?;
            // runner も置き場から起動するので、動いているジョブが 1 つでもあれば古い置き場は退避だけにする。
            let idle = self.active_jobs().is_ok_and(|jobs| jobs.is_empty());
            bundle.reinstall(source, idle)?;
        }
        bundle.verified_path(file)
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

    /// 実行ファイルを確かめ、引数定義を取る。
    pub fn resolve_tool(
        &self,
        tool_id: &str,
        external_dir: Option<&Path>,
    ) -> Result<ResolvedTool, ToolsError> {
        self.resolve(tool_id, external_dir, false)
    }

    /// `fresh` なら、外部のツールの中身を読んで sha256 を取り直す (ジョブを始めるとき)。そうでなければ、
    /// 大きさと更新時刻が前と同じ間は覚えている値を使う。
    fn resolve(
        &self,
        tool_id: &str,
        external_dir: Option<&Path>,
        fresh: bool,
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
                let program = self.verified(&bundle, file).map_err(unavailable)?;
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
                    .sha256(&program, fresh)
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

    fn run_validation(
        &self,
        tool: &ResolvedTool,
        built: &BuiltArgv,
        unlock: Option<&str>,
    ) -> Result<Value, ToolsError> {
        let unavailable = |detail: String| {
            ToolsError::with_detail(
                Code::ValidationUnavailable,
                "Validation could not run",
                detail,
            )
        };
        let tools_dir = self.tools_dir();
        fs::create_dir_all(&tools_dir).map_err(|error| ToolsError::io("tools directory", error))?;
        let mut extra = vec!["--validate-only".to_owned()];
        extra.extend(unlock.map(str::to_owned));
        let argv = built.assemble(&extra);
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

    /// `ok: true` の検証の結果から計画を取り出す。計画の無い・形の違う結果は、検証できなかった扱いにする。
    fn checked_plan(validation: &Value) -> Result<Plan, ToolsError> {
        Plan::parse(validation.get("plan").unwrap_or(&Value::Null)).ok_or_else(|| {
            ToolsError::with_detail(
                Code::ValidationUnavailable,
                "Validation could not run",
                "the tool reported success without a usable plan",
            )
        })
    }

    fn conflicts(&self, plan: &Plan, input_roots: &[String]) -> Result<Vec<Conflict>, ToolsError> {
        let (reads, writes) = (plan.reads(input_roots), plan.writes());
        let mut conflicts = Vec::new();
        for (_, request) in self.active_jobs()? {
            let theirs = Plan::parse(&request.plan);
            let their_writes = match &theirs {
                Some(plan) => plan.writes(),
                None => request
                    .resources
                    .writes
                    .iter()
                    .map(|path| (path.clone(), Target::new(path, false)))
                    .collect(),
            };
            let their_reads = match &theirs {
                Some(plan) => plan.reads(&request.resources.read_roots),
                None => Vec::new(),
            };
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
        Ok(conflicts)
    }

    /// 書く先のうち、画面が渡したパスのどれにも由来せず、検証のときの作業ディレクトリの下にあるもの。
    /// ツールが出力先の既定値を作業ディレクトリから決めたときに現れる。実行のときは作業ディレクトリが
    /// 違うので、検証した場所とは別の場所に書くことになる。
    fn write_from_working_directory(&self, plan: &Plan, given: &[String]) -> Option<String> {
        let cwd = normalize(&self.tools_dir());
        let given: Vec<PathBuf> = given
            .iter()
            .map(Path::new)
            .filter(|path| path.is_absolute())
            .map(normalize)
            .collect();
        plan.writes()
            .into_iter()
            .find(|(_, target)| {
                is_within(&target.path, &cwd)
                    && !given.iter().any(|path| is_within(&target.path, path))
            })
            .map(|(path, _)| path)
    }

    /// 書く先のうち、アプリのデータ置き場の中に入るもの。
    fn write_inside_app_data(&self, plan: &Plan) -> Option<String> {
        let data = Target {
            path: normalize(&self.data_dir),
            prefix: false,
        };
        plan.writes()
            .into_iter()
            .find(|(_, target)| {
                is_within(&target.path, &data.path) || (target.prefix && target.overlaps(&data))
            })
            .map(|(path, _)| path)
    }

    pub fn validate(
        &self,
        tool: &ResolvedTool,
        values: &Map<String, Value>,
        resolve_registered_engine: EngineResolver<'_>,
    ) -> Result<ValidateReport, ToolsError> {
        self.validate_with(tool, values, None, resolve_registered_engine)
    }

    /// 続きから・もう一度実行の検証。開始と同じ実行ファイルと、開始と同じ lock の扱いで検証する。
    pub fn validate_restart(
        &self,
        tool_id: &str,
        values: &Map<String, Value>,
        parent_job_id: &str,
        external_dir: Option<&Path>,
        resolve_registered_engine: EngineResolver<'_>,
    ) -> Result<ValidateReport, ToolsError> {
        let tool = self.tool_for_start(tool_id, values, Some(parent_job_id), external_dir)?;
        let parent = self.parent_job(Some(parent_job_id));
        self.validate_with(&tool, values, parent.as_ref(), resolve_registered_engine)
    }

    fn validate_with(
        &self,
        tool: &ResolvedTool,
        values: &Map<String, Value>,
        parent: Option<&(JobSnapshot, Request)>,
        resolve_registered_engine: EngineResolver<'_>,
    ) -> Result<ValidateReport, ToolsError> {
        let built = self.build(tool, values, resolve_registered_engine)?;
        let (validation, unlock) = self.validate_unlocking(tool, values, &built, parent)?;
        let plan = if validation.get("ok").and_then(Value::as_bool) == Some(true) {
            Self::checked_plan(&validation)?
        } else {
            Plan::parse(validation.get("plan").unwrap_or(&Value::Null)).unwrap_or_default()
        };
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
            argv: built.assemble(&Vec::from_iter(unlock)),
            conflicts: self.conflicts(&plan, &built.input_roots)?,
            free_space,
        })
    }

    /// 続きからの実行なら、元のジョブと同じ実行ファイルを使う (再開の条件に実行ファイルが含まれる
    /// ツールがある)。それ以外は今のツール。
    fn tool_for_start(
        &self,
        tool_id: &str,
        values: &Map<String, Value>,
        parent_job_id: Option<&str>,
        external_dir: Option<&Path>,
    ) -> Result<ResolvedTool, ToolsError> {
        let current = self.resolve(tool_id, external_dir, true);
        let parent: Option<Request> = parent_job_id
            .filter(|id| is_job_id(id))
            .and_then(|id| read_json(&self.jobs_dir().join(id).join(REQUEST_FILE)));
        let Some(parent) = parent.filter(|parent| parent.tool.id == tool_id) else {
            return current;
        };
        if current
            .as_ref()
            .is_ok_and(|tool| tool.sha256 == parent.tool.sha256)
        {
            return current;
        }
        let Some(original) = self.original_tool(&parent, true) else {
            // 元の実行ファイルが無いとき、続きからでない実行は今のツールで行う。
            return match current {
                Ok(tool) if !is_resume(&tool, values) => Ok(tool),
                Ok(_) => Err(ToolsError::new(
                    Code::ResumeUnavailable,
                    "The executable that started this job is gone",
                )),
                Err(error) => Err(error),
            };
        };
        if is_resume(&original, values) {
            Ok(original)
        } else {
            current
        }
    }

    fn original_tool(&self, parent: &Request, fresh: bool) -> Option<ResolvedTool> {
        let program = PathBuf::from(&parent.tool.program);
        if let Some(bundle_id) = &parent.tool.bundle_id {
            check_copied_dir(program.parent()?, bundle_id).ok()?;
        }
        let sha256 = self.describes.sha256(&program, fresh).ok()?;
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

    fn parent_job(&self, parent_job_id: Option<&str>) -> Option<(JobSnapshot, Request)> {
        let (_, job, request) = self.job_snapshot(parent_job_id?).ok()?;
        Some((job, request))
    }

    /// 元のジョブのツールが lock を残し得る終わり方をしていて、もう動いていないときの、lock を外す
    /// 引数。lock は書き手の PID しか持たないので、Desktop の外で同じ出力先に動いている同じツールは
    /// ここでは見えず、防げない。
    fn unlock_word(
        &self,
        tool: &ResolvedTool,
        job: &JobSnapshot,
        request: &Request,
    ) -> Option<String> {
        if request.tool.id != tool.id {
            return None;
        }
        let abrupt = match job.state {
            JobState::Finished => job
                .result
                .as_ref()
                .is_some_and(|result| matches!(result.outcome.as_str(), "killed" | "failed")),
            JobState::Interrupted => true,
            _ => false,
        };
        let (pid, start_id) = job
            .runner_state
            .as_ref()
            .and_then(|state| Some((state.tool_pid?, state.tool_start_id.clone()?)))?;
        if !abrupt || process::is_alive_with(pid, &start_id) {
            return None;
        }
        let long = tool.describe.parsed.unlock_flag()?;
        Some(format!("--{long}"))
    }

    /// 検証を走らせ、lock を外して続ける場合はその引数も返す。外すのは、元のジョブの続きからで、
    /// 書く先が元のジョブと全く同じときだけ。
    fn validate_unlocking(
        &self,
        tool: &ResolvedTool,
        values: &Map<String, Value>,
        built: &BuiltArgv,
        parent: Option<&(JobSnapshot, Request)>,
    ) -> Result<(Value, Option<String>), ToolsError> {
        let candidate = parent
            .filter(|_| is_resume(tool, values))
            .and_then(|(job, request)| Some((self.unlock_word(tool, job, request)?, request)));
        if let Some((word, parent)) = candidate {
            let validation = self.run_validation(tool, built, Some(&word))?;
            let same_writes = Plan::parse(validation.get("plan").unwrap_or(&Value::Null))
                .is_some_and(|plan| same_writes(&plan, &parent.resources.writes));
            if same_writes {
                return Ok((validation, Some(word)));
            }
        }
        Ok((self.run_validation(tool, built, None)?, None))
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
        let tool = self.tool_for_start(
            &args.tool_id,
            &args.values,
            args.parent_job_id.as_deref(),
            external_dir,
        )?;
        let built = self.build(&tool, &args.values, resolve_registered_engine)?;
        let parent = self.parent_job(args.parent_job_id.as_deref());
        let (validation, unlock) =
            self.validate_unlocking(&tool, &args.values, &built, parent.as_ref())?;
        if validation.get("ok").and_then(Value::as_bool) != Some(true) {
            return Err(ToolsError::new(
                Code::ValidationFailed,
                "Validation reported errors",
            ));
        }
        let plan_value = validation.get("plan").cloned().unwrap_or(Value::Null);
        let plan = Self::checked_plan(&validation)?;
        let unconfirmed = |output: &&PlanOutput| {
            output.on_existing == OnExisting::Overwrite
                && !args.confirmed_overwrites.contains(&output.path)
        };
        let not_confirmed = |output: &PlanOutput| {
            ToolsError::with_detail(
                Code::OverwriteNotConfirmed,
                "An existing output would be overwritten",
                output.path.clone(),
            )
        };
        if let Some(output) = plan
            .outputs
            .iter()
            .filter(unconfirmed)
            .find(|output| output.exists)
        {
            return Err(not_confirmed(output));
        }
        if let Some(path) = self.write_from_working_directory(&plan, &built.paths) {
            return Err(ToolsError::with_detail(
                Code::OutputNotSpecified,
                "An output location must be given explicitly",
                path,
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
        let mut extra = vec![status_arg, stop_arg];
        extra.extend(unlock.clone());
        let argv = built.assemble(&extra);

        let _exclusive = self.exclusive()?;
        let nnue_ids = self.nnue_ids_in_use(&args.nnue_ids, &built.paths, &job_dir)?;
        if let Some(conflict) = self
            .conflicts(&plan, &built.input_roots)?
            .into_iter()
            .next()
        {
            return Err(ToolsError::with_detail(
                Code::OutputConflict,
                "A running job uses the same files",
                conflict.path,
            ));
        }
        // 検証の後に元のジョブのツールが動き出していないかを、開始を止めた状態で見直す。
        if unlock.is_some() {
            let still = self
                .parent_job(args.parent_job_id.as_deref())
                .is_some_and(|(job, request)| self.unlock_word(&tool, &job, &request).is_some());
            if !still {
                return Err(ToolsError::new(
                    Code::JobActive,
                    "The previous run of this job may still be running",
                ));
            }
        }
        // 検証の後に別のジョブが同じ出力を作り終えていたら、確認なしの上書きになる。
        if let Some(output) = plan
            .outputs
            .iter()
            .filter(unconfirmed)
            .find(|output| output.exists_now())
        {
            return Err(not_confirmed(output));
        }
        let request = Request {
            schema: SCHEMA,
            job_id: args.job_id.clone(),
            created_at: now_rfc3339(),
            created_mono_ms: monotonic_ms(),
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
                read_roots: if plan.inputs_truncated {
                    built.input_roots.clone()
                } else {
                    Vec::new()
                },
                nnue_ids,
                engine_ids: built.engine_ids.clone(),
            },
            plan: plan_value,
            parent_job_id: args.parent_job_id,
            saved_engine_options: args.saved_engine_options,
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

    /// 画面が申告した評価関数に、引数の値が指す管理下の評価関数を足す。値は実体に解決してから比べるので、
    /// symlink や `..` を挟んだ別の書き方でも同じファイルと分かる。
    fn nnue_ids_in_use(
        &self,
        declared: &[String],
        paths: &[String],
        job_dir: &Path,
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
        let nnue_dir = normalize(&self.nnue_dir());
        for path in paths {
            // USI オプションの値は相対パスでもよく、エンジンはジョブのディレクトリから読む。
            let path = normalize(&job_dir.join(path));
            if is_within(&path, &nnue_dir)
                && let Some(id) = path.file_stem().and_then(|stem| stem.to_str())
                && is_uuid(id)
            {
                ids.insert(id.to_ascii_lowercase());
            }
        }
        Ok(ids.into_iter().collect())
    }

    /// 全部のジョブのディレクトリと、その今の様子。ディレクトリを読めなければ失敗を返す。
    fn scan(&self) -> Result<Vec<(String, JobSnapshot)>, ToolsError> {
        let jobs_dir = self.jobs_dir();
        let entries = match fs::read_dir(&jobs_dir) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(ToolsError::io("Failed to list the jobs", error)),
        };
        let now = SystemTime::now();
        let mut jobs = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|error| ToolsError::io("Failed to list the jobs", error))?;
            if let Some(name) = entry.file_name().to_str().filter(|name| is_job_id(name)) {
                jobs.push((name.to_owned(), snapshot(&entry.path(), now)));
            }
        }
        Ok(jobs)
    }

    fn snapshots(&self) -> Vec<JobSnapshot> {
        self.scan()
            .unwrap_or_default()
            .into_iter()
            .map(|(_, job)| job)
            .filter(|job| job.request.is_some())
            .collect()
    }

    /// 評価関数や出力先を使っているかもしれないジョブ。安全の判断に使うので、一覧を読めないときと、
    /// 記録を読めないジョブに動いている runner がいるとき (何を使っているか分からない) は失敗を返す。
    /// 記録を読めず、動いているものも無いと確かめられたジョブは、何も使っていないので数えない。
    pub fn active_jobs(&self) -> Result<Vec<(JobSnapshot, Request)>, ToolsError> {
        let mut active = Vec::new();
        for (name, mut job) in self.scan()? {
            match job.request.take() {
                Some(request) if job.state.is_active() => active.push((job, request)),
                Some(_) => {}
                // runner がいる・ツールだけ残っている・lock を確かめられない、のどれかなら、何を使って
                // いるか分からないジョブが動いているかもしれない。
                None if job.state.is_active() => {
                    return Err(ToolsError::with_detail(
                        Code::JobRecordUnreadable,
                        "A running job's record is unreadable",
                        name,
                    ));
                }
                None => {}
            }
        }
        Ok(active)
    }

    pub fn nnue_in_use(&self, nnue_id: &str) -> Result<bool, ToolsError> {
        Ok(self.active_jobs()?.iter().any(|(_, request)| {
            request
                .resources
                .nnue_ids
                .iter()
                .any(|id| id.eq_ignore_ascii_case(nnue_id))
        }))
    }

    /// 評価関数を消す・置き換える・係数を変える直前に呼び、返り値を変更が終わるまで持つ。持っている間は
    /// ジョブが始まらないので、確かめた後に始まったジョブが変更の途中のファイルを読むことが無い。
    pub fn reserve_nnue_change(&self, nnue_id: &str) -> Result<Option<Exclusive>, ToolsError> {
        let exclusive = self.exclusive()?;
        Ok((!self.nnue_in_use(nnue_id)?).then_some(exclusive))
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
        let jobs: Vec<(JobSnapshot, Request)> = self
            .snapshots()
            .into_iter()
            .filter_map(|mut job| job.request.take().map(|request| (job, request)))
            .collect();
        // 作成時刻は秒までなので、同じ秒のジョブは `request.json` を置いた時刻で並べる。
        let placed = |request: &Request| {
            fs::metadata(self.jobs_dir().join(&request.job_id).join(REQUEST_FILE))
                .and_then(|meta| meta.modified())
                .ok()
        };
        let mut jobs: Vec<_> = jobs
            .into_iter()
            .map(|(job, request)| (placed(&request), job, request))
            .collect();
        jobs.sort_by(|(placed_a, _, a), (placed_b, _, b)| {
            (&b.created_at, placed_b, &b.job_id).cmp(&(&a.created_at, placed_a, &a.job_id))
        });
        let jobs: Vec<(JobSnapshot, Request)> = jobs
            .into_iter()
            .map(|(_, job, request)| (job, request))
            .collect();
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
        self.stop_job_within(job_id, mode, CONTROL_LOCK_WAIT)
    }

    /// `lock_wait` は、ほかの窓が同じジョブの停止の指示を書いている間、順番を待つ上限。
    pub fn stop_job_within(
        &self,
        job_id: &str,
        mode: StopMode,
        lock_wait: Duration,
    ) -> Result<(), ToolsError> {
        let (dir, job, _) = self.job_snapshot(job_id)?;
        let failed =
            |reason: String| ToolsError::with_detail(Code::StopFailed, "Failed to stop", reason);
        match job.state {
            JobState::Finished | JobState::Interrupted => Ok(()),
            // runner がいないので、穏やかな停止の結果を記録する相手がいない。ツールを直接終わらせる。
            JobState::Orphaned => {
                if mode != StopMode::Force {
                    return Err(failed(
                        "the job has no runner; only a forced stop works".into(),
                    ));
                }
                let tool = job
                    .runner_state
                    .as_ref()
                    .and_then(|state| Some((state.tool_pid?, state.tool_start_id.as_deref()?)));
                match tool {
                    Some((pid, start_id)) => process::kill_verified(pid, start_id)
                        .map(|_| ())
                        .map_err(|error| failed(error.to_string())),
                    None => Ok(()),
                }
            }
            JobState::Launching | JobState::Running | JobState::Stopping | JobState::Unknown => {
                // 読んでから書くまでを 1 つずつにする。入れ違いに書くと、強制停止の後から届いた
                // 穏やかな停止が上書きして、強制停止が消える。
                let _lock = lock::acquire_within(&dir.join(CONTROL_LOCK_FILE), lock_wait)
                    .map_err(|error| failed(error.to_string()))?;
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
                    .map_err(|error| failed(error.to_string()))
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
            unlocks: false,
        };
        let offer = |values: Map<String, Value>| RestartOption {
            available: true,
            reason: None,
            values: Some(values),
            unlocks: false,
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
            .or_else(|| self.original_tool(&request, false));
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
                            let unlocks = self.unlock_word(tool, &job, &request).is_some()
                                && Plan::parse(&request.plan).is_some_and(|plan| {
                                    self.conflicts(&plan, &request.resources.read_roots)
                                        .is_ok_and(|conflicts| conflicts.is_empty())
                                });
                            RestartOption {
                                unlocks,
                                ..offer(values)
                            }
                        }
                        ResumeMode::Flag => refuse("tool_changed"),
                        ResumeMode::None | ResumeMode::Unknown => refuse("not_supported"),
                    }
                }
            }
        };
        let continuation_job_id = resume.values.as_ref().and_then(|values| {
            let tool = same_executable.as_ref().or(current.as_ref())?;
            self.snapshots()
                .into_iter()
                .filter(|child| {
                    child.state.is_active()
                        || child
                            .result
                            .as_ref()
                            .is_some_and(|result| result.outcome == "completed")
                })
                .filter_map(|child| child.request)
                .filter(|child| {
                    child.parent_job_id.as_deref() == Some(job_id)
                        && child.tool.id == request.tool.id
                        && match tool.describe.parsed.capabilities.resume.mode {
                            ResumeMode::Flag => is_resume(tool, &child.values),
                            ResumeMode::Rerun => &child.values == values,
                            _ => false,
                        }
                })
                .max_by_key(|child| child.created_at.clone())
                .map(|child| child.job_id)
        });
        let resume = if continuation_job_id.is_some() {
            refuse("continued")
        } else {
            resume
        };
        Ok(RestartPlan {
            resume,
            rerun,
            continuation_job_id,
        })
    }

    /// OS のファイル管理で開いてよいパスを返す。そのジョブの記録に現れるパスだけを通す。
    pub fn reveal_path(
        &self,
        job_id: &str,
        target: RevealTarget,
        path: Option<&str>,
    ) -> Result<PathBuf, ToolsError> {
        let refuse = || ToolsError::new(Code::PathNotInJob, "The path does not belong to the job");
        match target {
            RevealTarget::JobDir => {
                let dir = self.jobs_dir().join(job_id);
                if is_job_id(job_id) && dir.symlink_metadata().is_ok_and(|meta| meta.is_dir()) {
                    Ok(dir)
                } else {
                    Err(ToolsError::new(Code::JobNotFound, "No such job"))
                }
            }
            RevealTarget::Log => {
                let (dir, _, _) = self.job_snapshot(job_id)?;
                let logs = [LogStream::Stdout, LogStream::Stderr]
                    .map(|stream| dir.join(stream.file_name()));
                let wanted = path.map_or_else(|| logs[0].clone(), PathBuf::from);
                logs.iter()
                    .flat_map(|log| [log.clone(), rotated_path(log)])
                    .find(|log| *log == wanted || log.file_name() == Some(wanted.as_os_str()))
                    .ok_or_else(refuse)
            }
            RevealTarget::Artifact => {
                let (_, job, request) = self.job_snapshot(job_id)?;
                let wanted = path.ok_or_else(refuse)?;
                // 分割の接頭辞そのものはファイルにならない。
                if Plan::parse(&request.plan).is_some_and(|plan| {
                    plan.outputs
                        .iter()
                        .any(|output| output.kind == OutputKind::Prefix && output.path == wanted)
                }) {
                    return Path::new(wanted)
                        .parent()
                        .map(Path::to_owned)
                        .ok_or_else(refuse);
                }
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

    /// 対局評価のジョブの出力先を、集計のツールで読む。ジョブは作らず、記録も残さない。
    pub fn match_summary(
        &self,
        job_id: &str,
        external_dir: Option<&Path>,
    ) -> Result<MatchSummary, ToolsError> {
        let (_, _, request) = self.job_snapshot(job_id)?;
        let run_dir = Plan::parse(&request.plan).and_then(|plan| {
            plan.outputs
                .into_iter()
                .find(|output| output.kind == OutputKind::Dir)
        });
        let Some(run_dir) = run_dir.filter(|_| request.tool.name == MATCH_TOOL) else {
            return Err(ToolsError::new(
                Code::NotAMatchJob,
                "Only match jobs have a summary",
            ));
        };
        // ジョブを動かしたツールと同じ置き場の集計のツールを先に探す。
        let (own, other) = if request.tool.bundle_id.is_some() {
            ("bundled", "external")
        } else {
            ("external", "bundled")
        };
        let tool = self
            .resolve_tool(&format!("{own}:{SUMMARY_TOOL}"), external_dir)
            .or_else(|_| self.resolve_tool(&format!("{other}:{SUMMARY_TOOL}"), external_dir))?;
        let mut argv = vec!["--json".to_owned(), "--allow-partial".to_owned()];
        if request.values.get("sprt") == Some(&Value::Bool(true)) {
            argv.push("--sprt".to_owned());
        }
        let failed = |error: String| MatchSummary {
            analysis: Value::Null,
            partial: false,
            error: Some(error),
        };
        // 記録した出力先が、後から別の場所への symlink やファイルに置き換わっていたら、別の対局の
        // 結果をこのジョブのものとして読むことになる。
        let still_the_directory = Path::new(&run_dir.path)
            .symlink_metadata()
            .is_ok_and(|meta| meta.is_dir());
        if !still_the_directory {
            return Ok(failed(
                "the output directory is missing or was replaced".to_owned(),
            ));
        }
        argv.extend(["--".to_owned(), run_dir.path]);
        let captured = match run_captured(
            &tool.program,
            &argv,
            Some(&self.tools_dir()),
            SUMMARY_TIMEOUT,
            SUMMARY_MAX_BYTES,
        ) {
            Ok(captured) => captured,
            Err(error) => return Ok(failed(error.to_string())),
        };
        let reason = || {
            let line = captured.stderr_tail.lines().last().unwrap_or_default();
            if line.is_empty() {
                "the summary tool printed no result".to_owned()
            } else {
                line.to_owned()
            }
        };
        let analysis = match serde_json::from_slice::<Value>(&captured.stdout) {
            Ok(analysis) if captured.status.is_some() && !analysis.is_null() => analysis,
            _ => return Ok(failed(reason())),
        };
        let partial = analysis.pointer("/extra/invalid").and_then(Value::as_bool) == Some(true);
        Ok(MatchSummary {
            analysis,
            partial,
            error: (!captured.status.is_some_and(|status| status.success())).then(reason),
        })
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

fn same_writes(plan: &Plan, parent_writes: &[String]) -> bool {
    let mine: BTreeSet<PathBuf> = plan
        .writes()
        .iter()
        .map(|(path, _)| normalize(Path::new(path)))
        .collect();
    let theirs: BTreeSet<PathBuf> = parent_writes
        .iter()
        .map(|path| normalize(Path::new(path)))
        .collect();
    !mine.is_empty() && mine == theirs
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn real_plans_are_read_and_incomplete_ones_are_not() {
        for text in [
            include_str!("../tests/fixtures/rshogi/shuffle_psv.validate.ok.json"),
            include_str!("../tests/fixtures/rshogi/tournament.validate.ok.json"),
        ] {
            let report: Value = serde_json::from_str(text).unwrap();
            // 見本は Unix で採ったものなので、パスの形までは他の OS で確かめられない。
            if cfg!(unix) {
                let plan = Plan::parse(&report["plan"]).expect(text);
                assert!(!plan.outputs.is_empty());
            }
            let mut without_outputs = report["plan"].clone();
            without_outputs.as_object_mut().unwrap().remove("outputs");
            assert!(Plan::parse(&without_outputs).is_none());
            let mut future_kind = report["plan"].clone();
            future_kind["outputs"][0]["kind"] = json!("stream");
            assert!(Plan::parse(&future_kind).is_none());
            let mut relative = report["plan"].clone();
            relative["outputs"][0]["path"] = json!("out.psv");
            assert!(Plan::parse(&relative).is_none());
        }
        assert!(Plan::parse(&Value::Null).is_none());
    }

    #[test]
    fn every_real_plan_is_read() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/rshogi");
        let mut read = 0;
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if !path.to_string_lossy().contains(".validate.") {
                continue;
            }
            let report: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
            if report["plan"].is_null() || !cfg!(unix) {
                continue;
            }
            assert!(Plan::parse(&report["plan"]).is_some(), "{}", path.display());
            read += 1;
        }
        assert!(read > 0 || !cfg!(unix));
    }

    #[test]
    fn prefix_output_exists_when_any_file_starts_with_it() {
        let dir = std::env::temp_dir().join(format!("ramu-tools-host-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let output = |name: &str, kind| PlanOutput {
            path: dir.join(name).display().to_string(),
            kind,
            exists: false,
            on_existing: OnExisting::Overwrite,
        };
        assert!(!output("part_", OutputKind::Prefix).exists_now());
        assert!(!output("out.psv", OutputKind::File).exists_now());
        fs::write(dir.join("part_000.psv"), "").unwrap();
        assert!(output("part_", OutputKind::Prefix).exists_now());
        assert!(!output("other_", OutputKind::Prefix).exists_now());
        assert!(output("part_000.psv", OutputKind::File).exists_now());
        fs::remove_dir_all(dir).unwrap();
    }
}
