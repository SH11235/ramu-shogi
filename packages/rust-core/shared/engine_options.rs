//! 内蔵エンジンの setoption の名前と値の解釈。Desktop (Tauri) と Wasm の両方が `#[path]` で読み込む。

use rshogi_core::eval::MaterialLevel;
use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EngineOption {
    HashMb(usize),
    Threads(usize),
    MultiPv(usize),
    NetworkDelay(i64),
    NetworkDelay2(i64),
    MinimumThinkingTime(i64),
    SlowMover(i32),
    UsiPonder(bool),
    StochasticPonder(bool),
    SkillLevel(i32),
    UciLimitStrength(bool),
    UciElo(i32),
    MaxMovesToDraw(i32),
    FvScale(i32),
    MaterialLevel(MaterialLevel),
}

/// 知らない名前は `Ok(None)` を返す (USI の慣例どおり無視する)。
///
/// Err にしないのは、Wasm の呼び出し側が設定を覚えておき、Worker を作り直すたびに送り直すため。
/// 知らない名前が 1 つ混ざるだけで、作り直しのたびに初期化が失敗してしまう。
pub(crate) fn parse_engine_option(
    name: &str,
    value: &Value,
) -> Result<Option<EngineOption>, String> {
    let option = match name {
        "USI_Hash" | "Hash" => EngineOption::HashMb(expect_usize(name, value)?.max(1)),
        "Threads" => EngineOption::Threads(expect_usize(name, value)?.max(1)),
        "MultiPV" => EngineOption::MultiPv(expect_usize(name, value)?.max(1)),
        // 時間の計算は持ち時間との和や差を取り、極端な値では桁あふれするので、rshogi の USI エンジンが宣言する範囲に抑える
        "NetworkDelay" => EngineOption::NetworkDelay(expect_i64(name, value)?.clamp(0, 10_000)),
        "NetworkDelay2" => EngineOption::NetworkDelay2(expect_i64(name, value)?.clamp(0, 10_000)),
        "MinimumThinkingTime" => {
            EngineOption::MinimumThinkingTime(expect_i64(name, value)?.clamp(0, 100_000))
        }
        "SlowMover" => EngineOption::SlowMover(expect_i32(name, value)?.clamp(1, 1_000)),
        "USI_Ponder" => EngineOption::UsiPonder(expect_bool(name, value)?),
        "Stochastic_Ponder" => EngineOption::StochasticPonder(expect_bool(name, value)?),
        "Skill Level" => EngineOption::SkillLevel(expect_i32(name, value)?.clamp(0, 20)),
        "UCI_LimitStrength" => EngineOption::UciLimitStrength(expect_bool(name, value)?),
        "UCI_Elo" => EngineOption::UciElo(expect_i32(name, value)?),
        "MaxMovesToDraw" => EngineOption::MaxMovesToDraw(expect_i32(name, value)?),
        "FV_SCALE" => {
            let scale = expect_i32(name, value)?;
            if !(1..=100).contains(&scale) {
                return Err(format!("FV_SCALE must be between 1 and 100, got {scale}"));
            }
            EngineOption::FvScale(scale)
        }
        "MaterialLevel" => {
            let level = expect_i64(name, value)?;
            let level = u8::try_from(level)
                .ok()
                .and_then(MaterialLevel::from_value)
                .ok_or_else(|| format!("Invalid MaterialLevel value {level}"))?;
            EngineOption::MaterialLevel(level)
        }
        _ => return Ok(None),
    };
    Ok(Some(option))
}

fn as_i64(value: &Value) -> Option<i64> {
    match value {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => s.parse().ok(),
        _ => None,
    }
}

fn expect_i64(name: &str, value: &Value) -> Result<i64, String> {
    as_i64(value).ok_or_else(|| format!("{name} expects an integer, got {value}"))
}

fn expect_i32(name: &str, value: &Value) -> Result<i32, String> {
    let v = expect_i64(name, value)?;
    i32::try_from(v).map_err(|_| format!("{name} is out of range: {v}"))
}

