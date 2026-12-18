//! 同梱物の写しからジョブの開始・停止・記録の扱いまでを、試験用のツールと本物の runner で通す。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use ramu_tools_runner::capture::run_captured;
use ramu_tools_runner::catalog::{
    MANIFEST_FILE, Manifest, ManifestFile, check_copied_dir, executable_file_name, sha256_file,
};
use ramu_tools_runner::error::ToolsErrorCode as Code;
use ramu_tools_runner::files::{
    CONTROL_FILE, Control, Request, RunnerPhase, RunnerState, STATE_FILE, StopMode, read_json,
    write_json_replace,
};
use ramu_tools_runner::host::{RevealTarget, StartArgs, ToolSource, ToolsHost};
use ramu_tools_runner::joblog::LogStream;
use ramu_tools_runner::judge::JobState;
use ramu_tools_runner::lock;
use ramu_tools_runner::process;
use serde_json::{Map, Value, json};

const RUNNER: &str = env!("CARGO_BIN_EXE_ramu-tools-runner");
const FAKE_TOOL: &str = env!("CARGO_BIN_EXE_fake_tool");
const LIMIT: Duration = Duration::from_secs(60);
const TOOL: &str = "bundled:fake_tool";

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

fn no_registered_engine(id: &str) -> Result<String, String> {
    Err(format!("no engine {id}"))
}

fn values(value: Value) -> Map<String, Value> {
    value.as_object().unwrap().clone()
}

/// アプリのデータ置き場と、resources の中の同梱物の置き場を 1 組作る。
struct Sandbox {
    root: PathBuf,
    host: ToolsHost,
    next_job: u32,
}

