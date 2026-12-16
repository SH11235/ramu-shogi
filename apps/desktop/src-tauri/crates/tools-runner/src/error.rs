//! アプリの command が画面へ返す失敗。画面はコードから表示言語の文を作る。

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ToolsErrorCode {
    ToolNotFound,
    /// 引数定義を取れない・形式が合わないなどで、このツールは実行できない。
    ToolUnavailable,
    /// `values` を引数に組み立てられない。`detail` は引数の id と理由の JSON。
    InvalidValues,
    /// 検証でエラーが出た。内容は `tools_validate` で得る。
    ValidationFailed,
    /// 検証そのものを実行できなかった (時間切れ・出力が読めない)。
    ValidationUnavailable,
    /// 上書きされる既存の出力が、確認済みの一覧に無い。`detail` はそのパス。
    OverwriteNotConfirmed,
    /// 動いているジョブと読み書きの先が重なる。`detail` はそのパス。
    OutputConflict,
    /// 出力先が指定されておらず、ツールが作業ディレクトリから決めた場所に書こうとしている (検証のときと
    /// 実行のときで別の場所になる)。`detail` はそのパス。
    OutputNotSpecified,
    /// 出力先がアプリのデータ置き場の中にある。`detail` はそのパス。
    OutputInAppData,
    NnueNotFound,
    /// 同梱の runner が無く、ジョブを起動できない。
    RunnerUnavailable,
    JobNotFound,
    /// 動いているジョブの記録は消せない。
    JobActive,
    /// 続きから実行するための、元と同じ実行ファイルが無い。
    ResumeUnavailable,
    /// ジョブに結び付かないパスは開けない。
    PathNotInJob,
    /// 動いているジョブを残したままでは閉じられない。
    JobsStillRunning,
    /// 動いているジョブの記録を読めず、何を使っているか分からない。`detail` はそのジョブの id。
    JobRecordUnreadable,
    /// 停止を頼めなかった。`detail` は理由か、頼めなかったジョブの id の JSON の配列。
    StopFailed,
    /// 対局の集計は、対局評価 (tournament) のジョブにしか出せない。
    NotAMatchJob,
    /// アプリを閉じている途中なので、新しいジョブを始められない。
    AppClosing,
    Io,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ToolsError {
    pub code: ToolsErrorCode,
    /// 開発者向けの英語の診断。
    pub message: String,
    /// 訳さずに文へ添える値。
    pub detail: Option<String>,
}

impl ToolsError {
    pub fn new(code: ToolsErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
        }
    }

    pub fn with_detail(code: ToolsErrorCode, message: &str, detail: impl Into<String>) -> Self {
        let detail = detail.into();
        Self {
            code,
            message: format!("{message}: {detail}"),
            detail: Some(detail),
        }
    }

    pub fn io(context: &str, error: impl std::fmt::Display) -> Self {
        Self::with_detail(ToolsErrorCode::Io, context, error.to_string())
    }
}

impl std::fmt::Display for ToolsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ToolsError {}
