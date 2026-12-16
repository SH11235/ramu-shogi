//! ツールが `--describe-json` で出す引数定義のうち、argv の組み立てと安全の判断に使う部分。
//! 画面には元の JSON をそのまま渡すので、ここに無い鍵も失われない。

use serde::Deserialize;

pub const DESCRIBE_SCHEMA: u32 = 1;

#[derive(Debug, Clone, Deserialize)]
pub struct Describe {
    pub schema: u32,
    pub tool: String,
    #[serde(default)]
    pub build: Build,
    #[serde(default)]
    pub capabilities: Capabilities,
    pub command: CommandSpec,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Build {
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default)]
    pub features: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Capabilities {
    #[serde(default)]
    pub validate_only: bool,
    #[serde(default)]
    pub job_status_file: bool,
    #[serde(default)]
    pub job_stop_file: bool,
    #[serde(default)]
    pub resume: Resume,
}

impl Capabilities {
    pub fn runnable(&self) -> bool {
        self.validate_only && self.job_status_file && self.job_stop_file
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Resume {
    #[serde(default)]
    pub mode: ResumeMode,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResumeMode {
    #[default]
    None,
    Flag,
    Rerun,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct CommandSpec {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub about: Option<String>,
    #[serde(default)]
    pub args: Vec<ArgSpec>,
    #[serde(default)]
    pub subcommands: Vec<CommandSpec>,
    #[serde(default)]
    pub subcommand_required: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ArgSpec {
    pub id: String,
    #[serde(default)]
    pub long: Option<String>,
    #[serde(default)]
    pub short: Option<String>,
    #[serde(default)]
    pub positional: bool,
    #[serde(default)]
    pub index: Option<u32>,
    pub value: ValueSpec,
    /// 無ければ、使えるか分からないので使えない扱いにする。
    #[serde(default)]
    pub available: bool,
    #[serde(default)]
    pub ui: UiSpec,
}

fn one() -> u32 {
    1
}

#[derive(Debug, Clone, Deserialize)]
pub struct ValueSpec {
    #[serde(default)]
    pub kind: ValueKind,
    #[serde(default = "one")]
    pub min_values: u32,
    /// `None` は上限なし。
    #[serde(default)]
    pub max_values: Option<u32>,
    #[serde(default)]
    pub repeatable: bool,
    #[serde(default)]
    pub delimiter: Option<String>,
    #[serde(default)]
    pub possible_values: Vec<PossibleValue>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PossibleValue {
    pub name: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ValueKind {
    Flag,
    Bool,
    Int,
    Float,
    String,
    Path,
    Enum,
    #[default]
    #[serde(other)]
    Unknown,
}

/// 安全に関わる鍵 (`role`・`dangers`・`gui`) が無い定義は、知らない値と同じに扱う。無い鍵を許す側の
/// 既定値で埋めると、エンジンの参照や禁止の印を落とした定義が素通りする。
#[derive(Debug, Clone, Deserialize)]
pub struct UiSpec {
    #[serde(default)]
    pub role: Role,
    #[serde(default = "unknown_dangers")]
    pub dangers: Vec<Danger>,
    #[serde(default)]
    pub gui: Gui,
}

fn unknown_dangers() -> Vec<Danger> {
    vec![Danger::Unknown]
}

impl Default for UiSpec {
    fn default() -> Self {
        Self {
            role: Role::Unknown,
            dangers: unknown_dangers(),
            gui: Gui::Unknown,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Plain,
    InputFile,
    InputDir,
    InputPath,
    InputList,
    OutputFile,
    OutputDir,
    OutputPrefix,
    TempDir,
    EngineExecutable,
    EngineArgs,
    NnueFile,
    ProgressCoeffFile,
    StartposFile,
    ParamsFile,
    OnnxModel,
    UsiOption,
    IndexedUsiOption,
    IndexedPath,
    IndexedValue,
    #[default]
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Danger {
    DeletesInput,
    DeletesRecoveryData,
    OverwritesOutput,
    TruncatesOutput,
    RemovesLock,
    SkipsMemoryCheck,
    MemoryGrowsWithInput,
    LoadsAllIntoMemory,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Gui {
    Allowed,
    Blocked,
    Internal,
    #[default]
    #[serde(other)]
    Unknown,
}

/// 入力や復旧用のデータを消す・lock を外す・メモリの検査を外す操作。定義が許していても画面からは
/// 使わせない。
const REFUSED_DANGERS: [Danger; 4] = [
    Danger::DeletesInput,
    Danger::DeletesRecoveryData,
    Danger::RemovesLock,
    Danger::SkipsMemoryCheck,
];

/// アプリが自分で付ける引数の名前。定義が `internal` と書き忘れていても、画面からは受け取らない。
const INTERNAL_LONG_NAMES: [&str; 4] = [
    "describe-json",
    "validate-only",
    "job-status-file",
    "job-stop-file",
];

impl Describe {
    /// 残った lock を外す引数の `long`。`removes_lock` を持つ引数が定義全体でちょうど 1 つで、それが
    /// 最上位のコマンドの `flag` のときだけ返す。
    pub fn unlock_flag(&self) -> Option<&str> {
        fn removes_lock(arg: &ArgSpec) -> bool {
            arg.ui.dangers.contains(&Danger::RemovesLock)
        }
        fn count(command: &CommandSpec) -> usize {
            command.args.iter().filter(|arg| removes_lock(arg)).count()
                + command.subcommands.iter().map(count).sum::<usize>()
        }
        if count(&self.command) != 1 {
            return None;
        }
        self.command
            .args
            .iter()
            .find(|arg| removes_lock(arg))
            .filter(|arg| arg.value.kind == ValueKind::Flag && !arg.positional && arg.available)
            .and_then(|arg| arg.long.as_deref())
    }
}

impl ArgSpec {
    /// 知らない種類・役割・危険・扱いを持つ引数は、意味を取り違えないよう画面から使わせない。
    pub fn understood(&self) -> bool {
        self.value.kind != ValueKind::Unknown
            && self.ui.role != Role::Unknown
            && self.ui.gui != Gui::Unknown
            && !self.ui.dangers.contains(&Danger::Unknown)
    }

    /// 定義の `gui` に頼らない、最低限の禁止。
    pub fn refused_by_rule(&self) -> bool {
        self.ui.role == Role::EngineArgs
            || self
                .ui
                .dangers
                .iter()
                .any(|danger| REFUSED_DANGERS.contains(danger))
            || self
                .long
                .as_deref()
                .is_some_and(|long| INTERNAL_LONG_NAMES.contains(&long))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn unknown_or_missing_safety_values_disable_only_that_argument() {
        let describe: Describe = serde_json::from_value(json!({
            "schema": 1, "tool": "t", "future_key": true,
            "capabilities": { "validate_only": true, "job_status_file": true, "job_stop_file": true,
                "resume": { "mode": "later", "args": [] } },
            "command": { "name": "t", "args": [
                { "id": "a", "value": { "kind": "int" }, "ui": { "role": "plain", "unit": "parsecs", "dangers": [], "gui": "allowed" } },
                { "id": "b", "value": { "kind": "matrix" }, "ui": { "role": "plain", "dangers": [], "gui": "allowed" } },
                { "id": "c", "value": { "kind": "int" }, "ui": { "role": "hologram", "dangers": [], "gui": "allowed" } },
                { "id": "d", "value": { "kind": "int" }, "ui": { "role": "plain", "dangers": ["explodes"], "gui": "allowed" } },
                { "id": "e", "value": { "kind": "int" }, "ui": { "role": "plain", "dangers": [], "gui": "sometimes" } },
                { "id": "f", "value": { "kind": "int" } },
                { "id": "g", "value": { "kind": "int" }, "ui": { "dangers": [], "gui": "allowed" } },
                { "id": "h", "value": { "kind": "int" }, "ui": { "role": "plain", "gui": "allowed" } },
                { "id": "i", "value": { "kind": "int" }, "ui": { "role": "plain", "dangers": [] } },
                { "id": "j", "value": {}, "ui": { "role": "plain", "dangers": [], "gui": "allowed" } },
            ] },
        }))
        .unwrap();
        let understood: Vec<bool> = describe
            .command
            .args
            .iter()
            .map(ArgSpec::understood)
            .collect();
        assert_eq!(
            understood,
            [
                true, false, false, false, false, false, false, false, false, false
            ],
            "a missing safety key counts as an unknown value"
        );
        assert!(
            !describe.command.args[0].available,
            "missing means unusable"
        );
        assert_eq!(describe.capabilities.resume.mode, ResumeMode::Unknown);
        assert!(describe.capabilities.runnable());
    }

    fn with_args(args: serde_json::Value, subcommands: serde_json::Value) -> Describe {
        serde_json::from_value(json!({
            "schema": 1, "tool": "t",
            "command": { "name": "t", "args": args, "subcommands": subcommands },
        }))
        .unwrap()
    }

    fn unlock(long: &str, kind: &str) -> serde_json::Value {
        json!({ "id": long, "long": long, "available": true, "value": { "kind": kind },
            "ui": { "role": "plain", "dangers": ["removes_lock"], "gui": "blocked" } })
    }

    #[test]
    fn unlock_flag_is_the_only_lock_removing_flag_of_the_top_command() {
        let resume = json!({ "id": "resume", "long": "resume", "available": true,
            "value": { "kind": "flag" }, "ui": { "role": "plain", "dangers": [], "gui": "allowed" } });
        let one = with_args(json!([resume, unlock("force-unlock", "flag")]), json!([]));
        assert_eq!(one.unlock_flag(), Some("force-unlock"));
        let none = with_args(json!([resume]), json!([]));
        assert_eq!(none.unlock_flag(), None);
        let two = with_args(
            json!([unlock("force-unlock", "flag"), unlock("steal-lock", "flag")]),
            json!([]),
        );
        assert_eq!(two.unlock_flag(), None);
        let valued = with_args(json!([unlock("force-unlock", "string")]), json!([]));
        assert_eq!(valued.unlock_flag(), None);
        let nested = with_args(
            json!([unlock("force-unlock", "flag")]),
            json!([{ "name": "s", "args": [unlock("other", "flag")], "subcommands": [] }]),
        );
        assert_eq!(nested.unlock_flag(), None);
        let only_nested = with_args(
            json!([]),
            json!([{ "name": "s", "args": [unlock("other", "flag")], "subcommands": [] }]),
        );
        assert_eq!(only_nested.unlock_flag(), None);
    }
}