impl Sandbox {
    fn new(name: &str) -> Self {
        let root = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("host-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("data").join("nnue")).unwrap();
        fs::create_dir_all(root.join("work")).unwrap();
        write_bundle(&root.join("resources"), "commit-a");
        let host = ToolsHost::new(root.join("data"), Some(root.join("resources")));
        Self {
            root,
            host,
            next_job: 0,
        }
    }

    fn work(&self, name: &str) -> String {
        self.root.join("work").join(name).display().to_string()
    }

    fn args(&mut self, tool_values: Value) -> StartArgs {
        self.next_job += 1;
        StartArgs {
            job_id: format!("00000000-0000-4000-8000-{:012}", self.next_job),
            tool_id: TOOL.to_owned(),
            values: values(tool_values),
            title: format!("job {}", self.next_job),
            confirmed_overwrites: Vec::new(),
            nnue_ids: Vec::new(),
            parent_job_id: None,
            saved_engine_options: None,
        }
    }

    fn start(&mut self, tool_values: Value) -> String {
        let args = self.args(tool_values);
        self.host
            .start_job(args, None, &no_registered_engine)
            .unwrap()
            .job_id
    }

    fn start_error(&mut self, tool_values: Value) -> Code {
        let args = self.args(tool_values);
        self.host
            .start_job(args, None, &no_registered_engine)
            .unwrap_err()
            .code
    }

    fn state(&self, job_id: &str) -> JobState {
        self.host.get_job(job_id).unwrap().summary.state
    }

    fn wait_state(&self, job_id: &str, wanted: JobState) {
        wait_for("the job state", || {
            (self.state(job_id) == wanted).then_some(())
        });
    }

    /// `hold_file` を渡して始めたジョブを終わらせる。
    fn hold(&self) -> String {
        self.work("hold")
    }

    fn release(&self) {
        fs::write(self.hold(), "").unwrap();
    }

    /// 同じデータ置き場を見る、もう 1 つのアプリ。
    fn second_app(&self) -> ToolsHost {
        ToolsHost::new(self.root.join("data"), Some(self.root.join("resources")))
    }

    fn wait_progress(&self, job_id: &str) {
        wait_for("progress", || {
            let job = self.host.get_job(job_id).unwrap();
            (job.summary.state == JobState::Running && job.status["state"] == "running")
                .then_some(())
        });
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        // ツールを終わらせれば runner は自分で終わる。PID は開始時刻も合うものだけを相手にする。
        let _ = fs::write(self.hold(), "");
        for (job, _) in self.host.active_jobs().unwrap_or_default() {
            if let Some(state) = job.runner_state
                && let (Some(pid), Some(start_id)) = (state.tool_pid, state.tool_start_id)
            {
                let _ = process::kill_verified(pid, &start_id);
            }
        }
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn write_bundle(dir: &Path, commit: &str) {
    fs::create_dir_all(dir).unwrap();
    let mut files = Vec::new();
    for (name, kind, source) in [
        ("fake_tool", "tool", FAKE_TOOL),
        ("rshogi-usi", "engine", FAKE_TOOL),
        ("ramu-tools-runner", "runner", RUNNER),
    ] {
        let path = dir.join(executable_file_name(name));
        fs::copy(source, &path).unwrap();
        files.push(ManifestFile {
            name: name.to_owned(),
            kind: kind.to_owned(),
            package: None,
            features: Vec::new(),
            sha256: sha256_file(&path).unwrap(),
            bytes: fs::metadata(&path).unwrap().len(),
        });
    }
    let manifest = Manifest {
        schema: 1,
        target: None,
        cpu: None,
        rshogi_commit: Some(commit.to_owned()),
        desktop_version: None,
        files,
    };
    fs::write(
        dir.join(MANIFEST_FILE),
        serde_json::to_vec(&manifest).unwrap(),
    )
    .unwrap();
}

#[test]
fn bundle_is_copied_once_and_checked_before_use() {
    let sandbox = Sandbox::new("bundle");
    let bundle = sandbox.host.bundle().unwrap().unwrap();
    let manifest_hash = sha256_file(&sandbox.root.join("resources").join(MANIFEST_FILE)).unwrap();
    assert_eq!(bundle.bundle_id, manifest_hash[..16]);
    assert_eq!(
        bundle.dir,
        sandbox
            .root
            .join("data")
            .join("tools")
            .join("dist")
            .join(&bundle.bundle_id)
    );
    let dist = bundle.dir.parent().unwrap();
    assert_eq!(
        fs::read_dir(dist).unwrap().count(),
        1,
        "no staging directory is left"
    );

    let tools = sandbox.host.list_tools(None);
    assert_eq!(tools.len(), 1);
    assert_eq!(
        (tools[0].id.as_str(), tools[0].source, tools[0].available),
        (TOOL, ToolSource::Bundled, true)
    );
    assert_eq!(tools[0].rshogi_commit.as_deref(), Some("commit-a"));
    assert_eq!(tools[0].capabilities["validate_only"], true);

    let tool_path = bundle.dir.join(executable_file_name("fake_tool"));
    let installed_at = fs::metadata(&tool_path).unwrap().modified().unwrap();
    let again = ToolsHost::new(
        sandbox.root.join("data"),
        Some(sandbox.root.join("resources")),
    );
    assert_eq!(again.bundle().unwrap().unwrap().bundle_id, bundle.bundle_id);
    assert_eq!(
        fs::metadata(&tool_path).unwrap().modified().unwrap(),
        installed_at
    );

    fs::write(&tool_path, "tampered").unwrap();
    let error = again.resolve_tool(TOOL, None).unwrap_err();
    assert_eq!(error.code, Code::ToolUnavailable);

    let empty = ToolsHost::new(
        sandbox.root.join("data"),
        Some(sandbox.root.join("nothing")),
    );
    assert!(empty.bundle().unwrap().is_none());
    assert!(empty.list_tools(None).is_empty());
    assert_eq!(
        empty.resolve_tool(TOOL, None).unwrap_err().code,
        Code::ToolNotFound
    );
}

#[test]
fn bundle_with_a_wrong_hash_or_a_reserved_name_is_refused() {
    let sandbox = Sandbox::new("bad-bundle");
    let resources = sandbox.root.join("bad");
    write_bundle(&resources, "commit-b");
    let manifest_path = resources.join(MANIFEST_FILE);
    let mut manifest: Manifest =
        serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();

    manifest.files[0].sha256 = "0".repeat(64);
    fs::write(&manifest_path, serde_json::to_vec(&manifest).unwrap()).unwrap();
    let host = ToolsHost::new(sandbox.root.join("data2"), Some(resources.clone()));
    assert!(host.bundle().unwrap_err().contains("does not match"));
    let dist = sandbox.root.join("data2").join("tools").join("dist");
    assert_eq!(fs::read_dir(dist).unwrap().count(), 0);

    manifest.files[0].name = "engine_options.txt".to_owned();
    fs::write(&manifest_path, serde_json::to_vec(&manifest).unwrap()).unwrap();
    let host = ToolsHost::new(sandbox.root.join("data3"), Some(resources));
    assert!(host.bundle().unwrap_err().contains("unusable file name"));
}

fn dist_entries(dist: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dist)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn bundle_directory_with_a_file_not_in_the_manifest_is_copied_again() {
    let sandbox = Sandbox::new("stray");
    let resources = sandbox.root.join("resources");
    fs::write(resources.join("SOURCE.txt"), "source").unwrap();
    fs::write(resources.join("LICENSE.txt"), "license").unwrap();
    let host = sandbox.second_app();
    let bundle = host.bundle().unwrap().unwrap();
    assert!(bundle.dir.join("SOURCE.txt").is_file());
    assert!(bundle.stray_files().unwrap().is_empty());
    host.resolve_tool(TOOL, None).unwrap();

    let stray = bundle.dir.join("libc.so.6");
    fs::write(&stray, "not the system library").unwrap();
    assert!(bundle.verified_path(&bundle.manifest.files[0]).is_err());
    let tool = host.resolve_tool(TOOL, None).unwrap();
    assert!(!stray.exists());
    assert_eq!(
        tool.program,
        bundle.dir.join(executable_file_name("fake_tool"))
    );
    let dist = bundle.dir.parent().unwrap();
    assert!(
        !dist_entries(dist)
            .iter()
            .any(|name| name.starts_with(".broken-")),
        "with no job running, the old directory is removed: {:?}",
        dist_entries(dist)
    );

    fs::create_dir(bundle.dir.join("sub")).unwrap();
    assert_eq!(bundle.stray_files().unwrap(), ["sub"]);
    host.resolve_tool(TOOL, None).unwrap();
    assert!(bundle.stray_files().unwrap().is_empty());

    let engine = executable_file_name("rshogi-usi");
    fs::remove_file(bundle.dir.join(&engine)).unwrap();
    assert_eq!(bundle.stray_files().unwrap(), [engine.as_str()]);
    host.resolve_tool(TOOL, None).unwrap();
    assert!(bundle.dir.join(&engine).is_file());

    check_copied_dir(&bundle.dir, &bundle.bundle_id).unwrap();
    assert!(check_copied_dir(&bundle.dir, "0000000000000000").is_err());
    fs::write(bundle.dir.join("libc.so.6"), "x").unwrap();
    assert!(check_copied_dir(&bundle.dir, &bundle.bundle_id).is_err());
}

#[test]
fn bundle_directory_in_use_is_set_aside_instead_of_removed() {
    let mut sandbox = Sandbox::new("stray-busy");
    let job_id = sandbox.start(json!({ "seconds": "0.1", "hold_file": sandbox.hold() }));
    sandbox.wait_progress(&job_id);
    let bundle = sandbox.host.bundle().unwrap().unwrap();
    let dist = bundle.dir.parent().unwrap().to_path_buf();
    fs::write(bundle.dir.join("libc.so.6"), "x").unwrap();
    sandbox.host.resolve_tool(TOOL, None).unwrap();
    assert!(bundle.stray_files().unwrap().is_empty());
    let aside: Vec<String> = dist_entries(&dist)
        .into_iter()
        .filter(|name| name.starts_with(".broken-"))
        .collect();
    assert_eq!(aside.len(), 1, "{:?}", dist_entries(&dist));
    assert!(dist.join(&aside[0]).join("libc.so.6").is_file());
    sandbox.release();
    sandbox.wait_state(&job_id, JobState::Finished);
}

#[test]
fn external_directory_offers_only_known_names_that_describe_themselves() {
    let sandbox = Sandbox::new("external");
    let external = sandbox.root.join("external");
    fs::create_dir_all(&external).unwrap();
    fs::copy(
        FAKE_TOOL,
        external.join(executable_file_name("shuffle_psv")),
    )
    .unwrap();
    fs::copy(FAKE_TOOL, external.join(executable_file_name("unrelated"))).unwrap();
    fs::write(
        external.join(executable_file_name("gensfen")),
        "not a program",
    )
    .unwrap();

    let tools = sandbox.host.list_tools(Some(&external));
    let found: Vec<(&str, bool)> = tools
        .iter()
        .map(|tool| (tool.id.as_str(), tool.available))
        .collect();
    assert_eq!(
        found,
        [
            (TOOL, true),
            ("external:gensfen", false),
            ("external:shuffle_psv", true)
        ]
    );
    assert!(tools[1].unavailable_reason.is_some());
    assert_eq!(tools[2].source, ToolSource::External);
    assert_eq!(
        tools[2].about, tools[0].about,
        "the same bytes under another name"
    );

    let tool = sandbox
        .host
        .resolve_tool("external:shuffle_psv", Some(&external))
        .unwrap();
    assert_eq!(
        tool.program,
        external.join(executable_file_name("shuffle_psv"))
    );
    assert_eq!(tool.bundle_id, None);
    assert_eq!(
        tool.describe.parsed.tool, "shuffle_psv",
        "the definition remembered for the bundled copy of the same bytes is not reused"
    );
    assert_eq!(
        sandbox
            .host
            .resolve_tool("external:unrelated", Some(&external))
            .unwrap_err()
            .code,
        Code::ToolNotFound
    );
    assert_eq!(
        sandbox
            .host
            .resolve_tool("external:shuffle_psv", None)
            .unwrap_err()
            .code,
        Code::ToolNotFound
    );
}

#[test]
fn validate_reports_tool_errors_arguments_and_free_space() {
    let sandbox = Sandbox::new("validate");
    let tool = sandbox.host.resolve_tool(TOOL, None).unwrap();
    let out = sandbox.work("out.psv");

    let missing = sandbox
        .host
        .validate(
            &tool,
            &values(json!({ "input": sandbox.work("none.psv") })),
            &no_registered_engine,
        )
        .unwrap();
    assert_eq!(missing.validation["ok"], false);
    assert_eq!(missing.validation["errors"][0]["code"], "input_not_found");

    let report = sandbox
        .host
        .validate(
            &tool,
            &values(json!({ "out": out, "seconds": "-1", "engine": ["engine:bundled"] })),
            &no_registered_engine,
        )
        .unwrap();
    assert_eq!(report.validation["ok"], true);
    let engine = sandbox.host.bundled_engine().unwrap();
    assert_eq!(
        report.argv,
        [
            "--seconds=-1".to_owned(),
            format!("--out={out}"),
            format!("--engine={}", engine.display())
        ]
    );
    assert_eq!(report.free_space.len(), 1);
    assert!(report.free_space[0].available_bytes.is_some());
    assert!(report.conflicts.is_empty());

    let error = |tool_values: Value| {
        sandbox
            .host
            .validate(&tool, &values(tool_values), &no_registered_engine)
            .unwrap_err()
            .code
    };
    assert_eq!(
        error(json!({ "validate_crash": true })),
        Code::ValidationUnavailable
    );
    assert_eq!(
        error(json!({ "job_status_file": "/x" })),
        Code::InvalidValues
    );
    assert_eq!(error(json!({ "engine": ["/bin/sh"] })), Code::InvalidValues);
    assert_eq!(
        error(json!({ "engine": ["engine:registered"] })),
        Code::InvalidValues
    );
}

#[test]
fn job_runs_to_completion_and_its_record_can_be_read_and_removed() {
    let mut sandbox = Sandbox::new("complete");
    let out = sandbox.work("out.psv");
    let nnue_id = "11111111-2222-4333-8444-555555555555";
    let nnue = sandbox.host.nnue_dir().join(format!("{nnue_id}.nnue"));
    fs::write(&nnue, "weights").unwrap();
    assert_eq!(
        sandbox.host.nnue_paths(nnue_id).unwrap(),
        (nnue.clone(), None)
    );

    // 管理下の評価関数は、別の書き方のパスで渡されても見つける。
    let roundabout = sandbox
        .host
        .nnue_dir()
        .join("..")
        .join("nnue")
        .join(format!("{nnue_id}.nnue"));
    let job_id = sandbox.start(json!({
        "out": out, "seconds": "0.1", "engine": ["engine:bundled"],
        "input": roundabout.display().to_string(), "hold_file": sandbox.hold(),
    }));
    assert!(sandbox.state(&job_id).is_active());
    sandbox.wait_progress(&job_id);
    sandbox.release();
    sandbox.wait_state(&job_id, JobState::Finished);

    let request: Request =
        read_json(&sandbox.host.job_dir(&job_id).unwrap().join("request.json")).unwrap();
    let job_dir = sandbox.host.job_dir(&job_id).unwrap();
    assert_eq!(
        request.argv[request.argv.len() - 2..],
        [
            format!(
                "--job-status-file={}",
                job_dir.join("status.json").display()
            ),
            format!("--job-stop-file={}", job_dir.join("stop").display()),
        ]
    );
    assert_eq!(request.cwd, job_dir.display().to_string());
    assert_eq!(request.resources.writes, std::slice::from_ref(&out));
    assert_eq!(request.resources.engine_ids, ["bundled"]);
    assert_eq!(
        request.resources.nnue_ids,
        [nnue_id],
        "found from a path in the arguments that is spelled another way"
    );
    assert_eq!(
        request.tool.bundle_id,
        Some(sandbox.host.bundle().unwrap().unwrap().bundle_id.clone())
    );

    let job = sandbox.host.get_job(&job_id).unwrap();
    assert_eq!(job.summary.outcome.as_deref(), Some("completed"));
    assert_eq!(job.summary.error, None);
    assert_eq!(job.summary.progress["unit"], "records");
    assert!(job.summary.started_at.is_some() && job.summary.finished_at.is_some());
    assert_eq!(job.artifacts[0]["path"], out);
    assert!(job.log_sizes.stdout > 0);
    assert_eq!(job.result["outcome"], "completed");
    assert_eq!(fs::read_to_string(&out).unwrap(), "done\n");

    let log = sandbox
        .host
        .read_job_log(&job_id, LogStream::Stdout, None, 4096)
        .unwrap();
    assert!(log.text.contains("fake tool finished"));

    assert!(!job.summary.seen);
    sandbox
        .host
        .mark_seen(&[job_id.clone(), "not-a-job".to_owned()]);
    assert!(sandbox.host.get_job(&job_id).unwrap().summary.seen);

    let reveal = |target, path: Option<&str>| sandbox.host.reveal_path(&job_id, target, path);
    assert_eq!(reveal(RevealTarget::JobDir, None).unwrap(), job_dir);
    assert_eq!(
        reveal(RevealTarget::Log, Some("stderr.log")).unwrap(),
        job_dir.join("stderr.log")
    );
    assert_eq!(
        reveal(RevealTarget::Artifact, Some(&out)).unwrap(),
        PathBuf::from(&out)
    );
    assert_eq!(
        reveal(RevealTarget::Artifact, Some("/etc"))
            .unwrap_err()
            .code,
        Code::PathNotInJob
    );
    assert_eq!(
        reveal(RevealTarget::Log, Some("request.json"))
            .unwrap_err()
            .code,
        Code::PathNotInJob
    );

    let plan = sandbox.host.restart_plan(&job_id, None).unwrap();
    assert!(plan.rerun.available);
    assert_eq!(plan.rerun.values.unwrap()["seconds"], "0.1");
    assert_eq!(
        (plan.resume.available, plan.resume.reason.as_deref()),
        (false, Some("not_resumable"))
    );

    sandbox.host.remove_job(&job_id).unwrap();
    assert_eq!(
        sandbox.host.get_job(&job_id).unwrap_err().code,
        Code::JobNotFound
    );
    assert!(Path::new(&out).exists(), "outputs are kept");
}

#[test]
fn start_is_refused_until_every_check_passes() {
    let mut sandbox = Sandbox::new("refusals");
    let out = sandbox.work("existing.psv");
    fs::write(&out, "old").unwrap();

    assert_eq!(
        sandbox.start_error(json!({ "input": sandbox.work("none") })),
        Code::ValidationFailed
    );
    assert_eq!(
        sandbox.start_error(json!({ "nope": "1" })),
        Code::InvalidValues
    );
    assert_eq!(
        sandbox.start_error(json!({ "out": out })),
        Code::OverwriteNotConfirmed
    );
    let inside = sandbox.host.nnue_dir().join("x.nnue").display().to_string();
    assert_eq!(
        sandbox.start_error(json!({ "out": inside })),
        Code::OutputInAppData
    );
    for inside in [
        sandbox.host.jobs_dir().join("x"),
        sandbox.root.join("data").join("store.json"),
        sandbox
            .root
            .join("work")
            .join("..")
            .join("data")
            .join("new"),
    ] {
        assert_eq!(
            sandbox.start_error(json!({ "out": inside.display().to_string() })),
            Code::OutputInAppData,
            "{}",
            inside.display()
        );
    }
    for relative in ["../../../store.json", "out.psv"] {
        assert_eq!(
            sandbox.start_error(json!({ "out": relative })),
            Code::InvalidValues,
            "{relative}"
        );
    }
    assert_eq!(
        sandbox.start_error(json!({ "default_out": true })),
        Code::OutputNotSpecified,
        "an output the tool derived from the working directory"
    );
    for shape in ["null", "broken"] {
        assert_eq!(
            sandbox.start_error(json!({ "out": sandbox.work("new.psv"), "validate_plan": shape })),
            Code::ValidationUnavailable,
            "a success without a usable plan: {shape}"
        );
    }
    assert_eq!(
        sandbox.start_error(json!({ "out": out, "validate_plan": "claims_new" })),
        Code::OverwriteNotConfirmed,
        "the output is looked at again when the job starts"
    );

    let mut args = sandbox.args(json!({ "seconds": "0.1" }));
    args.nnue_ids = vec!["99999999-2222-4333-8444-555555555555".to_owned()];
    let error = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap_err();
    assert_eq!(error.code, Code::NnueNotFound);
    assert!(
        sandbox.host.list_jobs(10, None).jobs.is_empty(),
        "refused starts leave no record"
    );

    let mut args = sandbox.args(json!({ "out": out, "seconds": "120" }));
    args.confirmed_overwrites = vec![out.clone()];
    let running = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap()
        .job_id;
    sandbox.wait_progress(&running);

    let mut args = sandbox.args(json!({ "out": out, "seconds": "0.1" }));
    args.confirmed_overwrites = vec![out.clone()];
    let error = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap_err();
    assert_eq!(
        (error.code, error.detail.as_deref()),
        (Code::OutputConflict, Some(out.as_str()))
    );
    assert_eq!(
        sandbox.start_error(json!({ "input": out, "seconds": "0.1" })),
        Code::OutputConflict
    );
    let tool = sandbox.host.resolve_tool(TOOL, None).unwrap();
    let report = sandbox
        .host
        .validate(
            &tool,
            &values(json!({ "input": out })),
            &no_registered_engine,
        )
        .unwrap();
    assert_eq!(
        (
            report.conflicts[0].job_id.as_str(),
            report.conflicts[0].path.as_str()
        ),
        (running.as_str(), out.as_str())
    );

    assert_eq!(
        sandbox.host.remove_job(&running).unwrap_err().code,
        Code::JobActive
    );
    sandbox.host.stop_job(&running, StopMode::Force).unwrap();
    sandbox.wait_state(&running, JobState::Finished);
    assert_eq!(
        sandbox
            .host
            .get_job(&running)
            .unwrap()
            .summary
            .outcome
            .as_deref(),
        Some("killed")
    );
}

#[test]
fn stopped_job_can_be_resumed_and_evaluation_files_stay_reserved_while_it_runs() {
    let mut sandbox = Sandbox::new("resume");
    let nnue_id = "aaaaaaaa-2222-4333-8444-555555555555";
    fs::write(
        sandbox.host.nnue_dir().join(format!("{nnue_id}.nnue")),
        "weights",
    )
    .unwrap();
    fs::write(
        sandbox.host.nnue_dir().join(format!("{nnue_id}.progress")),
        "coefficients",
    )
    .unwrap();
    assert!(sandbox.host.nnue_paths(nnue_id).unwrap().1.is_some());

    let mut args = sandbox.args(json!({ "seconds": "120" }));
    args.nnue_ids = vec![nnue_id.to_owned()];
    let job_id = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap()
        .job_id;
    assert!(
        sandbox.host.nnue_in_use(nnue_id).unwrap(),
        "reserved from the moment the job is created"
    );
    assert!(
        !sandbox
            .host
            .nnue_in_use("bbbbbbbb-2222-4333-8444-555555555555")
            .unwrap()
    );
    sandbox.wait_progress(&job_id);
    assert_eq!(
        sandbox
            .host
            .restart_plan(&job_id, None)
            .unwrap()
            .resume
            .reason
            .as_deref(),
        Some("job_active")
    );

    assert!(sandbox.host.reserve_nnue_change(nnue_id).unwrap().is_none());
    sandbox.host.stop_job(&job_id, StopMode::Force).unwrap();
    sandbox.host.stop_job(&job_id, StopMode::Graceful).unwrap();
    sandbox.wait_state(&job_id, JobState::Finished);
    assert!(!sandbox.host.nnue_in_use(nnue_id).unwrap());

    // 評価関数を変えている間は、ジョブの開始が待たされる。
    let reserved = sandbox.host.reserve_nnue_change(nnue_id).unwrap().unwrap();
    let other = sandbox.second_app();
    let mut waiting = sandbox.args(json!({ "seconds": "0.1" }));
    waiting.nnue_ids = vec![nnue_id.to_owned()];
    let waiting_id = waiting.job_id.clone();
    std::thread::scope(|scope| {
        let start = scope.spawn(|| other.start_job(waiting, None, &no_registered_engine));
        std::thread::sleep(Duration::from_millis(300));
        assert!(!start.is_finished());
        assert!(sandbox.host.get_job(&waiting_id).is_err());
        drop(reserved);
        start.join().unwrap().unwrap();
    });
    sandbox.wait_state(&waiting_id, JobState::Finished);

    let mut args = sandbox.args(json!({ "seconds": "120" }));
    let second = {
        args.title = "second".to_owned();
        sandbox
            .host
            .start_job(args, None, &no_registered_engine)
            .unwrap()
            .job_id
    };
    sandbox.wait_progress(&second);
    sandbox.host.stop_job(&second, StopMode::Graceful).unwrap();
    sandbox.wait_state(&second, JobState::Finished);
    let stopped = sandbox.host.get_job(&second).unwrap();
    assert_eq!(stopped.summary.outcome.as_deref(), Some("stopped"));
    assert!(stopped.summary.resumable);

    let plan = sandbox.host.restart_plan(&second, None).unwrap();
    assert!(plan.resume.available);
    let resume_values = plan.resume.values.unwrap();
    assert_eq!(resume_values["resume"], true);

    let mut args = sandbox.args(json!({}));
    args.values = resume_values;
    args.values.insert("seconds".to_owned(), json!("0.1"));
    args.parent_job_id = Some(second.clone());
    let third = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap()
        .job_id;
    let continued = sandbox.host.restart_plan(&second, None).unwrap();
    assert_eq!(continued.continuation_job_id.as_ref(), Some(&third));
    assert!(!continued.resume.available);
    sandbox.wait_state(&third, JobState::Finished);
    let continued = sandbox.host.restart_plan(&second, None).unwrap();
    assert_eq!(continued.continuation_job_id.as_ref(), Some(&third));
    assert!(continued.rerun.available);
    assert!(!continued.resume.available);
    let detail = sandbox.host.get_job(&third).unwrap();
    assert_eq!(detail.request["parent_job_id"], second);
    assert!(
        detail.request["argv"]
            .as_array()
            .unwrap()
            .contains(&json!("--resume"))
    );

    let page = sandbox.host.list_jobs(2, None);
    assert_eq!(page.jobs.len(), 2);
    assert!(page.has_more);
    assert_eq!(page.jobs[0].job_id, third);
    let rest = sandbox.host.list_jobs(2, Some(&page.jobs[1].job_id));
    assert_eq!((rest.jobs.len(), rest.has_more), (2, false));
    assert_eq!(rest.jobs[1].job_id, job_id);
}

#[test]
fn jobs_created_in_the_same_second_are_listed_newest_first_whatever_their_ids() {
    let mut sandbox = Sandbox::new("order");
    let ids = [
        "cccccccc-0000-4000-8000-000000000000",
        "aaaaaaaa-0000-4000-8000-000000000000",
        "bbbbbbbb-0000-4000-8000-000000000000",
    ];
    for id in ids {
        let mut args = sandbox.args(json!({ "seconds": "0.1" }));
        args.job_id = id.to_owned();
        sandbox
            .host
            .start_job(args, None, &no_registered_engine)
            .unwrap();
    }
    let listed: Vec<String> = sandbox
        .host
        .list_jobs(10, None)
        .jobs
        .into_iter()
        .map(|job| job.job_id)
        .collect();
    assert_eq!(listed, [ids[2], ids[1], ids[0]]);
    for id in ids {
        sandbox.wait_state(id, JobState::Finished);
    }
}

#[test]
fn two_apps_cannot_start_jobs_on_the_same_output_at_once() {
    let mut sandbox = Sandbox::new("two-apps");
    let other = sandbox.second_app();
    let out = sandbox.work("shared.psv");
    let tool_values = json!({ "out": out, "seconds": "0.1", "hold_file": sandbox.hold() });
    let (first, second) = (sandbox.args(tool_values.clone()), sandbox.args(tool_values));
    let gate = std::sync::Barrier::new(2);
    let (a, b) = std::thread::scope(|scope| {
        let a = scope.spawn(|| {
            gate.wait();
            sandbox.host.start_job(first, None, &no_registered_engine)
        });
        let b = scope.spawn(|| {
            gate.wait();
            other.start_job(second, None, &no_registered_engine)
        });
        (a.join().unwrap(), b.join().unwrap())
    });
    let (started, refused): (Vec<_>, Vec<_>) = [a, b].into_iter().partition(Result::is_ok);
    assert_eq!((started.len(), refused.len()), (1, 1));
    assert_eq!(refused[0].as_ref().unwrap_err().code, Code::OutputConflict);
    let job_id = started[0].as_ref().unwrap().job_id.clone();
    sandbox.release();
    sandbox.wait_state(&job_id, JobState::Finished);
}

#[test]
fn truncated_input_list_is_compared_by_where_the_inputs_live() {
    let mut sandbox = Sandbox::new("truncated");
    let inputs = sandbox.root.join("work").join("inputs");
    fs::create_dir_all(&inputs).unwrap();
    let inside = inputs.join("late.psv").display().to_string();
    let inputs = inputs.display().to_string();

    let writer = sandbox.start(json!({
        "out": inside, "seconds": "0.1", "hold_file": sandbox.hold(),
    }));
    assert_eq!(
        sandbox.start_error(json!({ "input": inputs, "validate_plan": "truncated" })),
        Code::OutputConflict,
        "an input past the listed ones may be the file the other job writes"
    );
    sandbox.release();
    sandbox.wait_state(&writer, JobState::Finished);

    fs::remove_file(sandbox.hold()).unwrap();
    let reader = sandbox.start(json!({
        "input": inputs, "validate_plan": "truncated", "seconds": "0.1",
        "hold_file": sandbox.hold(),
    }));
    let mut args = sandbox.args(json!({ "out": inside, "seconds": "0.1" }));
    args.confirmed_overwrites = vec![inside.clone()];
    assert_eq!(
        sandbox
            .host
            .start_job(args, None, &no_registered_engine)
            .unwrap_err()
            .code,
        Code::OutputConflict
    );
    sandbox.release();
    sandbox.wait_state(&reader, JobState::Finished);
}

#[test]
fn unreadable_record_blocks_starts_only_while_its_runner_is_alive() {
    let mut sandbox = Sandbox::new("unreadable");
    let nnue_id = "cccccccc-2222-4333-8444-555555555555";
    let broken = sandbox
        .host
        .jobs_dir()
        .join("dddddddd-0000-4000-8000-000000000000");
    fs::create_dir_all(&broken).unwrap();
    fs::write(broken.join("request.json"), "{ not json").unwrap();

    let runner = lock::acquire(&broken).unwrap().unwrap();
    assert_eq!(
        sandbox.start_error(json!({ "seconds": "0.1" })),
        Code::JobRecordUnreadable
    );
    assert_eq!(
        sandbox.host.nnue_in_use(nnue_id).unwrap_err().code,
        Code::JobRecordUnreadable
    );
    // 閉じるだけだと、他の試験が同じ時に起動した子プロセスが写しを持つ間は放されない。
    runner.unlock().unwrap();

    assert!(!sandbox.host.nnue_in_use(nnue_id).unwrap());
    let job_id = sandbox.start(json!({ "seconds": "0.1" }));
    sandbox.wait_state(&job_id, JobState::Finished);
}

#[test]
fn concurrent_stop_requests_never_replace_force_with_graceful() {
    let mut sandbox = Sandbox::new("stop-race");
    // runner の代わりに何もしないプログラムを起動させ、ジョブを起動中のままにする。
    sandbox.host = ToolsHost::new(
        sandbox.root.join("data"),
        Some(sandbox.root.join("resources")),
    )
    .with_runner_override(Some(PathBuf::from(FAKE_TOOL)));
    let other = sandbox.second_app();
    let job_id = sandbox.start(json!({ "seconds": "0.1" }));
    assert_eq!(sandbox.state(&job_id), JobState::Launching);

    let gate = std::sync::Barrier::new(8);
    std::thread::scope(|scope| {
        for worker in 0..8 {
            let (gate, job_id) = (&gate, job_id.as_str());
            let host = if worker % 2 == 0 {
                &sandbox.host
            } else {
                &other
            };
            scope.spawn(move || {
                gate.wait();
                for round in 0..20 {
                    let mode = if (worker + round) % 4 == 0 {
                        StopMode::Force
                    } else {
                        StopMode::Graceful
                    };
                    host.stop_job(job_id, mode).unwrap();
                }
            });
        }
    });
    let job_dir = sandbox.host.job_dir(&job_id).unwrap();
    let control: Control = read_json(&job_dir.join(CONTROL_FILE)).unwrap();
    assert_eq!(control.stop, StopMode::Force);
    let stray: Vec<_> = fs::read_dir(&job_dir)
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.contains(".tmp."))
        .collect();
    assert!(stray.is_empty(), "{stray:?}");
}

#[test]
fn match_summary_reads_a_match_jobs_output_with_the_summary_tool() {
    let mut sandbox = Sandbox::new("summary");
    let external = sandbox.root.join("external");
    fs::create_dir_all(&external).unwrap();
    for name in ["tournament", "analyze_selfplay"] {
        fs::copy(FAKE_TOOL, external.join(executable_file_name(name))).unwrap();
    }
    let run_dir = sandbox.root.join("work").join("match");
    let start = |sandbox: &mut Sandbox, tool_id: &str, tool_values: Value| {
        let mut args = sandbox.args(tool_values);
        args.tool_id = tool_id.to_owned();
        let job_id = sandbox
            .host
            .start_job(args, Some(&external), &no_registered_engine)
            .unwrap()
            .job_id;
        sandbox.wait_state(&job_id, JobState::Finished);
        job_id
    };
    let out_dir = run_dir.display().to_string();
    let job_id = start(
        &mut sandbox,
        "external:tournament",
        json!({ "out_dir": out_dir, "sprt": true, "seconds": "0.1" }),
    );
    fs::create_dir_all(&run_dir).unwrap();

    let summary = |job_id: &str| sandbox.host.match_summary(job_id, Some(&external));
    let complete = summary(&job_id).unwrap();
    assert_eq!(
        complete.analysis["args"],
        json!(["--json", "--allow-partial", "--sprt", "--", out_dir])
    );
    assert_eq!((complete.partial, complete.error), (false, None));

    fs::write(run_dir.join("partial"), "").unwrap();
    assert!(summary(&job_id).unwrap().partial);

    fs::write(run_dir.join("unreadable"), "").unwrap();
    let failed = summary(&job_id).unwrap();
    assert_eq!(failed.analysis, Value::Null);
    assert_eq!(failed.error.as_deref(), Some("no games to summarize"));

    assert_eq!(sandbox.host.list_jobs(10, None).jobs.len(), 1);
    fs::remove_dir_all(&run_dir).unwrap();
    fs::write(&run_dir, "not a directory").unwrap();
    let replaced = summary(&job_id).unwrap();
    assert_eq!(replaced.analysis, Value::Null);
    assert!(replaced.error.unwrap().contains("was replaced"));
    #[cfg(unix)]
    {
        fs::remove_file(&run_dir).unwrap();
        let elsewhere = sandbox.root.join("work").join("another-match");
        fs::create_dir_all(&elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, &run_dir).unwrap();
        assert!(summary(&job_id).unwrap().error.is_some());
    }
    let other = start(&mut sandbox, TOOL, json!({ "seconds": "0.1" }));
    assert_eq!(
        sandbox
            .host
            .match_summary(&other, Some(&external))
            .unwrap_err()
            .code,
        Code::NotAMatchJob
    );
}

#[test]
fn job_left_without_a_runner_takes_only_a_forced_stop_of_the_same_process() {
    let mut sandbox = Sandbox::new("orphan");
    sandbox.host = ToolsHost::new(
        sandbox.root.join("data"),
        Some(sandbox.root.join("resources")),
    )
    .with_runner_override(Some(PathBuf::from(FAKE_TOOL)));
    let job_id = sandbox.start(json!({ "seconds": "0.1" }));
    let mut tool = std::process::Command::new(FAKE_TOOL)
        .arg("--child-sleep=600")
        .spawn()
        .unwrap();
    let start_id = wait_for("the start time", || process::start_id(tool.id()));
    let now = ramu_tools_runner::time::now_rfc3339();
    let state = RunnerState {
        schema: 1,
        phase: RunnerPhase::Running,
        runner_pid: 1,
        tool_pid: Some(tool.id()),
        tool_started_at: Some(now.clone()),
        tool_start_id: Some(start_id.clone()),
        started_at: now.clone(),
        updated_at: now,
        stop: None,
        log_generations: Default::default(),
    };
    let state_file = sandbox.host.job_dir(&job_id).unwrap().join(STATE_FILE);
    write_json_replace(&state_file, &state, false).unwrap();
    assert_eq!(sandbox.state(&job_id), JobState::Orphaned);

    let graceful = sandbox.host.stop_job(&job_id, StopMode::Graceful);
    let wrong_process = process::kill_verified(tool.id(), "another process");
    let still_alive = process::is_alive_with(tool.id(), &start_id);
    let forced = sandbox.host.stop_job(&job_id, StopMode::Force);
    let exit = wait_for("the tool to exit", || tool.try_wait().unwrap());

    assert_eq!(graceful.unwrap_err().code, Code::StopFailed);
    assert!(!wrong_process.unwrap() && still_alive);
    forced.unwrap();
    assert!(!exit.success());
    assert_eq!(sandbox.state(&job_id), JobState::Interrupted);
}

#[test]
fn tool_that_outlived_a_forced_stop_keeps_the_job_active_and_can_be_stopped_again() {
    let mut sandbox = Sandbox::new("stuck");
    sandbox.host = ToolsHost::new(
        sandbox.root.join("data"),
        Some(sandbox.root.join("resources")),
    )
    .with_runner_override(Some(PathBuf::from(FAKE_TOOL)));
    let out = sandbox.work("stuck.psv");
    let job_id = sandbox.start(json!({ "out": out, "seconds": "0.1" }));
    let mut tool = std::process::Command::new(FAKE_TOOL)
        .arg("--child-sleep=600")
        .spawn()
        .unwrap();
    let start_id = wait_for("the start time", || process::start_id(tool.id()));
    let now = ramu_tools_runner::time::now_rfc3339();
    let job_dir = sandbox.host.job_dir(&job_id).unwrap();
    let state = RunnerState {
        schema: 1,
        phase: RunnerPhase::Stopping,
        runner_pid: 1,
        tool_pid: Some(tool.id()),
        tool_started_at: Some(now.clone()),
        tool_start_id: Some(start_id),
        started_at: now.clone(),
        updated_at: now.clone(),
        stop: Some(StopMode::Force),
        log_generations: Default::default(),
    };
    write_json_replace(&job_dir.join(STATE_FILE), &state, false).unwrap();
    let result = json!({
        "schema": 1, "outcome": "killed", "exit_code": null, "signal": null,
        "tool_outcome": null, "error": "The tool did not exit after the forced stop",
        "leftover_processes": [tool.id()], "artifacts": [], "resumable": false,
        "started_at": now, "finished_at": now,
    });
    fs::write(job_dir.join("result.json"), result.to_string()).unwrap();

    let state_while_alive = sandbox.state(&job_id);
    let conflict = sandbox.start_error(json!({ "out": out, "seconds": "0.1" }));
    let unreadable = {
        let request = fs::read(job_dir.join("request.json")).unwrap();
        fs::write(job_dir.join("request.json"), "{ not json").unwrap();
        let refused = sandbox.start_error(json!({ "seconds": "0.1" }));
        fs::write(job_dir.join("request.json"), request).unwrap();
        refused
    };
    let forced = sandbox.host.stop_job(&job_id, StopMode::Force);
    wait_for("the tool to exit", || tool.try_wait().unwrap());

    assert_eq!(state_while_alive, JobState::Orphaned);
    assert_eq!(conflict, Code::OutputConflict);
    assert_eq!(
        unreadable,
        Code::JobRecordUnreadable,
        "a tool is alive but what it uses cannot be read"
    );
    forced.unwrap();
    assert_eq!(sandbox.state(&job_id), JobState::Finished);
}

fn wait_gone(recorded: &Path) {
    let text = wait_for("the child's pid", || fs::read_to_string(recorded).ok());
    let (pid, start_id) = text.trim().split_once(' ').unwrap();
    let pid: u32 = pid.parse().unwrap();
    wait_for("the child to exit", || {
        (!process::is_alive_with(pid, start_id)).then_some(())
    });
}

#[test]
fn timed_out_call_takes_the_child_it_started_with_it() {
    let sandbox = Sandbox::new("capture-hang");
    let recorded = sandbox.root.join("child.pid");
    let started = Instant::now();
    let captured = run_captured(
        Path::new(FAKE_TOOL),
        &[
            "--validate-only".to_owned(),
            "--validate-hang".to_owned(),
            "--hold-pipes-child".to_owned(),
            format!("--child-pid-file={}", recorded.display()),
        ],
        None,
        Duration::from_secs(2),
        1024 * 1024,
    )
    .unwrap();
    assert!(captured.status.is_none());
    assert!(started.elapsed() < LIMIT);
    wait_gone(&recorded);
}

#[test]
fn call_that_leaves_a_child_holding_its_output_still_returns_what_it_printed() {
    let sandbox = Sandbox::new("capture-held");
    let recorded = sandbox.root.join("child.pid");
    let captured = run_captured(
        Path::new(FAKE_TOOL),
        &[
            "--validate-only".to_owned(),
            "--hold-pipes-child".to_owned(),
            format!("--child-pid-file={}", recorded.display()),
        ],
        None,
        Duration::from_secs(30),
        1024 * 1024,
    )
    .unwrap();
    assert_eq!(captured.status.and_then(|status| status.code()), Some(0));
    let report: Value = serde_json::from_slice(&captured.stdout).unwrap();
    assert_eq!(report["ok"], true);
    wait_gone(&recorded);
}

fn argv_of(sandbox: &Sandbox, job_id: &str) -> Vec<String> {
    serde_json::from_value(sandbox.host.get_job(job_id).unwrap().request["argv"].clone()).unwrap()
}

/// 続きからの実行を、`restart_plan` の値で始める。
fn resume(sandbox: &mut Sandbox, parent: &str) -> Result<String, Code> {
    let plan = sandbox.host.restart_plan(parent, None).unwrap();
    assert!(plan.resume.available, "{:?}", plan.resume.reason);
    let mut args = sandbox.args(json!({}));
    args.values = plan.resume.values.unwrap();
    args.values.insert("seconds".to_owned(), json!("0.1"));
    args.parent_job_id = Some(parent.to_owned());
    sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .map(|started| started.job_id)
        .map_err(|error| error.code)
}

#[test]
fn resuming_after_a_forced_stop_removes_the_lock_the_tool_left() {
    let mut sandbox = Sandbox::new("unlock");
    let out_dir = sandbox.work("gen");
    let lock = Path::new(&out_dir).join(".fake.lock");
    let tool_values = json!({ "out_dir": out_dir, "resumable": true, "seconds": "120" });
    let killed = sandbox.start(tool_values.clone());
    sandbox.wait_progress(&killed);
    sandbox.host.stop_job(&killed, StopMode::Force).unwrap();
    sandbox.wait_state(&killed, JobState::Finished);
    let detail = sandbox.host.get_job(&killed).unwrap();
    assert_eq!(detail.summary.outcome.as_deref(), Some("killed"));
    assert!(lock.exists(), "a forced stop leaves the lock behind");

    let plan = sandbox.host.restart_plan(&killed, None).unwrap();
    assert!(plan.resume.unlocks);
    assert!(!plan.rerun.unlocks);
    let values = plan.resume.values.clone().unwrap();
    assert!(!values.contains_key("force_unlock"));
    let checked = sandbox
        .host
        .validate_restart(TOOL, &values, &killed, None, &no_registered_engine)
        .unwrap();
    assert_eq!(checked.validation["ok"], true);
    assert!(checked.argv.contains(&"--force-unlock".to_owned()));
    let tool = sandbox.host.resolve_tool(TOOL, None).unwrap();
    let plain = sandbox
        .host
        .validate(&tool, &values, &no_registered_engine)
        .unwrap();
    assert_eq!(plain.validation["ok"], false, "the lock is still there");

    let mut from_screen = sandbox.args(tool_values.clone());
    from_screen
        .values
        .insert("force_unlock".to_owned(), json!(true));
    from_screen.parent_job_id = Some(killed.clone());
    assert_eq!(
        sandbox
            .host
            .start_job(from_screen, None, &no_registered_engine)
            .unwrap_err()
            .code,
        Code::InvalidValues
    );

    // 続きからでない実行では外さないので、残った lock で検証が断る。
    let mut rerun = sandbox.args(tool_values.clone());
    rerun.parent_job_id = Some(killed.clone());
    let rerun_values = rerun.values.clone();
    assert_eq!(
        sandbox
            .host
            .start_job(rerun, None, &no_registered_engine)
            .unwrap_err()
            .code,
        Code::ValidationFailed
    );
    let checked = sandbox
        .host
        .validate_restart(TOOL, &rerun_values, &killed, None, &no_registered_engine)
        .unwrap();
    assert!(!checked.argv.contains(&"--force-unlock".to_owned()));

    // 元のジョブのツールが (PID と開始時刻の組で) まだ生きていれば外さない。
    let state_path = sandbox.host.jobs_dir().join(&killed).join(STATE_FILE);
    let original: RunnerState = read_json(&state_path).unwrap();
    let mut alive = original.clone();
    alive.tool_pid = Some(std::process::id());
    alive.tool_start_id = process::start_id(std::process::id());
    write_json_replace(&state_path, &alive, false).unwrap();
    assert_eq!(sandbox.state(&killed), JobState::Finished);
    assert!(
        !sandbox
            .host
            .restart_plan(&killed, None)
            .unwrap()
            .resume
            .unlocks
    );
    assert_eq!(resume(&mut sandbox, &killed), Err(Code::ValidationFailed));
    write_json_replace(&state_path, &original, false).unwrap();

    // 同じ出力先に書くジョブが動いている間は、lock を外して始めない。
    let busy = sandbox.start(json!({
        "out": Path::new(&out_dir).join("other.psv").display().to_string(),
        "hold_file": sandbox.hold(),
    }));
    sandbox.wait_progress(&busy);
    assert!(
        !sandbox
            .host
            .restart_plan(&killed, None)
            .unwrap()
            .resume
            .unlocks
    );
    assert_eq!(resume(&mut sandbox, &killed), Err(Code::OutputConflict));
    assert!(lock.exists());
    sandbox.release();
    sandbox.wait_state(&busy, JobState::Finished);

    let original_values = sandbox
        .host
        .restart_plan(&killed, None)
        .unwrap()
        .resume
        .values
        .unwrap();
    let resumed = resume(&mut sandbox, &killed).unwrap();
    sandbox.wait_state(&resumed, JobState::Finished);
    let detail = sandbox.host.get_job(&resumed).unwrap();
    assert_eq!(detail.summary.outcome.as_deref(), Some("completed"));
    let argv = argv_of(&sandbox, &resumed);
    assert!(argv.contains(&"--resume".to_owned()));
    assert_eq!(
        argv.iter().filter(|word| *word == "--force-unlock").count(),
        1
    );
    assert!(detail.request["values"].get("force_unlock").is_none());
    assert!(!lock.exists());

    // 元のジョブと違う出力先に書く続きからでは外さない。
    let elsewhere = sandbox.work("gen-elsewhere");
    let mut args = sandbox.args(json!({}));
    args.values = original_values;
    args.values.insert("out_dir".to_owned(), json!(elsewhere));
    args.values.insert("seconds".to_owned(), json!("0.1"));
    args.parent_job_id = Some(killed.clone());
    let moved = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap()
        .job_id;
    sandbox.wait_state(&moved, JobState::Finished);
    assert!(!argv_of(&sandbox, &moved).contains(&"--force-unlock".to_owned()));
}

#[test]
fn resuming_after_a_failure_removes_the_lock() {
    let mut sandbox = Sandbox::new("unlock-failed");
    let out_dir = sandbox.work("gen");
    let failed = sandbox.start(json!({ "out_dir": out_dir, "resumable": true, "fail": true }));
    sandbox.wait_state(&failed, JobState::Finished);
    assert_eq!(
        sandbox
            .host
            .get_job(&failed)
            .unwrap()
            .summary
            .outcome
            .as_deref(),
        Some("failed")
    );
    assert!(
        sandbox
            .host
            .restart_plan(&failed, None)
            .unwrap()
            .resume
            .unlocks
    );
    let resumed = resume(&mut sandbox, &failed).unwrap();
    sandbox.wait_state(&resumed, JobState::Finished);
    assert!(argv_of(&sandbox, &resumed).contains(&"--force-unlock".to_owned()));
}

#[test]
fn resuming_after_a_graceful_stop_or_completion_keeps_the_lock_flag_off() {
    let mut sandbox = Sandbox::new("no-unlock");
    let out_dir = sandbox.work("gen");
    let stopped = sandbox.start(json!({ "out_dir": out_dir, "resumable": true, "seconds": "120" }));
    sandbox.wait_progress(&stopped);
    sandbox.host.stop_job(&stopped, StopMode::Graceful).unwrap();
    sandbox.wait_state(&stopped, JobState::Finished);
    assert_eq!(
        sandbox
            .host
            .get_job(&stopped)
            .unwrap()
            .summary
            .outcome
            .as_deref(),
        Some("stopped")
    );
    assert!(
        !sandbox
            .host
            .restart_plan(&stopped, None)
            .unwrap()
            .resume
            .unlocks
    );
    let resumed = resume(&mut sandbox, &stopped).unwrap();
    sandbox.wait_state(&resumed, JobState::Finished);
    assert!(!argv_of(&sandbox, &resumed).contains(&"--force-unlock".to_owned()));

    // 完了したジョブは、再開できると書かれていても lock を外さない。
    let completed = sandbox
        .start(json!({ "out_dir": sandbox.work("gen2"), "resumable": true, "seconds": "0.1" }));
    sandbox.wait_state(&completed, JobState::Finished);
    let plan = sandbox.host.restart_plan(&completed, None).unwrap();
    assert!(!plan.resume.unlocks);
}

#[test]
fn resuming_a_job_whose_runner_vanished_removes_the_lock() {
    let mut sandbox = Sandbox::new("unlock-interrupted");
    let out_dir = sandbox.work("gen");
    let job_id = sandbox.start(json!({ "out_dir": out_dir, "resumable": true, "seconds": "120" }));
    sandbox.wait_progress(&job_id);
    let state: RunnerState =
        serde_json::from_value(sandbox.host.get_job(&job_id).unwrap().runner_state).unwrap();
    let runner_start = process::start_id(state.runner_pid).unwrap();
    assert!(process::kill_verified(state.runner_pid, &runner_start).unwrap());
    if let (Some(pid), Some(start_id)) = (state.tool_pid, state.tool_start_id.as_deref()) {
        wait_for("the tool to end", || {
            let _ = process::kill_verified(pid, start_id);
            (!process::is_alive_with(pid, start_id)).then_some(())
        });
    }
    sandbox.wait_state(&job_id, JobState::Interrupted);
    assert!(Path::new(&out_dir).join(".fake.lock").exists());

    assert!(
        sandbox
            .host
            .restart_plan(&job_id, None)
            .unwrap()
            .resume
            .unlocks
    );
    let resumed = resume(&mut sandbox, &job_id).unwrap();
    sandbox.wait_state(&resumed, JobState::Finished);
    assert!(argv_of(&sandbox, &resumed).contains(&"--force-unlock".to_owned()));
    assert_eq!(
        sandbox
            .host
            .get_job(&resumed)
            .unwrap()
            .summary
            .outcome
            .as_deref(),
        Some("completed")
    );
}

#[test]
fn unreadable_request_still_allows_revealing_only_the_job_directory() {
    let mut sandbox = Sandbox::new("unreadable-directory");
    let id = sandbox.args(json!({})).job_id;
    let dir = sandbox.host.jobs_dir().join(&id);
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("request.json"), "{").unwrap();
    let reveal = |id: &str, target| sandbox.host.reveal_path(id, target, None);
    assert_eq!(reveal(&id, RevealTarget::JobDir).unwrap(), dir);
    assert!(reveal(&id, RevealTarget::Artifact).is_err());
    assert!(reveal(&id, RevealTarget::Log).is_err());
    assert!(reveal("..", RevealTarget::JobDir).is_err());
}

#[test]
fn reveal_output_prefix_returns_the_containing_directory() {
    let mut sandbox = Sandbox::new("prefix-directory");
    let prefix = sandbox.work("part");
    let id = sandbox.start(json!({"out": prefix, "seconds": "0.1"}));
    sandbox.wait_state(&id, JobState::Finished);
    let path = sandbox.host.job_dir(&id).unwrap().join("request.json");
    let mut request: Request = read_json(&path).unwrap();
    request.plan["outputs"][0]["kind"] = json!("prefix");
    write_json_replace(&path, &request, false).unwrap();
    let reveal = |name| {
        sandbox
            .host
            .reveal_path(&id, RevealTarget::Artifact, Some(name))
    };
    assert_eq!(
        reveal(&prefix).unwrap(),
        Path::new(&prefix).parent().unwrap()
    );
    assert!(reveal(&sandbox.work("part_000.bin")).is_err());
}

#[test]
fn saved_engine_options_from_the_screen_are_kept_in_the_job_record() {
    let mut sandbox = Sandbox::new("saved-engine-options");
    let mut args = sandbox.args(json!({ "seconds": "0.1" }));
    args.saved_engine_options = Some(
        [("usi_option".to_owned(), vec!["EvalDir=eval".to_owned()])]
            .into_iter()
            .collect(),
    );
    let recorded = sandbox
        .host
        .start_job(args, None, &no_registered_engine)
        .unwrap()
        .job_id;
    let plain = sandbox.start(json!({ "seconds": "0.1" }));
    sandbox.wait_state(&recorded, JobState::Finished);
    sandbox.wait_state(&plain, JobState::Finished);

    let request: Request = read_json(
        &sandbox
            .host
            .job_dir(&recorded)
            .unwrap()
            .join("request.json"),
    )
    .unwrap();
    assert_eq!(
        request.saved_engine_options.unwrap()["usi_option"],
        ["EvalDir=eval"]
    );
    let detail = sandbox.host.get_job(&recorded).unwrap();
    assert_eq!(
        detail.request["saved_engine_options"],
        json!({ "usi_option": ["EvalDir=eval"] })
    );
    // 記録していないジョブは欄ごと書かない (画面はこれで、前の判定のしかたに戻る)。
    let detail = sandbox.host.get_job(&plain).unwrap();
    assert!(detail.request.get("saved_engine_options").is_none());
}
