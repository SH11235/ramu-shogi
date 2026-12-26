//! 失敗の符号。文には、局面・手・評価値・ファイルの中身を入れない。例外の文はログや送信に出ることがある。

use std::fmt;
use std::io;

use rshogi_book_file::error::Error;
use serde::Serialize;

/// 失敗の種類。
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Code {
    NotBook,
    Truncated,
    Unsorted,
    TooLittleMemory,
    MutualCheck,
    OutOfRange,
    TooLarge,
    BadRequest,
}

impl Code {
    fn message(self) -> &'static str {
        match self {
            Self::NotBook => "定跡ファイルとして読めない",
            Self::Truncated => "定跡ファイルが途中で切れている",
            Self::Unsorted => "定跡の局面が並んでいない",
            Self::TooLittleMemory => "メモリが足りない",
            Self::MutualCheck => "双方が王手をかけ続ける循環がある",
            Self::OutOfRange => "書き出す形式で表せない",
            Self::TooLarge => "扱える大きさを超えている",
            Self::BadRequest => "渡された値が正しくない",
        }
    }
}

/// 処理の失敗。
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Failure {
    /// 種類の分かっている失敗。
    Known {
        code: Code,
        /// 双方が王手をかけ続ける循環の中の 1 局面。
        position: Option<String>,
    },
    /// 渡された読み取り口・書き込み先・コールバックの中で起きた失敗。
    Thrown,
}

pub type Result<T> = std::result::Result<T, Failure>;

impl From<Code> for Failure {
    fn from(code: Code) -> Self {
        Self::Known {
            code,
            position: None,
        }
    }
}

pub const BAD_REQUEST: Failure = Failure::Known {
    code: Code::BadRequest,
    position: None,
};

impl Failure {
    pub fn to_json(&self) -> Option<String> {
        #[derive(Serialize)]
        struct Wire<'a> {
            code: Code,
            message: &'static str,
            #[serde(skip_serializing_if = "Option::is_none")]
            position: &'a Option<String>,
        }
        let Self::Known { code, position } = self else {
            return None;
        };
        let (code, message) = (*code, code.message());
        serde_json::to_string(&Wire {
            code,
            message,
            position,
        })
        .ok()
    }
}

/// 読み取り口・書き込み先が投げたことを、定跡の処理のエラーに載せて運ぶ印。
#[derive(Debug)]
pub struct Thrown;

impl fmt::Display for Thrown {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("読み書きに失敗した")
    }
}

impl std::error::Error for Thrown {}

impl From<Thrown> for io::Error {
    fn from(thrown: Thrown) -> Self {
        Self::other(thrown)
    }
}

impl From<Error> for Failure {
    fn from(error: Error) -> Self {
        let code = match error {
            Error::Io(error) => return error.into(),
            Error::MutualCheck { keys, .. } => {
                return Self::Known {
                    code: Code::MutualCheck,
                    position: keys.first().and_then(|key| key.sfen().ok()),
                };
            }
            // 止めるのは、進み具合のコールバックが投げたときだけ。
            Error::Cancelled => return Self::Thrown,
            Error::Format(_) | Error::NotPropagated(_) | Error::Index(_) => Code::NotBook,
            Error::Truncated(_) => Code::Truncated,
            Error::Unsorted | Error::NotCanonical(_) => Code::Unsorted,
            Error::TooLarge(_) => Code::TooLarge,
            Error::OutOfRange(_) => Code::OutOfRange,
            Error::OutOfMemory(_) => Code::TooLittleMemory,
        };
        code.into()
    }
}

impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self {
        if error.get_ref().is_some_and(|inner| inner.is::<Thrown>()) {
            return Self::Thrown;
        }
        match error.kind() {
            io::ErrorKind::UnexpectedEof => Code::Truncated,
            io::ErrorKind::OutOfMemory => Code::TooLittleMemory,
            _ => Code::NotBook,
        }
        .into()
    }
}
