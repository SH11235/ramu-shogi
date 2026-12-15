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
    #[serde(default = "yes")]
    pub available: bool,
    #[serde(default)]
    pub ui: UiSpec,
}

fn yes() -> bool {
    true
}

fn one() -> u32 {
    1
}

#[derive(Debug, Clone, Deserialize)]
pub struct ValueSpec {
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ValueKind {
    Flag,
    Bool,
    Int,
    Float,
    String,
    Path,
    Enum,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UiSpec {
    #[serde(default)]
    pub role: Role,
    #[serde(default)]
    pub dangers: Vec<Danger>,
    #[serde(default)]
    pub gui: Gui,
}

impl Default for UiSpec {
    fn default() -> Self {
        Self {
            role: Role::Plain,
            dangers: Vec::new(),
            gui: Gui::Allowed,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    #[default]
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
    #[default]
    Allowed,
    Blocked,
    Internal,
    #[serde(other)]
    Unknown,
}

impl ArgSpec {
    /// 知らない種類・役割・危険・扱いを持つ引数は、意味を取り違えないよう画面から使わせない。
    pub fn understood(&self) -> bool {
        self.value.kind != ValueKind::Unknown
            && self.ui.role != Role::Unknown
            && self.ui.gui != Gui::Unknown
            && !self.ui.dangers.contains(&Danger::Unknown)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn unknown_safety_values_disable_only_that_argument() {
        let describe: Describe = serde_json::from_value(json!({
            "schema": 1, "tool": "t", "future_key": true,
            "capabilities": { "validate_only": true, "job_status_file": true, "job_stop_file": true,
                "resume": { "mode": "later", "args": [] } },
            "command": { "name": "t", "args": [
                { "id": "a", "value": { "kind": "int" }, "ui": { "role": "plain", "unit": "parsecs" } },
                { "id": "b", "value": { "kind": "matrix" } },
                { "id": "c", "value": { "kind": "int" }, "ui": { "role": "hologram" } },
                { "id": "d", "value": { "kind": "int" }, "ui": { "dangers": ["explodes"] } },
                { "id": "e", "value": { "kind": "int" }, "ui": { "gui": "sometimes" } },
            ] },
        }))
        .unwrap();
        let understood: Vec<bool> = describe
            .command
            .args
            .iter()
            .map(ArgSpec::understood)
            .collect();
        assert_eq!(understood, [true, false, false, false, false]);
        assert_eq!(describe.capabilities.resume.mode, ResumeMode::Unknown);
        assert!(describe.capabilities.runnable());
    }
}
