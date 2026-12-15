//! 画面から受け取った `values` を、引数定義に従ってコマンドラインの引数に組み立てる。

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Map, Value};

use crate::describe::{ArgSpec, CommandSpec, Describe, Gui, Role, ValueKind};

pub const SUBCOMMAND_KEY: &str = "$subcommand";
const ENGINE_PREFIX: &str = "engine:";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ValuesErrorReason {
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
    /// パスの役割を持つ値が絶対パスでない。
    NotAbsolute,
    UnknownSubcommand,
    MissingSubcommand,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ValuesError {
    /// 関係する引数の id。
    pub arg: String,
    pub reason: ValuesErrorReason,
    pub message: String,
}

fn fail<T>(
    arg: &str,
    reason: ValuesErrorReason,
    message: impl Into<String>,
) -> Result<T, ValuesError> {
    Err(ValuesError {
        arg: arg.to_owned(),
        reason,
        message: message.into(),
    })
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BuiltArgv {
    /// 最上位のコマンドのオプション。
    pub leading: Vec<String>,
    /// サブコマンドの名前と、そのオプション。
    pub rest: Vec<String>,
    pub positionals: Vec<String>,
    /// 使ったエンジンの参照 (`bundled` か登録の id)。出てきた順で、重複は除く。
    pub engine_ids: Vec<String>,
    /// 値の中に現れたファイルやディレクトリ (パスの役割の値と、USI オプションの値)。
    pub paths: Vec<String>,
    /// 入力の役割の値が指す場所。glob はその手前のディレクトリ。
    pub input_roots: Vec<String>,
}

#[derive(Default)]
struct Collected {
    engine_ids: Vec<String>,
    paths: Vec<String>,
    input_roots: Vec<String>,
}

impl BuiltArgv {
    /// `extra` (検証の指定や状態ファイルの引数) は、位置引数の前の `--` より手前に入れる。
    pub fn assemble(&self, extra: &[String]) -> Vec<String> {
        let mut argv = self.leading.clone();
        argv.extend(extra.iter().cloned());
        argv.extend(self.rest.iter().cloned());
        if !self.positionals.is_empty() {
            argv.push("--".to_owned());
            argv.extend(self.positionals.iter().cloned());
        }
        argv
    }
}

/// エンジンの参照 (`bundled` か登録の id) を実行ファイルの絶対パスにする。
pub type EngineResolver<'a> = &'a dyn Fn(&str) -> Result<String, String>;

pub fn build_argv(
    describe: &Describe,
    values: &Map<String, Value>,
    resolve_engine: EngineResolver<'_>,
) -> Result<BuiltArgv, ValuesError> {
    let levels = command_path(&describe.command, values.get(SUBCOMMAND_KEY))?;
    let mut owner: BTreeMap<&str, usize> = BTreeMap::new();
    for (depth, command) in levels.iter().enumerate() {
        for arg in &command.args {
            owner.insert(arg.id.as_str(), depth);
        }
    }
    for id in values.keys() {
        if id != SUBCOMMAND_KEY && !owner.contains_key(id.as_str()) {
            return fail(id, ValuesErrorReason::UnknownArg, "no such argument");
        }
    }

    let mut built = BuiltArgv::default();
    let mut collected = Collected::default();
    let mut positionals: Vec<(u32, Vec<String>)> = Vec::new();
    for (depth, command) in levels.iter().enumerate() {
        if depth > 0 {
            built.rest.push(command.name.clone());
        }
        for arg in &command.args {
            let Some(value) = values.get(&arg.id) else {
                continue;
            };
            if owner.get(arg.id.as_str()) != Some(&depth) {
                continue;
            }
            check_allowed(arg)?;
            let mut words = Vec::new();
            emit(arg, value, resolve_engine, &mut words, &mut collected)?;
            if arg.positional {
                positionals.push((arg.index.unwrap_or(u32::MAX), words));
            } else if depth == 0 {
                built.leading.extend(words);
            } else {
                built.rest.extend(words);
            }
        }
    }
    positionals.sort_by_key(|(index, _)| *index);
    built.positionals = positionals
        .into_iter()
        .flat_map(|(_, words)| words)
        .collect();
    built.engine_ids = collected.engine_ids;
    built.paths = collected.paths;
    built.input_roots = collected.input_roots;
    Ok(built)
}

fn command_path<'a>(
    root: &'a CommandSpec,
    selected: Option<&Value>,
) -> Result<Vec<&'a CommandSpec>, ValuesError> {
    let names: Vec<&str> = match selected {
        None => Vec::new(),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| item.as_str().filter(|name| !name.is_empty()))
            .collect::<Option<_>>()
            .ok_or_else(|| ValuesError {
                arg: SUBCOMMAND_KEY.to_owned(),
                reason: ValuesErrorReason::WrongType,
                message: "subcommand names must be non-empty strings".to_owned(),
            })?,
        Some(_) => {
            return fail(
                SUBCOMMAND_KEY,
                ValuesErrorReason::WrongType,
                "expected an array",
            );
        }
    };
    let mut path = vec![root];
    for name in names {
        let current = path[path.len() - 1];
        let Some(next) = current
            .subcommands
            .iter()
            .find(|command| command.name == name)
        else {
            return fail(SUBCOMMAND_KEY, ValuesErrorReason::UnknownSubcommand, name);
        };
        path.push(next);
    }
    if path[path.len() - 1].subcommand_required {
        return fail(
            SUBCOMMAND_KEY,
            ValuesErrorReason::MissingSubcommand,
            "a subcommand is required",
        );
    }
    Ok(path)
}

