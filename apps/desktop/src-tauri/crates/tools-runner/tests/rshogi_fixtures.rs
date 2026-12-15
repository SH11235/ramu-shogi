//! rshogi のツールが実際に出した引数定義・検証の結果・状態ファイルを読めることを確かめる。

use ramu_tools_runner::argv::build_argv;
use ramu_tools_runner::describe::{Describe, Gui};
use serde_json::{Value, json};

fn describe(text: &str) -> Describe {
    serde_json::from_str(text).unwrap()
}

/// 試験を動かしている OS での絶対パス。
fn abs(name: &str) -> String {
    if cfg!(windows) {
        format!("C:\\work\\{name}")
    } else {
        format!("/work/{name}")
    }
}

fn engine(id: &str) -> Result<String, String> {
    Ok(abs(id))
}

fn argv(describe: &Describe, values: Value) -> Vec<String> {
    build_argv(describe, values.as_object().unwrap(), &engine)
        .unwrap()
        .assemble(&[])
}

#[test]
fn real_definitions_are_fully_understood() {
    for text in [
        include_str!("fixtures/rshogi/shuffle_psv.describe.json"),
        include_str!("fixtures/rshogi/tournament.describe.json"),
    ] {
        let describe = describe(text);
        assert!(describe.capabilities.runnable(), "{}", describe.tool);
        assert_eq!(describe.command.name, describe.tool);
        for arg in &describe.command.args {
            assert!(arg.understood(), "{}: {}", describe.tool, arg.id);
        }
        let internal: Vec<&str> = describe
            .command
            .args
            .iter()
            .filter(|arg| arg.ui.gui == Gui::Internal)
            .map(|arg| arg.id.as_str())
            .collect();
        for id in ["validate_only", "job_status_file", "job_stop_file"] {
            assert!(internal.contains(&id), "{}: {id}", describe.tool);
        }
    }
}

#[test]
fn shuffle_values_become_its_command_line_and_blocked_arguments_are_refused() {
    let describe = describe(include_str!("fixtures/rshogi/shuffle_psv.describe.json"));
    let (input, output) = (abs("a.psv"), abs("b.psv"));
    assert_eq!(
        argv(
            &describe,
            json!({ "input": input, "output": output, "seed": "0" })
        ),
        [
            format!("--input={input}"),
            format!("--output={output}"),
            "--seed=0".to_owned()
        ]
    );
    let relative = json!({ "input": input, "output": "../../../store.json" });
    assert!(build_argv(&describe, relative.as_object().unwrap(), &engine).is_err());
    let blocked: Vec<&str> = describe
        .command
        .args
        .iter()
        .filter(|arg| arg.ui.gui == Gui::Blocked)
        .map(|arg| arg.id.as_str())
        .collect();
    assert!(!blocked.is_empty());
    for id in blocked {
        let values = json!({ id: true });
        assert!(
            build_argv(&describe, values.as_object().unwrap(), &engine).is_err(),
            "{id}"
        );
    }
}

#[test]
fn tournament_engines_and_usi_options_repeat_one_value_per_option() {
    let describe = describe(include_str!("fixtures/rshogi/tournament.describe.json"));
    let words = argv(
        &describe,
        json!({
            "engines": ["engine:bundled", "engine:bundled"],
            "engine_labels": ["baseline", "candidate"],
            "usi_options": ["Threads=1", "USI_Hash=64"],
            "engine_usi_options": ["0:EvalFile=/nn/a.nnue", "1:EvalFile=/nn/b.nnue"],
        }),
    );
    let engine_word = format!("--engine={}", abs("bundled"));
    for expected in [
        engine_word.as_str(),
        "--engine-label=baseline",
        "--engine-label=candidate",
        "--usi-option=Threads=1",
        "--usi-option=USI_Hash=64",
        "--engine-usi-option=0:EvalFile=/nn/a.nnue",
        "--engine-usi-option=1:EvalFile=/nn/b.nnue",
    ] {
        assert!(
            words.iter().any(|word| word == expected),
            "{expected} in {words:?}"
        );
    }
    assert_eq!(words.iter().filter(|word| **word == engine_word).count(), 2);
    assert!(
        words
            .iter()
            .all(|word| word.starts_with("--") && word.contains('='))
    );
}

#[test]
fn real_validation_and_status_examples_have_the_keys_the_app_reads() {
    for text in [
        include_str!("fixtures/rshogi/shuffle_psv.validate.ok.json"),
        include_str!("fixtures/rshogi/shuffle_psv.validate.input_not_found.json"),
        include_str!("fixtures/rshogi/shuffle_psv.validate.parse_error.json"),
        include_str!("fixtures/rshogi/tournament.validate.ok.json"),
        include_str!("fixtures/rshogi/tournament.validate.no_time_control.json"),
        include_str!("fixtures/rshogi/tournament.validate.parse_conflict.json"),
    ] {
        let report: Value = serde_json::from_str(text).unwrap();
        assert_eq!(report["schema"], 1);
        assert!(report["ok"].is_boolean());
        assert!(report["plan"].is_null() || report["plan"]["outputs"].is_array());
    }
    for text in [
        include_str!("fixtures/rshogi/shuffle_psv.status.completed.json"),
        include_str!("fixtures/rshogi/shuffle_psv.status.failed.json"),
        include_str!("fixtures/rshogi/shuffle_psv.status.stopped.json"),
        include_str!("fixtures/rshogi/tournament.status.running.json"),
        include_str!("fixtures/rshogi/tournament.status.stopping.json"),
        include_str!("fixtures/rshogi/tournament.status.stopped.json"),
        include_str!("fixtures/rshogi/tournament.status.completed.json"),
    ] {
        let status: Value = serde_json::from_str(text).unwrap();
        assert_eq!(status["schema"], 1);
        assert!(status["seq"].is_u64() && status["state"].is_string());
        assert!(status["outcome"].is_null() || status["outcome"].is_string());
        assert!(status["artifacts"].is_array() && status["resumable"].is_boolean());
    }
}
