//! rshogi のツールが実際に出した引数定義・検証の結果・状態ファイルを読めることを確かめる。

use std::fs;
use std::path::{Path, PathBuf};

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

/// `fixtures/rshogi/` の、名前が `<ツール>.<kind>.` で始まる見本。
fn examples(kind: &str) -> Vec<(PathBuf, String)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/rshogi");
    let mut found: Vec<(PathBuf, String)> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            let name = path.file_name().unwrap().to_string_lossy();
            name.split('.').nth(1) == Some(kind)
        })
        .map(|path| {
            let text = fs::read_to_string(&path).unwrap();
            (path, text)
        })
        .collect();
    found.sort();
    assert!(!found.is_empty(), "no {kind} examples");
    found
}

#[test]
fn real_definitions_are_fully_understood() {
    let examples = examples("describe");
    assert_eq!(examples.len(), 12);
    for (path, text) in examples {
        let describe = describe(&text);
        assert!(describe.capabilities.runnable(), "{}", path.display());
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

/// 画面の型 (`apps/desktop/src/tools/api.ts`) の形。null を許すのは `Opt` だけ。
enum Shape {
    Num,
    Str,
    Bool,
    Opt(Box<Shape>),
    List(Box<Shape>),
    Dict(Box<Shape>),
    Obj(Vec<(&'static str, Shape)>),
}

use Shape::{Bool, Num, Str};

fn opt(shape: Shape) -> Shape {
    Shape::Opt(Box::new(shape))
}

fn list(shape: Shape) -> Shape {
    Shape::List(Box::new(shape))
}

fn obj(keys: Vec<(&'static str, Shape)>) -> Shape {
    Shape::Obj(keys)
}

fn check(value: &Value, shape: &Shape, at: &str) -> Result<(), String> {
    let fits = match shape {
        Shape::Opt(_) if value.is_null() => true,
        Shape::Opt(inner) => return check(value, inner, at),
        Num => value.is_number(),
        Str => value.is_string(),
        Bool => value.is_boolean(),
        Shape::List(inner) => {
            let items = value
                .as_array()
                .ok_or_else(|| format!("{at}: not a list"))?;
            for (index, item) in items.iter().enumerate() {
                check(item, inner, &format!("{at}[{index}]"))?;
            }
            true
        }
        Shape::Dict(inner) => {
            let entries = value
                .as_object()
                .ok_or_else(|| format!("{at}: not an object"))?;
            for (key, item) in entries {
                check(item, inner, &format!("{at}.{key}"))?;
            }
            true
        }
        Shape::Obj(keys) => {
            let entries = value
                .as_object()
                .ok_or_else(|| format!("{at}: not an object"))?;
            for (key, inner) in keys {
                let item = entries
                    .get(*key)
                    .ok_or_else(|| format!("{at}.{key}: missing"))?;
                check(item, inner, &format!("{at}.{key}"))?;
            }
            true
        }
    };
    if fits {
        Ok(())
    } else {
        Err(format!("{at}: {value} does not fit"))
    }
}

fn validation_shape() -> Shape {
    let issue = || obj(vec![("code", Str), ("args", list(Str)), ("message", Str)]);
    let plan = obj(vec![
        (
            "inputs",
            list(obj(vec![
                ("path", Str),
                ("bytes", opt(Num)),
                ("records", opt(Num)),
            ])),
        ),
        ("inputs_truncated", Bool),
        (
            "outputs",
            list(obj(vec![
                ("path", Str),
                ("kind", Str),
                ("exists", Bool),
                ("on_existing", Str),
            ])),
        ),
        ("temp_dirs", list(Str)),
        ("estimated_memory_bytes", opt(Num)),
        ("estimated_output_bytes", opt(Num)),
        ("estimated_temp_bytes", opt(Num)),
    ]);
    obj(vec![
        ("schema", Num),
        ("ok", Bool),
        ("errors", list(issue())),
        ("warnings", list(issue())),
        (
            "deferred_checks",
            list(obj(vec![("code", Str), ("message", Str)])),
        ),
        ("plan", opt(plan)),
    ])
}

fn status_shape() -> Shape {
    obj(vec![
        ("schema", Num),
        ("seq", Num),
        ("tool", Str),
        ("pid", Num),
        ("state", Str),
        ("outcome", opt(Str)),
        ("error", opt(Str)),
        (
            "phase",
            opt(obj(vec![
                ("id", Str),
                ("label", Str),
                ("index", Num),
                ("count", opt(Num)),
            ])),
        ),
        (
            "progress",
            opt(obj(vec![
                ("completed", Num),
                ("total", opt(Num)),
                ("skipped", Num),
                ("unit", Str),
                ("rate", opt(Num)),
                ("eta_secs", opt(Num)),
            ])),
        ),
        ("current", opt(Str)),
        ("message", opt(Str)),
        ("metrics", Shape::Dict(Box::new(Num))),
        (
            "artifacts",
            list(obj(vec![("role", Str), ("path", Str), ("complete", Bool)])),
        ),
        ("resumable", Bool),
        ("updated_at", Str),
    ])
}

#[test]
fn every_real_validation_and_status_fits_the_app_types() {
    let shapes = [("validate", validation_shape()), ("status", status_shape())];
    let mut misfits = Vec::new();
    for (kind, shape) in &shapes {
        for (path, text) in examples(kind) {
            let value: Value = serde_json::from_str(&text).unwrap();
            if let Err(error) = check(&value, shape, "$") {
                misfits.push(format!("{}: {error}", path.display()));
            }
        }
    }
    assert!(misfits.is_empty(), "{misfits:#?}");
}

#[test]
fn inputs_whose_size_is_unknown_are_reported_as_null() {
    let unsized_inputs = examples("validate")
        .into_iter()
        .flat_map(|(_, text)| {
            let value: Value = serde_json::from_str(&text).unwrap();
            value["plan"]["inputs"]
                .as_array()
                .cloned()
                .unwrap_or_default()
        })
        .filter(|input| input["bytes"].is_null())
        .count();
    assert!(unsized_inputs > 0);
}

#[test]
fn gensfen_resume_gets_its_lock_removing_flag_in_a_form_the_definition_accepts() {
    let gensfen = describe(include_str!("fixtures/rshogi/gensfen.describe.json"));
    let unlock = gensfen
        .unlock_flag()
        .expect("gensfen has one lock-removing flag");
    assert_eq!(unlock, "force-unlock");
    for (path, text) in examples("describe") {
        if !path.ends_with("gensfen.describe.json") {
            assert_eq!(describe(&text).unlock_flag(), None, "{}", path.display());
        }
    }

    let values = json!({ "out_dir": abs("v"), "games": "10", "resume": true });
    let built = build_argv(&gensfen, values.as_object().unwrap(), &engine).unwrap();
    let words = built.assemble(&[format!("--{unlock}")]);
    assert_eq!(
        words
            .iter()
            .filter(|word| *word == "--force-unlock")
            .count(),
        1
    );
    assert!(words.contains(&"--resume".to_owned()));
    let options = words.iter().take_while(|word| *word != "--");
    for word in options {
        let (long, value) = match word.trim_start_matches("--").split_once('=') {
            Some((long, value)) => (long, Some(value)),
            None => (word.trim_start_matches("--"), None),
        };
        let arg = gensfen
            .command
            .args
            .iter()
            .find(|arg| arg.long.as_deref() == Some(long))
            .unwrap_or_else(|| panic!("{word} is not in the definition"));
        let is_flag = arg.value.kind == ramu_tools_runner::describe::ValueKind::Flag;
        assert_eq!(is_flag, value.is_none(), "{word}");
    }

    let from_screen = json!({ "out_dir": abs("v"), "resume": true, "force_unlock": true });
    let refused = build_argv(&gensfen, from_screen.as_object().unwrap(), &engine).unwrap_err();
    assert_eq!(refused.arg, "force_unlock");
}
