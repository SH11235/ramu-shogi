use rshogi_core::search::AnalysisError;
use serde::Serialize;

/// コマンドが返すエラー。画面側が分岐に使うものはコード付きのオブジェクト、それ以外は文字列で渡る。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub(crate) enum CommandError {
    Coded { code: ErrorCode, message: String },
    Message(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ErrorCode {
    /// 読み込み中の評価関数を別の探索が使っていて、替えられない。
    EvaluatorInUse,
    /// 再開しようとした解析の状態が、もう残っていない。
    AnalysisSessionUnavailable,
}

impl CommandError {
    pub(crate) fn coded(code: ErrorCode, message: impl Into<String>) -> Self {
        Self::Coded {
            code,
            message: message.into(),
        }
    }

    #[cfg(test)]
    pub(crate) fn code(&self) -> Option<ErrorCode> {
        match self {
            Self::Coded { code, .. } => Some(*code),
            Self::Message(_) => None,
        }
    }

    pub(crate) fn message(&self) -> &str {
        match self {
            Self::Coded { message, .. } | Self::Message(message) => message,
        }
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.message())
    }
}

impl From<String> for CommandError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

impl From<&str> for CommandError {
    fn from(message: &str) -> Self {
        Self::Message(message.to_owned())
    }
}

// 上流の列挙に要素が増減したときに、ここでコンパイルが止まるよう網羅して書く。
impl From<AnalysisError> for CommandError {
    fn from(error: AnalysisError) -> Self {
        match error {
            AnalysisError::EvaluationChanged | AnalysisError::GenerationExhausted => {
                Self::coded(ErrorCode::AnalysisSessionUnavailable, error.to_string())
            }
            AnalysisError::InvalidOptions
            | AnalysisError::RunPending
            | AnalysisError::InvalidRun
            | AnalysisError::NoContinuation
            | AnalysisError::RunFailed => Self::Message(error.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coded_errors_serialize_with_code_and_plain_ones_as_text() {
        for (code, name) in [
            (ErrorCode::EvaluatorInUse, "evaluatorInUse"),
            (
                ErrorCode::AnalysisSessionUnavailable,
                "analysisSessionUnavailable",
            ),
        ] {
            assert_eq!(
                serde_json::to_value(CommandError::coded(code, "any text")).unwrap(),
                serde_json::json!({ "code": name, "message": "any text" })
            );
        }
        assert_eq!(
            serde_json::to_value(CommandError::from("plain")).unwrap(),
            serde_json::json!("plain")
        );
    }

    #[test]
    fn stale_analysis_errors_map_to_one_code() {
        for error in [
            AnalysisError::EvaluationChanged,
            AnalysisError::GenerationExhausted,
        ] {
            assert_eq!(
                CommandError::from(error).code(),
                Some(ErrorCode::AnalysisSessionUnavailable)
            );
        }
        assert_eq!(
            CommandError::from(AnalysisError::InvalidOptions).code(),
            None
        );
    }
}