fn expect_usize(name: &str, value: &Value) -> Result<usize, String> {
    let v = expect_i64(name, value)?;
    usize::try_from(v).map_err(|_| format!("{name} must not be negative, got {v}"))
}

fn expect_bool(name: &str, value: &Value) -> Result<bool, String> {
    match value {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_i64().map(|v| v != 0),
        Value::String(s) => s.parse().ok(),
        _ => None,
    }
    .ok_or_else(|| format!("{name} expects a boolean, got {value}"))
}

/// 解釈した結果。Desktop と Wasm のテストが同じ表 (`parity_cases`) で、両方の結果がこれに一致することを確かめる。
#[cfg(test)]
#[derive(Debug)]
pub(crate) enum Expected {
    Applied(EngineOption),
    Ignored,
    Rejected,
}

/// 評価関数の設定 (FV_SCALE・MaterialLevel) はプロセス全体の状態を書き換えるので、使う側のテストは終わりに元へ戻す。
#[cfg(test)]
pub(crate) fn parity_cases() -> Vec<(&'static str, Value, Expected)> {
    use EngineOption::*;
    use Expected::*;
    use serde_json::json;

    vec![
        ("USI_Hash", json!(2), Applied(HashMb(2))),
        ("USI_Hash", json!(0), Applied(HashMb(1))),
        ("Hash", json!("3"), Applied(HashMb(3))),
        ("Threads", json!(2), Applied(Threads(2))),
        ("MultiPV", json!("4"), Applied(MultiPv(4))),
        ("NetworkDelay", json!(150), Applied(NetworkDelay(150))),
        ("NetworkDelay2", json!("1200"), Applied(NetworkDelay2(1200))),
        (
            "MinimumThinkingTime",
            json!(1500),
            Applied(MinimumThinkingTime(1500)),
        ),
        ("SlowMover", json!(80), Applied(SlowMover(80))),
        ("USI_Ponder", json!(true), Applied(UsiPonder(true))),
        (
            "Stochastic_Ponder",
            json!(1),
            Applied(StochasticPonder(true)),
        ),
        ("Skill Level", json!(30), Applied(SkillLevel(20))),
        (
            "UCI_LimitStrength",
            json!("true"),
            Applied(UciLimitStrength(true)),
        ),
        ("UCI_Elo", json!(1800), Applied(UciElo(1800))),
        ("MaxMovesToDraw", json!(256), Applied(MaxMovesToDraw(256))),
        ("FV_SCALE", json!(24), Applied(FvScale(24))),
        (
            "MaterialLevel",
            json!("1"),
            Applied(MaterialLevel(rshogi_core::eval::MaterialLevel::Lv1)),
        ),
        ("NoSuchOption", json!("x"), Ignored),
        ("NoSuchOption", Value::Null, Ignored),
        ("usi_hash", json!(16), Ignored),
        ("USI_Hash", json!("big"), Rejected),
        ("MultiPV", json!(1.5), Rejected),
        ("USI_Ponder", json!("maybe"), Rejected),
        ("Threads", Value::Null, Rejected),
        ("FV_SCALE", json!(0), Rejected),
        ("FV_SCALE", json!("strong"), Rejected),
        ("MaterialLevel", json!(5), Rejected),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn parse(name: &str, value: Value) -> Result<Option<EngineOption>, String> {
        parse_engine_option(name, &value)
    }

    #[test]
    fn unknown_names_are_ignored_whatever_the_value() {
        assert_eq!(parse("NoSuchOption", json!("x")), Ok(None));
        assert_eq!(parse("NoSuchOption", json!(3)), Ok(None));
        assert_eq!(parse("NoSuchOption", Value::Null), Ok(None));
        assert_eq!(parse("usi_hash", json!(16)), Ok(None));
    }

    #[test]
    fn hash_accepts_both_names_and_keeps_at_least_one_mb() {
        assert_eq!(
            parse("USI_Hash", json!(128)),
            Ok(Some(EngineOption::HashMb(128)))
        );
        assert_eq!(
            parse("Hash", json!("64")),
            Ok(Some(EngineOption::HashMb(64)))
        );
        assert_eq!(
            parse("USI_Hash", json!(0)),
            Ok(Some(EngineOption::HashMb(1)))
        );
    }

    #[test]
    fn numbers_may_come_as_strings() {
        assert_eq!(
            parse("MultiPV", json!("3")),
            Ok(Some(EngineOption::MultiPv(3)))
        );
        assert_eq!(
            parse("Threads", json!(4)),
            Ok(Some(EngineOption::Threads(4)))
        );
        assert_eq!(
            parse("NetworkDelay", json!("5")),
            Ok(Some(EngineOption::NetworkDelay(5)))
        );
        assert_eq!(
            parse("SlowMover", json!(90)),
            Ok(Some(EngineOption::SlowMover(90)))
        );
    }

    #[test]
    fn time_options_are_clamped_to_the_usi_range() {
        let cases = [
            ("NetworkDelay", json!(-5), EngineOption::NetworkDelay(0)),
            (
                "NetworkDelay2",
                json!(i64::MAX),
                EngineOption::NetworkDelay2(10_000),
            ),
            (
                "MinimumThinkingTime",
                json!(i64::MIN),
                EngineOption::MinimumThinkingTime(0),
            ),
            ("SlowMover", json!(0), EngineOption::SlowMover(1)),
            ("SlowMover", json!(i32::MAX), EngineOption::SlowMover(1_000)),
        ];
        for (name, value, expected) in cases {
            assert_eq!(parse(name, value), Ok(Some(expected)), "{name}");
        }
    }

    #[test]
    fn counts_have_a_floor_of_one() {
        assert_eq!(
            parse("MultiPV", json!(0)),
            Ok(Some(EngineOption::MultiPv(1)))
        );
        assert_eq!(
            parse("Threads", json!(0)),
            Ok(Some(EngineOption::Threads(1)))
        );
    }

    #[test]
    fn skill_level_is_clamped_to_the_usi_range() {
        assert_eq!(
            parse("Skill Level", json!(25)),
            Ok(Some(EngineOption::SkillLevel(20)))
        );
        assert_eq!(
            parse("Skill Level", json!(-1)),
            Ok(Some(EngineOption::SkillLevel(0)))
        );
    }

    #[test]
    fn booleans_accept_numbers_and_strings() {
        assert_eq!(
            parse("USI_Ponder", json!(true)),
            Ok(Some(EngineOption::UsiPonder(true)))
        );
        assert_eq!(
            parse("USI_Ponder", json!(0)),
            Ok(Some(EngineOption::UsiPonder(false)))
        );
        assert_eq!(
            parse("UCI_LimitStrength", json!("true")),
            Ok(Some(EngineOption::UciLimitStrength(true)))
        );
    }

    #[test]
    fn evaluation_options_check_their_range() {
        assert_eq!(
            parse("FV_SCALE", json!(16)),
            Ok(Some(EngineOption::FvScale(16)))
        );
        assert!(parse("FV_SCALE", json!(0)).is_err());
        assert!(parse("FV_SCALE", json!(101)).is_err());
        assert_eq!(
            parse("MaterialLevel", json!(9)),
            Ok(Some(EngineOption::MaterialLevel(
                MaterialLevel::from_value(9).unwrap()
            )))
        );
        assert!(parse("MaterialLevel", json!(5)).is_err());
        assert!(parse("MaterialLevel", json!(-1)).is_err());
    }

    #[test]
    fn known_names_reject_values_they_cannot_read() {
        assert!(parse("USI_Hash", json!("big")).is_err());
        assert!(parse("USI_Hash", json!(-1)).is_err());
        assert!(parse("MultiPV", json!(1.5)).is_err());
        assert!(parse("USI_Ponder", json!("maybe")).is_err());
        assert!(parse("UCI_Elo", json!(i64::MAX)).is_err());
        assert!(parse("Threads", Value::Null).is_err());
    }
}