fn check_allowed(arg: &ArgSpec) -> Result<(), ValuesError> {
    if !arg.understood() || arg.ui.gui != Gui::Allowed || arg.refused_by_rule() {
        return fail(
            &arg.id,
            ValuesErrorReason::NotAllowed,
            "this argument cannot be set from the app",
        );
    }
    if !arg.available {
        return fail(
            &arg.id,
            ValuesErrorReason::Unavailable,
            "not available in this build",
        );
    }
    Ok(())
}

fn option_name(arg: &ArgSpec) -> Result<String, ValuesError> {
    match (&arg.long, &arg.short) {
        (Some(long), _) if !long.is_empty() => Ok(format!("--{long}")),
        (_, Some(short)) if !short.is_empty() => Ok(format!("-{short}")),
        _ => fail(
            &arg.id,
            ValuesErrorReason::NotAllowed,
            "the argument has no option name",
        ),
    }
}

fn emit(
    arg: &ArgSpec,
    value: &Value,
    resolve_engine: EngineResolver<'_>,
    words: &mut Vec<String>,
    collected: &mut Collected,
) -> Result<(), ValuesError> {
    let id = arg.id.as_str();
    match arg.value.kind {
        ValueKind::Flag | ValueKind::Bool => {
            let Value::Bool(on) = value else {
                return fail(id, ValuesErrorReason::WrongType, "expected true or false");
            };
            if arg.positional {
                words.push(on.to_string());
            } else if arg.value.kind == ValueKind::Bool {
                words.push(format!("{}={on}", option_name(arg)?));
            } else if *on {
                words.push(option_name(arg)?);
            }
            return Ok(());
        }
        _ => {}
    }

    let (raw, from_array): (Vec<&str>, bool) = match value {
        Value::String(text) => (vec![text.as_str()], false),
        Value::Array(items) => {
            let texts: Option<Vec<&str>> = items.iter().map(Value::as_str).collect();
            match texts {
                Some(texts) => (texts, true),
                None => return fail(id, ValuesErrorReason::WrongType, "expected strings"),
            }
        }
        _ => {
            return fail(
                id,
                ValuesErrorReason::WrongType,
                "expected a string or strings",
            );
        }
    };
    if raw.is_empty() || raw.iter().any(|text| text.is_empty()) {
        return fail(
            id,
            ValuesErrorReason::EmptyValue,
            "remove the key to leave it unset",
        );
    }
    let mut texts = Vec::with_capacity(raw.len());
    for text in raw {
        texts.push(check_value(
            arg,
            text,
            from_array,
            resolve_engine,
            collected,
        )?);
    }

    if arg.positional {
        let multi = arg.value.max_values != Some(1);
        if from_array && !multi {
            return fail(id, ValuesErrorReason::WrongType, "takes a single value");
        }
        check_count(arg, texts.len())?;
        words.extend(texts);
        return Ok(());
    }

    let name = option_name(arg)?;
    let input_list = arg.ui.role == Role::InputList;
    let separator = if input_list {
        Some(",")
    } else {
        arg.value
            .delimiter
            .as_deref()
            .filter(|delimiter| !delimiter.is_empty())
    };
    if arg.value.repeatable && !input_list {
        // 何度も書ける引数は、1 回に複数の値を取れる定義でも、区切り文字を持つ定義でも、値ごとに
        // 書く (どの定義でも通り、`-` で始まる値も区切り文字を含む値も壊れない)。
        words.extend(texts.iter().map(|text| format!("{name}={text}")));
    } else if let Some(separator) = separator {
        // 文字列で受けたものは利用者が区切りまで書いた 1 語なので、そのまま渡す。
        if from_array && texts.iter().any(|text| text.contains(separator)) {
            return fail(id, ValuesErrorReason::ContainsDelimiter, separator);
        }
        words.push(format!("{name}={}", texts.join(separator)));
    } else if arg.value.max_values != Some(1) {
        check_count(arg, texts.len())?;
        if texts.iter().any(|text| text.starts_with('-')) {
            return fail(
                id,
                ValuesErrorReason::DashValue,
                "a value starting with - cannot be passed",
            );
        }
        words.push(name);
        words.extend(texts);
    } else if from_array {
        return fail(id, ValuesErrorReason::WrongType, "takes a single value");
    } else {
        words.push(format!("{name}={}", texts[0]));
    }
    Ok(())
}

