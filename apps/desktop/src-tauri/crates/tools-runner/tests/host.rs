//! 同梱物の写しからジョブの開始・停止・記録の扱いまでを、試験用のツールと本物の runner で通す。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use ramu_tools_runner::catalog::{
    MANIFEST_FILE, Manifest, ManifestFile, executable_file_name, sha256_file,
};
use ramu_tools_runner::error::ToolsErrorCode as Code;
use ramu_tools_runner::files::{Request, StopMode, read_json};
use ramu_tools_runner::host::{RevealTarget, StartArgs, ToolSource, ToolsHost};
use ramu_tools_runner::joblog::LogStream;
use ramu_tools_runner::judge::JobState;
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
        for job in self.host.active_jobs() {
            if let Some(state) = job.runner_state {
                process::kill_pid(state.runner_pid);
                if let Some(pid) = state.tool_pid {
                    process::kill_pid(pid);
                }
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

    let job_id = sandbox.start(json!({
        "out": out, "seconds": "0.3", "engine": ["engine:bundled"], "input": nnue.display().to_string(),
    }));
    assert!(sandbox.state(&job_id).is_active());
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
        "found from the path in the arguments"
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
    assert_eq!(plan.rerun.values.unwrap()["seconds"], "0.3");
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
    let inside = sandbox.host.jobs_dir().join("x").display().to_string();
    assert_eq!(
        sandbox.start_error(json!({ "out": inside })),
        Code::OutputInAppData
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
        sandbox.host.nnue_in_use(nnue_id),
        "reserved from the moment the job is created"
    );
    assert!(
        !sandbox
            .host
            .nnue_in_use("bbbbbbbb-2222-4333-8444-555555555555")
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

    sandbox
        .host
        .stop_job(&job_id, StopMode::Force)
        .unwrap_or(());
    sandbox.host.stop_job(&job_id, StopMode::Graceful).unwrap();
    sandbox.wait_state(&job_id, JobState::Finished);
    assert!(!sandbox.host.nnue_in_use(nnue_id));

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
    sandbox.wait_state(&third, JobState::Finished);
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
    assert_eq!((rest.jobs.len(), rest.has_more), (1, false));
    assert_eq!(rest.jobs[0].job_id, job_id);
}