fn check_count(arg: &ArgSpec, count: usize) -> Result<(), ValuesError> {
    let count = count as u64;
    let too_few = count < u64::from(arg.value.min_values);
    let too_many = arg
        .value
        .max_values
        .is_some_and(|max| count > u64::from(max));
    if too_few || too_many {
        return fail(
            &arg.id,
            ValuesErrorReason::ValueCount,
            "wrong number of values",
        );
    }
    Ok(())
}

fn is_path_role(role: Role) -> bool {
    matches!(
        role,
        Role::InputFile
            | Role::InputDir
            | Role::InputPath
            | Role::OutputFile
            | Role::OutputDir
            | Role::OutputPrefix
            | Role::TempDir
            | Role::NnueFile
            | Role::ProgressCoeffFile
            | Role::StartposFile
            | Role::ParamsFile
            | Role::OnnxModel
    )
}

/// 検証のときと実行のときで作業ディレクトリが違うので、相対パスは別々の場所を指す。
fn check_absolute(id: &str, path: &str) -> Result<(), ValuesError> {
    if Path::new(path).is_absolute() {
        Ok(())
    } else {
        fail(id, ValuesErrorReason::NotAbsolute, path)
    }
}

/// glob を含むパスの、glob より手前のディレクトリ。含まなければそのまま。
fn input_root(path: &str) -> String {
    let is_glob = |part: &std::ffi::OsStr| part.to_string_lossy().contains(['*', '?', '[', '{']);
    let mut root = PathBuf::new();
    for part in Path::new(path).components() {
        if is_glob(part.as_os_str()) {
            return root.display().to_string();
        }
        root.push(part);
    }
    path.to_owned()
}

fn check_value(
    arg: &ArgSpec,
    text: &str,
    from_array: bool,
    resolve_engine: EngineResolver<'_>,
    collected: &mut Collected,
) -> Result<String, ValuesError> {
    let id = arg.id.as_str();
    if text.contains('\0') {
        return fail(id, ValuesErrorReason::InvalidCharacter, "contains NUL");
    }
    let possible = &arg.value.possible_values;
    if !possible.is_empty() && !possible.iter().any(|value| value.name == text) {
        return fail(id, ValuesErrorReason::NotAPossibleValue, text);
    }
    match arg.ui.role {
        Role::EngineExecutable => {
            let Some(engine_id) = text.strip_prefix(ENGINE_PREFIX).filter(|id| !id.is_empty())
            else {
                return fail(
                    id,
                    ValuesErrorReason::InvalidEngineReference,
                    "expected engine:bundled or engine:<registration id>",
                );
            };
            let path = resolve_engine(engine_id)
                .and_then(|path| {
                    if Path::new(&path).is_absolute() {
                        Ok(path)
                    } else {
                        Err(format!("the engine path is not absolute: {path}"))
                    }
                })
                .map_err(|message| ValuesError {
                    arg: id.to_owned(),
                    reason: ValuesErrorReason::EngineUnresolved,
                    message,
                })?;
            if !collected.engine_ids.iter().any(|known| known == engine_id) {
                collected.engine_ids.push(engine_id.to_owned());
            }
            return Ok(path);
        }
        Role::UsiOption => collected.paths.push(check_usi_option(id, text)?.to_owned()),
        Role::IndexedUsiOption => collected
            .paths
            .push(check_usi_option(id, check_indexed(id, text)?)?.to_owned()),
        Role::IndexedPath => {
            let path = check_indexed(id, text)?;
            check_absolute(id, path)?;
            collected.paths.push(path.to_owned());
        }
        Role::IndexedValue => {
            check_indexed(id, text)?;
        }
        Role::InputList => {
            // 文字列で受けたものは、利用者がカンマで区切って書いた並び。
            let items: Vec<&str> = if from_array {
                vec![text]
            } else {
                text.split(',').collect()
            };
            for item in items {
                check_absolute(id, item)?;
                collected.paths.push(item.to_owned());
                collected.input_roots.push(input_root(item));
            }
        }
        role if is_path_role(role) || arg.value.kind == ValueKind::Path => {
            check_absolute(id, text)?;
            collected.paths.push(text.to_owned());
            if matches!(role, Role::InputFile | Role::InputDir | Role::InputPath) {
                collected.input_roots.push(input_root(text));
            }
        }
        _ => {}
    }
    Ok(text.to_owned())
}

/// `INDEX:…` を最初の `:` で分け、後ろを返す (Windows のドライブ名の `:` を壊さない)。
fn check_indexed<'a>(id: &str, text: &'a str) -> Result<&'a str, ValuesError> {
    match text.split_once(':') {
        Some((index, rest))
            if !index.is_empty()
                && index.bytes().all(|b| b.is_ascii_digit())
                && !rest.is_empty() =>
        {
            Ok(rest)
        }
        _ => fail(
            id,
            ValuesErrorReason::InvalidIndexedValue,
            "expected INDEX:VALUE",
        ),
    }
}

/// `Name=Value` を最初の `=` で分けて確かめ、値を返す (値の中の `=` はそのまま通す)。
fn check_usi_option<'a>(id: &str, text: &'a str) -> Result<&'a str, ValuesError> {
    if text.contains(['\n', '\r']) {
        return fail(
            id,
            ValuesErrorReason::InvalidUsiOption,
            "contains a line break",
        );
    }
    match text.split_once('=') {
        Some((name, value)) if !name.trim().is_empty() => Ok(value),
        _ => fail(
            id,
            ValuesErrorReason::InvalidUsiOption,
            "expected Name=Value",
        ),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use ValuesErrorReason as Reason;

    fn spec(id: &str, kind: &str, extra: Value) -> Value {
        let mut arg = json!({
            "id": id, "long": id.replace('_', "-"), "short": null, "positional": false,
            "index": null,
            "value": {
                "kind": kind, "min_values": 1, "max_values": 1, "repeatable": false,
                "default_missing": null, "delimiter": null, "possible_values": [],
            },
            "available": true,
            "ui": { "role": "plain", "dangers": [], "gui": "allowed" },
        });
        merge(&mut arg, &extra);
        arg
    }

    fn merge(target: &mut Value, patch: &Value) {
        match (target, patch) {
            (Value::Object(target), Value::Object(patch)) => {
                for (key, value) in patch {
                    merge(target.entry(key.clone()).or_insert(Value::Null), value);
                }
            }
            (target, patch) => *target = patch.clone(),
        }
    }

    fn describe(args: Vec<Value>) -> Describe {
        serde_json::from_value(json!({
            "schema": 1, "tool": "t",
            "command": { "name": "t", "args": args, "subcommands": [] },
        }))
        .unwrap()
    }

    fn sample() -> Describe {
        describe(vec![
            spec(
                "force",
                "flag",
                json!({ "value": { "min_values": 0, "max_values": 0 } }),
            ),
            spec("verbose", "flag", json!({ "long": null, "short": "v" })),
            spec(
                "native",
                "bool",
                json!({ "value": { "min_values": 0, "default_missing": "true" } }),
            ),
            spec("strict", "bool", json!({})),
            spec("seed", "int", json!({})),
            spec("name", "string", json!({})),
            spec(
                "mode",
                "enum",
                json!({ "value": { "possible_values": [
                { "name": "random", "help": null }, { "name": "sorted", "help": null },
            ] } }),
            ),
            spec("tag", "string", json!({ "value": { "repeatable": true } })),
            spec(
                "pair",
                "string",
                json!({ "value": { "min_values": 2, "max_values": 2 } }),
            ),
            spec("many", "string", json!({ "value": { "max_values": null } })),
            spec(
                "many_each",
                "string",
                json!({ "value": { "max_values": null, "repeatable": true } }),
            ),
            spec(
                "ids",
                "int",
                json!({ "value": { "max_values": null, "delimiter": "," } }),
            ),
            spec(
                "inputs",
                "string",
                json!({ "ui": { "role": "input_list" } }),
            ),
            spec(
                "engine",
                "path",
                json!({ "value": { "repeatable": true }, "ui": { "role": "engine_executable" } }),
            ),
            spec(
                "usi_option",
                "string",
                json!({ "value": { "repeatable": true }, "ui": { "role": "usi_option" } }),
            ),
            spec(
                "engine_usi_option",
                "string",
                json!({ "value": { "repeatable": true }, "ui": { "role": "indexed_usi_option" } }),
            ),
            spec(
                "engine_book",
                "string",
                json!({ "value": { "repeatable": true }, "ui": { "role": "indexed_path" } }),
            ),
            spec(
                "delete_input",
                "flag",
                json!({ "ui": { "gui": "blocked", "dangers": ["deletes_input"] } }),
            ),
            spec(
                "job_status_file",
                "path",
                json!({ "ui": { "gui": "internal" } }),
            ),
            spec("onnx", "path", json!({ "available": false })),
            spec("future", "tensor", json!({})),
            spec(
                "ids_each",
                "int",
                json!({ "value": { "max_values": null, "delimiter": ",", "repeatable": true } }),
            ),
            spec(
                "out_file",
                "path",
                json!({ "ui": { "role": "output_file" } }),
            ),
            spec("book", "string", json!({ "ui": { "role": "input_file" } })),
            spec("plain_path", "path", json!({})),
            spec(
                "engine_extra",
                "string",
                json!({ "ui": { "role": "engine_args" } }),
            ),
            spec(
                "no_memory_check",
                "flag",
                json!({ "ui": { "dangers": ["skips_memory_check"] } }),
            ),
            spec("describe_json", "flag", json!({})),
            spec(
                "output",
                "string",
                json!({ "long": null, "positional": true, "index": 2 }),
            ),
            spec(
                "input",
                "string",
                json!({ "long": null, "positional": true, "index": 1 }),
            ),
            spec(
                "extra",
                "string",
                json!({ "long": null, "positional": true, "index": 3,
                "value": { "max_values": null } }),
            ),
        ])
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
        match id {
            "bundled" => Ok(abs("rshogi-usi")),
            "reg-1" => Ok(abs("a.exe")),
            "relative" => Ok("engines/a.exe".to_owned()),
            _ => Err(format!("no engine {id}")),
        }
    }

    fn build(values: Value) -> Result<Vec<String>, (String, Reason)> {
        let values = values.as_object().unwrap().clone();
        build_argv(&sample(), &values, &engine)
            .map(|built| built.assemble(&[]))
            .map_err(|error| (error.arg, error.reason))
    }

    fn ok(values: Value) -> Vec<String> {
        build(values).unwrap()
    }

    fn err(values: Value) -> (String, Reason) {
        build(values).unwrap_err()
    }

    #[test]
    fn absent_keys_produce_nothing() {
        assert!(ok(json!({})).is_empty());
    }

    #[test]
    fn flag_appears_only_when_true() {
        assert_eq!(
            ok(json!({ "force": true, "verbose": true })),
            ["--force", "-v"]
        );
        assert!(ok(json!({ "force": false })).is_empty());
        assert_eq!(
            err(json!({ "force": "true" })),
            ("force".into(), Reason::WrongType)
        );
    }

    #[test]
    fn bool_is_always_written_with_its_value() {
        assert_eq!(
            ok(json!({ "native": false, "strict": true })),
            ["--native=false", "--strict=true"]
        );
        assert_eq!(ok(json!({ "native": true })), ["--native=true"]);
        assert_eq!(
            err(json!({ "strict": "false" })),
            ("strict".into(), Reason::WrongType)
        );
    }

    #[test]
    fn single_value_is_one_word_so_dashes_survive() {
        assert_eq!(
            ok(json!({ "seed": "-5", "name": "--weird value" })),
            ["--seed=-5", "--name=--weird value"]
        );
        assert_eq!(
            err(json!({ "seed": ["1"] })),
            ("seed".into(), Reason::WrongType)
        );
        assert_eq!(
            err(json!({ "seed": 5 })),
            ("seed".into(), Reason::WrongType)
        );
    }

    #[test]
    fn explicit_default_is_still_passed_in_declared_order() {
        assert_eq!(
            ok(json!({ "name": "x", "seed": "0" })),
            ["--seed=0", "--name=x"]
        );
    }

    #[test]
    fn repeatable_repeats_in_order() {
        assert_eq!(
            ok(json!({ "tag": ["b", "-a", "c"] })),
            ["--tag=b", "--tag=-a", "--tag=c"]
        );
        assert_eq!(ok(json!({ "tag": "solo" })), ["--tag=solo"]);
    }

    #[test]
    fn multiple_values_follow_the_option_once() {
        assert_eq!(ok(json!({ "pair": ["a", "b"] })), ["--pair", "a", "b"]);
        assert_eq!(
            ok(json!({ "many": ["a", "b", "c"] })),
            ["--many", "a", "b", "c"]
        );
        assert_eq!(
            err(json!({ "pair": ["a"] })),
            ("pair".into(), Reason::ValueCount)
        );
        assert_eq!(
            err(json!({ "pair": ["a", "b", "c"] })),
            ("pair".into(), Reason::ValueCount)
        );
    }

    #[test]
    fn dash_values_fall_back_to_repeating_only_when_allowed() {
        assert_eq!(
            ok(json!({ "many_each": ["a", "b"] })),
            ["--many-each=a", "--many-each=b"]
        );
        assert_eq!(
            ok(json!({ "many_each": ["a", "-b"] })),
            ["--many-each=a", "--many-each=-b"]
        );
        assert_eq!(
            err(json!({ "many": ["a", "-b"] })),
            ("many".into(), Reason::DashValue)
        );
    }

    #[test]
    fn delimiter_joins_into_one_word() {
        assert_eq!(ok(json!({ "ids": ["0", "1", "-2"] })), ["--ids=0,1,-2"]);
        assert_eq!(ok(json!({ "ids": "0,1" })), ["--ids=0,1"]);
        assert_eq!(
            err(json!({ "ids": ["0,1", "2"] })),
            ("ids".into(), Reason::ContainsDelimiter)
        );
    }

    #[test]
    fn input_list_passes_text_as_is_and_joins_arrays_with_commas() {
        let (a, b, glob) = (abs("a.psv"), abs("b.psv"), abs("*.psv"));
        assert_eq!(
            ok(json!({ "inputs": format!("{a},{glob}") })),
            [format!("--inputs={a},{glob}")]
        );
        assert_eq!(
            ok(json!({ "inputs": [a, b] })),
            [format!("--inputs={a},{b}")]
        );
        assert_eq!(
            err(json!({ "inputs": [format!("{a},{b}"), abs("c.psv")] })),
            ("inputs".into(), Reason::ContainsDelimiter)
        );
    }

    #[test]
    fn positionals_go_last_after_a_double_dash_in_index_order() {
        assert_eq!(
            ok(json!({ "output": "-out", "extra": ["x", "-y"], "input": "in", "force": true })),
            ["--force", "--", "in", "-out", "x", "-y"]
        );
        assert_eq!(
            err(json!({ "input": ["a", "b"] })),
            ("input".into(), Reason::WrongType)
        );
    }

    #[test]
    fn extra_arguments_are_inserted_before_the_double_dash() {
        let values = json!({ "input": "in", "seed": "1" });
        let built = build_argv(&sample(), values.as_object().unwrap(), &engine).unwrap();
        assert_eq!(
            built.assemble(&["--validate-only".to_owned()]),
            ["--seed=1", "--validate-only", "--", "in"]
        );
    }

    #[test]
    fn empty_values_are_errors() {
        for values in [
            json!({ "name": "" }),
            json!({ "tag": [] }),
            json!({ "tag": ["a", ""] }),
            json!({ "input": "" }),
        ] {
            assert_eq!(err(values.clone()).1, Reason::EmptyValue, "{values}");
        }
    }

    #[test]
    fn refuses_ids_the_screen_must_not_set() {
        assert_eq!(
            err(json!({ "nope": "1" })),
            ("nope".into(), Reason::UnknownArg)
        );
        assert_eq!(
            err(json!({ "delete_input": true })),
            ("delete_input".into(), Reason::NotAllowed)
        );
        assert_eq!(
            err(json!({ "job_status_file": "/tmp/x" })),
            ("job_status_file".into(), Reason::NotAllowed)
        );
        assert_eq!(
            err(json!({ "future": "1" })),
            ("future".into(), Reason::NotAllowed)
        );
        assert_eq!(
            err(json!({ "onnx": "/m.onnx" })),
            ("onnx".into(), Reason::Unavailable)
        );
    }

    #[test]
    fn refuses_dangerous_arguments_even_when_the_definition_allows_them() {
        for values in [
            json!({ "engine_extra": "--anything" }),
            json!({ "no_memory_check": true }),
            json!({ "describe_json": true }),
        ] {
            assert_eq!(err(values.clone()).1, Reason::NotAllowed, "{values}");
        }
    }

    #[test]
    fn path_values_must_be_absolute() {
        let (out, book, plain) = (abs("out.psv"), abs("book.db"), abs("x"));
        assert_eq!(
            ok(json!({ "out_file": out, "book": book, "plain_path": plain })),
            [
                format!("--out-file={out}"),
                format!("--book={book}"),
                format!("--plain-path={plain}")
            ]
        );
        for values in [
            json!({ "out_file": "../../../store.json" }),
            json!({ "out_file": "out.psv" }),
            json!({ "book": "book.db" }),
            json!({ "plain_path": "./x" }),
            json!({ "inputs": format!("{},b.psv", abs("a.psv")) }),
            json!({ "inputs": [abs("a.psv"), "sub/*.psv"] }),
        ] {
            assert_eq!(err(values.clone()).1, Reason::NotAbsolute, "{values}");
        }
        // USI オプションの値はエンジンが読むだけなので、形を問わない。
        assert_eq!(
            ok(json!({ "usi_option": ["BookFile=book.db"] })),
            ["--usi-option=BookFile=book.db"]
        );
    }

    #[test]
    fn collects_the_paths_and_input_roots_it_passed() {
        let (a, glob, out) = (abs("a.psv"), abs("*.psv"), abs("out.psv"));
        let values = json!({
            "inputs": format!("{a},{glob}"), "out_file": out, "book": a,
            "usi_option": ["EvalFile=x.nnue"], "engine_usi_option": ["0:EvalFile=y.nnue"],
            "engine_book": [format!("1:{a}")],
        });
        let built = build_argv(&sample(), values.as_object().unwrap(), &engine).unwrap();
        let root = Path::new(&a).parent().unwrap().display().to_string();
        assert_eq!(built.input_roots, [a.clone(), root, a.clone()]);
        for path in [a.as_str(), glob.as_str(), out.as_str(), "x.nnue", "y.nnue"] {
            assert!(built.paths.iter().any(|known| known == path), "{path}");
        }
    }

    #[test]
    fn repeatable_wins_over_a_delimiter() {
        assert_eq!(
            ok(json!({ "ids_each": ["0", "1,2", "-3"] })),
            ["--ids-each=0", "--ids-each=1,2", "--ids-each=-3"]
        );
    }

    #[test]
    fn enum_accepts_only_listed_values() {
        assert_eq!(ok(json!({ "mode": "sorted" })), ["--mode=sorted"]);
        assert_eq!(
            err(json!({ "mode": "shuffled" })),
            ("mode".into(), Reason::NotAPossibleValue)
        );
    }

    #[test]
    fn engine_references_resolve_to_paths_and_plain_paths_are_refused() {
        let values = json!({ "engine": ["engine:bundled", "engine:reg-1", "engine:bundled"] });
        let built = build_argv(&sample(), values.as_object().unwrap(), &engine).unwrap();
        assert_eq!(
            built.leading,
            [
                format!("--engine={}", abs("rshogi-usi")),
                format!("--engine={}", abs("a.exe")),
                format!("--engine={}", abs("rshogi-usi")),
            ]
        );
        assert_eq!(built.engine_ids, ["bundled", "reg-1"]);

        for value in ["/usr/bin/engine", "engine:", "bundled"] {
            assert_eq!(
                err(json!({ "engine": [value] })),
                ("engine".into(), Reason::InvalidEngineReference),
                "{value}"
            );
        }
        for value in ["engine:gone", "engine:relative"] {
            assert_eq!(
                err(json!({ "engine": [value] })),
                ("engine".into(), Reason::EngineUnresolved),
                "{value}"
            );
        }
    }

    #[test]
    fn usi_options_split_at_the_first_separator_and_refuse_line_breaks() {
        assert_eq!(
            ok(json!({
                "usi_option": ["EvalFile=C:\\nn\\a=b.nnue", "Threads=4"],
                "engine_usi_option": ["0:EvalFile=C:\\nn\\x.nnue", "1:BookFile="],
                "engine_book": [format!("0:{}", abs("book.db"))],
            })),
            [
                "--usi-option=EvalFile=C:\\nn\\a=b.nnue",
                "--usi-option=Threads=4",
                "--engine-usi-option=0:EvalFile=C:\\nn\\x.nnue",
                "--engine-usi-option=1:BookFile=",
                &format!("--engine-book=0:{}", abs("book.db")),
            ]
        );
        for (values, reason) in [
            (
                json!({ "usi_option": ["Threads=4\nquit"] }),
                Reason::InvalidUsiOption,
            ),
            (
                json!({ "usi_option": ["Threads=4\r"] }),
                Reason::InvalidUsiOption,
            ),
            (
                json!({ "usi_option": ["Threads"] }),
                Reason::InvalidUsiOption,
            ),
            (json!({ "usi_option": ["=4"] }), Reason::InvalidUsiOption),
            (
                json!({ "usi_option": ["A=\u{0}"] }),
                Reason::InvalidCharacter,
            ),
            (
                json!({ "engine_usi_option": ["Threads=4"] }),
                Reason::InvalidIndexedValue,
            ),
            (
                json!({ "engine_usi_option": ["x:Threads=4"] }),
                Reason::InvalidIndexedValue,
            ),
            (
                json!({ "engine_usi_option": ["0:Threads"] }),
                Reason::InvalidUsiOption,
            ),
            (
                json!({ "engine_usi_option": ["0:A=1\nB=2"] }),
                Reason::InvalidUsiOption,
            ),
            (
                json!({ "engine_book": ["book.db"] }),
                Reason::InvalidIndexedValue,
            ),
            (
                json!({ "engine_book": ["0:books/book.db"] }),
                Reason::NotAbsolute,
            ),
        ] {
            assert_eq!(err(values.clone()).1, reason, "{values}");
        }
    }

    #[test]
    fn subcommands_place_their_options_after_their_name() {
        let describe: Describe = serde_json::from_value(json!({
            "schema": 1, "tool": "t",
            "command": {
                "name": "t", "subcommand_required": true,
                "args": [spec("verbose", "flag", json!({}))],
                "subcommands": [{
                    "name": "master", "subcommand_required": true, "args": [],
                    "subcommands": [{
                        "name": "export", "subcommands": [],
                        "args": [
                            spec("out", "string", json!({})),
                            spec("file", "string", json!({ "long": null, "positional": true, "index": 1 })),
                        ],
                    }],
                }],
            },
        }))
        .unwrap();
        let build = |values: Value| {
            build_argv(&describe, values.as_object().unwrap(), &engine)
                .map(|built| built.assemble(&["--validate-only".to_owned()]))
                .map_err(|error| error.reason)
        };
        assert_eq!(
            build(json!({
                "$subcommand": ["master", "export"], "out": "o", "verbose": true, "file": "f",
            }))
            .unwrap(),
            [
                "--verbose",
                "--validate-only",
                "master",
                "export",
                "--out=o",
                "--",
                "f"
            ]
        );
        assert_eq!(build(json!({})).unwrap_err(), Reason::MissingSubcommand);
        assert_eq!(
            build(json!({ "$subcommand": ["master"] })).unwrap_err(),
            Reason::MissingSubcommand
        );
        assert_eq!(
            build(json!({ "$subcommand": ["nope"] })).unwrap_err(),
            Reason::UnknownSubcommand
        );
        assert_eq!(
            build(json!({ "$subcommand": "master" })).unwrap_err(),
            Reason::WrongType
        );
        assert_eq!(
            build(json!({ "$subcommand": ["master", "export"], "nope": "1" })).unwrap_err(),
            Reason::UnknownArg
        );
    }
}
