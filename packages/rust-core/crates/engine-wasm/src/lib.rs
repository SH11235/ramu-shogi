#![cfg_attr(
    all(target_arch = "wasm32", feature = "wasm-threads"),
    feature(thread_local)
)]

use std::cell::RefCell;
use std::io::Cursor;

mod nnue_buffer;
#[path = "../../../shared/nnue_settings.rs"]
mod nnue_settings;
#[path = "../../../shared/yo_sfnn.rs"]
mod yo_sfnn;

use rshogi_core::eval::{MaterialLevel, disable_material, set_material_level};
use rshogi_core::mate::dfpn::{
    DfpnSolver, MateLimits, MateLine, MateLineKind, MateMode, MateProgress, MateResult,
    ShortestMode,
};
use rshogi_core::movegen::{MoveList, generate_legal_allowing_missing_kings};
use rshogi_core::nnue::{init_nnue_from_bytes, set_fv_scale_override};
use rshogi_core::position::{Position, SFEN_HIRATE};
use rshogi_core::search::{
    AnalysisBudget, AnalysisError, AnalysisRunHandle, AnalysisSession, LimitsType, Search,
    SearchInfo, SearchResult, SearchUpdate, SearchUpdateOptions, SkillOptions,
};
use rshogi_core::types::json::BoardStateJson;
use rshogi_core::types::{Color, Move, PieceType, Value};
use serde::{Deserialize, Serialize};
use serde_wasm_bindgen as swb;
use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;
use yo_sfnn::detect_format;

const DEFAULT_TT_SIZE_MB: usize = 64;
/// 評価値は `use-lazy-evaluate` で置換表から再利用するので、EvalHash は確保しない
const EVAL_HASH_SIZE_MB: usize = 0;
const DEFAULT_MATE_HASH_MB: usize = 64;
/// スレッド版の線形メモリは 2 GiB までで、探索の置換表や評価関数もそこに置くので、詰み探索の置換表はその半分まで
const MAX_MATE_HASH_MB: usize = 1024;

thread_local! {
    static NNUE_BUFFERS: RefCell<nnue_buffer::NnueBuffers> = RefCell::default();
    static ENGINE: RefCell<Option<EngineState>> = const { RefCell::new(None) };
    static EVENT_CALLBACK: RefCell<Option<js_sys::Function>> = const { RefCell::new(None) };
    static LAYER_STACKS_OPTIONS: RefCell<Option<nnue_settings::LayerStacksOptions>> = const { RefCell::new(None) };
}

#[cfg(all(target_arch = "wasm32", feature = "wasm-threads"))]
#[used]
#[thread_local]
static TLS_DUMMY: u8 = 0;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InitOptions {
    tt_size_mb: Option<usize>,
    multi_pv: Option<usize>,
    threads: Option<usize>,
    update_min_nodes: Option<u64>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsLimits {
    max_depth: Option<i32>,
    nodes: Option<u64>,
    btime_ms: Option<i64>,
    wtime_ms: Option<i64>,
    byoyomi_ms: Option<i64>,
    binc_ms: Option<i64>,
    winc_ms: Option<i64>,
    movetime_ms: Option<i64>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsSearchParams {
    limits: Option<JsLimits>,
    ponder: Option<bool>,
}

#[derive(Serialize)]
#[serde(tag = "type")]
enum EventPayload {
    #[serde(rename = "info")]
    Info {
        depth: Option<u32>,
        seldepth: Option<u32>,
        #[serde(rename = "scoreCp")]
        score_cp: Option<i32>,
        #[serde(rename = "scoreMate")]
        score_mate: Option<i32>,
        nodes: Option<u64>,
        nps: Option<u64>,
        #[serde(rename = "timeMs")]
        time_ms: Option<u64>,
        multipv: Option<u32>,
        pv: Option<Vec<String>>,
        hashfull: Option<u32>,
        #[serde(rename = "currMove", skip_serializing_if = "Option::is_none")]
        curr_move: Option<String>,
        #[serde(rename = "currMoveNumber", skip_serializing_if = "Option::is_none")]
        curr_move_number: Option<u32>,
    },
    #[serde(rename = "bestmove")]
    BestMove {
        #[serde(rename = "move")]
        mv: String,
        ponder: Option<String>,
        pv: Option<Vec<String>>,
        #[serde(rename = "scoreCp")]
        score_cp: Option<i32>,
        #[serde(rename = "scoreMate")]
        score_mate: Option<i32>,
        depth: Option<u32>,
    },
    #[serde(rename = "error")]
    Error { message: String },
}

#[cfg(target_arch = "wasm32")]
fn install_panic_hook() {
    console_error_panic_hook::set_once();
}

#[cfg(not(target_arch = "wasm32"))]
fn install_panic_hook() {}

struct EngineState {
    search: Option<Search>,
    /// 継続解析のセッション。局面を替えても置換表・履歴を残すため、局面の読み込みや解放では壊さず、次の
    /// 解析の準備で `set_position` する。
    analysis: Option<AnalysisSession>,
    /// `analysis` が解放済み、または局面を読み直した（続きから読めない）。
    analysis_stale: bool,
    analysis_run: Option<AnalysisRunHandle>,
    /// 探索が panic で失敗したときに `Search` を作り直すための大きさとスレッド数。
    tt_size_mb: usize,
    threads: usize,
    position: Position,
    default_multi_pv: usize,
    /// 探索の途中経過（局面数・いま調べている手・MultiPV の本ごとの値）を出し始める、メインスレッドの局面数。
    /// 継続解析では 1 回の実行ごとに数え直す。
    update_min_nodes: u64,
    /// 詰み探索のソルバー (置換表を持ち回る)。置換表の大きさとモードが変わったら作り直す
    mate: Option<MateSolverState>,
}

struct MateSolverState {
    hash_mb: usize,
    mode: MateMode,
    solver: DfpnSolver,
}

impl EngineState {
    fn new(tt_size_mb: usize) -> Self {
        let mut position = Position::new();
        position.set_sfen(SFEN_HIRATE).unwrap();

        Self {
            search: Some(Search::new_with_eval_hash(tt_size_mb, EVAL_HASH_SIZE_MB)),
            analysis: None,
            analysis_stale: false,
            analysis_run: None,
            tt_size_mb,
            threads: 1,
            position,
            default_multi_pv: 1,
            update_min_nodes: SearchUpdateOptions::default().min_nodes,
            mate: None,
        }
    }
}

fn get_optional_i64(object: &JsValue, key: &str) -> Result<Option<i64>, JsValue> {
    let value = js_sys::Reflect::get(object, &JsValue::from_str(key))
        .map_err(|_| JsValue::from_str(&format!("failed to read property {key}")))?;
    if value.is_null() || value.is_undefined() {
        return Ok(None);
    }
    if let Some(raw) = value.as_f64() {
        if !raw.is_finite() {
            return Err(JsValue::from_str(&format!("{key} must be finite")));
        }
        if raw.fract() != 0.0 {
            return Err(JsValue::from_str(&format!("{key} must be an integer")));
        }
        if raw < i64::MIN as f64 || raw > i64::MAX as f64 {
            return Err(JsValue::from_str(&format!("{key} is out of range")));
        }
        return Ok(Some(raw as i64));
    }
    if let Some(text) = value.as_string() {
        let parsed = text
            .parse::<i64>()
            .map_err(|_| JsValue::from_str(&format!("{key} must be a number (got {text})")))?;
        return Ok(Some(parsed));
    }
    Err(JsValue::from_str(&format!("{key} must be a number")))
}

fn get_optional_usize(object: &JsValue, key: &str) -> Result<Option<usize>, JsValue> {
    get_optional_i64(object, key).map(|value| value.and_then(|v| (v >= 0).then_some(v as usize)))
}

fn get_optional_u64(object: &JsValue, key: &str) -> Result<Option<u64>, JsValue> {
    get_optional_i64(object, key).map(|value| value.and_then(|v| (v >= 0).then_some(v as u64)))
}

fn get_optional_i32(object: &JsValue, key: &str) -> Result<Option<i32>, JsValue> {
    let value = get_optional_i64(object, key)?;
    value
        .map(|v| i32::try_from(v).map_err(|_| JsValue::from_str(&format!("{key} is out of range"))))
        .transpose()
}

fn get_optional_bool(object: &JsValue, key: &str) -> Result<Option<bool>, JsValue> {
    let value = js_sys::Reflect::get(object, &JsValue::from_str(key))
        .map_err(|_| JsValue::from_str(&format!("failed to read property {key}")))?;
    if value.is_null() || value.is_undefined() {
        return Ok(None);
    }
    if let Some(v) = value.as_bool() {
        return Ok(Some(v));
    }
    if let Some(raw) = value.as_f64() {
        if !raw.is_finite() {
            return Err(JsValue::from_str(&format!("{key} must be finite")));
        }
        return Ok(Some(raw != 0.0));
    }
    if let Some(text) = value.as_string() {
        let parsed = text
            .parse::<bool>()
            .map_err(|_| JsValue::from_str(&format!("{key} must be a boolean (got {text})")))?;
        return Ok(Some(parsed));
    }
    Err(JsValue::from_str(&format!("{key} must be a boolean")))
}

fn parse_init_options(opts: Option<JsValue>) -> Result<InitOptions, JsValue> {
    let Some(opts) = opts else {
        return Ok(InitOptions::default());
    };
    if opts.is_null() || opts.is_undefined() {
        return Ok(InitOptions::default());
    }
    let _obj: js_sys::Object = opts
        .clone()
        .dyn_into()
        .map_err(|_| JsValue::from_str("init options must be an object"))?;

    Ok(InitOptions {
        tt_size_mb: get_optional_usize(&opts, "ttSizeMb")?,
        multi_pv: get_optional_usize(&opts, "multiPv")?,
        threads: get_optional_usize(&opts, "threads")?,
        update_min_nodes: get_optional_u64(&opts, "updateMinNodes")?,
    })
}

fn parse_limits(value: JsValue) -> Result<JsLimits, JsValue> {
    let _obj: js_sys::Object = value
        .clone()
        .dyn_into()
        .map_err(|_| JsValue::from_str("limits must be an object"))?;
    Ok(JsLimits {
        max_depth: get_optional_i32(&value, "maxDepth")?,
        nodes: get_optional_u64(&value, "nodes")?,
        btime_ms: get_optional_i64(&value, "btimeMs")?,
        wtime_ms: get_optional_i64(&value, "wtimeMs")?,
        byoyomi_ms: get_optional_i64(&value, "byoyomiMs")?,
        binc_ms: get_optional_i64(&value, "bincMs")?,
        winc_ms: get_optional_i64(&value, "wincMs")?,
        movetime_ms: get_optional_i64(&value, "movetimeMs")?,
    })
}

fn parse_search_params(params: Option<JsValue>) -> Result<JsSearchParams, JsValue> {
    let Some(params) = params else {
        return Ok(JsSearchParams::default());
    };
    if params.is_null() || params.is_undefined() {
        return Ok(JsSearchParams::default());
    }
    let _obj: js_sys::Object = params
        .clone()
        .dyn_into()
        .map_err(|_| JsValue::from_str("search params must be an object"))?;

    let limits = js_sys::Reflect::get(&params, &JsValue::from_str("limits"))
        .map_err(|_| JsValue::from_str("failed to read property limits"))?;
    let parsed_limits = if limits.is_null() || limits.is_undefined() {
        None
    } else {
        Some(parse_limits(limits)?)
    };

    Ok(JsSearchParams {
        limits: parsed_limits,
        ponder: get_optional_bool(&params, "ponder")?,
    })
}

fn parse_moves(value: Option<JsValue>) -> Result<Vec<String>, JsValue> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    if value.is_null() || value.is_undefined() {
        return Ok(Vec::new());
    }
    let array: js_sys::Array = value
        .dyn_into()
        .map_err(|_| JsValue::from_str("moves must be an array"))?;
    let mut moves = Vec::with_capacity(array.length() as usize);
    for mv in array.iter() {
        let mv = mv
            .as_string()
            .ok_or_else(|| JsValue::from_str("moves must be an array of strings"))?;
        moves.push(mv);
    }
    Ok(moves)
}

fn parse_set_option_value(value: Option<JsValue>) -> Result<serde_json::Value, JsValue> {
    let Some(value) = value else {
        return Ok(serde_json::Value::Null);
    };
    if value.is_null() || value.is_undefined() {
        return Ok(serde_json::Value::Null);
    }
    if let Some(v) = value.as_bool() {
        return Ok(serde_json::Value::Bool(v));
    }
    if let Some(v) = value.as_string() {
        return Ok(serde_json::Value::String(v));
    }
    if let Some(raw) = value.as_f64() {
        if !raw.is_finite() {
            return Err(JsValue::from_str("setOption value must be finite"));
        }
        if raw.fract() == 0.0 && raw >= i64::MIN as f64 && raw <= i64::MAX as f64 {
            return Ok(serde_json::Value::Number((raw as i64).into()));
        }
        let num = serde_json::Number::from_f64(raw)
            .ok_or_else(|| JsValue::from_str("setOption value is not a valid JSON number"))?;
        return Ok(serde_json::Value::Number(num));
    }
    Err(JsValue::from_str(
        "setOption value must be string/number/boolean",
    ))
}

/// パス権設定
#[derive(Debug, Clone, Copy, Deserialize)]
struct PassRightsInput {
    sente: u8,
    gote: u8,
}

fn build_position(
    sfen: &str,
    moves: &[String],
    pass_rights: Option<PassRightsInput>,
) -> Result<Position, JsValue> {
    let mut position = Position::new();
    if sfen.trim() == "startpos" {
        position
            .set_sfen(SFEN_HIRATE)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
    } else {
        position
            .set_sfen(sfen)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
    }

    // パス権を有効化（movesを適用する前に設定）
    if let Some(pr) = pass_rights {
        position.enable_pass_rights(pr.sente, pr.gote);
    }
    // 詰将棋の攻め方など玉の無い側がある局面では、set_sfen が既定の升への利きを王手として残す
    position.clear_checkers_without_king();

    for mv in moves {
        apply_move_to_position(&mut position, mv)?;
    }

    Ok(position)
}

/// 通常の探索は両方の玉がある局面だけを扱う (玉の無い側の既定の升を玉とみなした指し手で panic する)。
/// 詰将棋など玉の無い側がある局面は `solve_mate` で解く。
fn ensure_searchable(position: &Position) -> Result<(), JsValue> {
    let has_king = |color| !position.pieces(color, PieceType::King).is_empty();
    if has_king(Color::Black) && has_king(Color::White) {
        Ok(())
    } else {
        Err(JsValue::from_str(
            "cannot search a position without both kings",
        ))
    }
}

fn apply_move_to_position(position: &mut Position, mv: &str) -> Result<(), JsValue> {
    let parsed =
        Move::from_usi(mv).ok_or_else(|| JsValue::from_str(&format!("invalid move: {mv}")))?;
    position.do_move_allowing_missing_kings(parsed);
    Ok(())
}

fn emit_event(event: EventPayload) {
    EVENT_CALLBACK.with(|callback| {
        if let Some(cb) = callback.borrow().as_ref()
            && let Ok(value) = swb::to_value(&event)
        {
            let _ = cb.call1(&JsValue::NULL, &value);
        }
    });
}

fn emit_info(info: &SearchInfo) {
    let (score_cp, score_mate) = score_fields(info.score);
    emit_event(EventPayload::Info {
        depth: Some(info.depth.max(0) as u32),
        seldepth: Some(info.sel_depth.max(0) as u32),
        score_cp,
        score_mate,
        nodes: Some(info.nodes),
        nps: Some(info.nps),
        time_ms: Some(info.time_ms),
        multipv: Some(info.multi_pv as u32),
        pv: Some(info.pv.iter().map(|m| m.to_usi()).collect()),
        hashfull: Some(info.hashfull),
        curr_move: None,
        curr_move_number: None,
    });
}

fn search_update_options(min_nodes: u64) -> SearchUpdateOptions {
    SearchUpdateOptions {
        min_nodes,
        ..SearchUpdateOptions::default()
    }
}

/// 探索の途中経過を info として JS へ流す。候補（評価値・読み筋）の無い info は、受け取る側で
/// 「いま読んでいる段」の知らせとして扱う。
fn emit_update(update: &SearchUpdate<'_>) {
    match update {
        SearchUpdate::Progress(status) => emit_event(EventPayload::Info {
            depth: Some(status.depth.max(0) as u32),
            seldepth: None,
            score_cp: None,
            score_mate: None,
            nodes: Some(status.nodes),
            nps: Some(status.nps),
            time_ms: Some(status.time_ms),
            multipv: None,
            pv: None,
            hashfull: None,
            curr_move: None,
            curr_move_number: None,
        }),
        SearchUpdate::CurrMove(curr) => emit_event(EventPayload::Info {
            depth: Some(curr.depth.max(0) as u32),
            seldepth: None,
            score_cp: None,
            score_mate: None,
            nodes: None,
            nps: None,
            time_ms: None,
            multipv: Some(curr.multi_pv as u32),
            pv: None,
            hashfull: None,
            curr_move: Some(curr.mv.to_usi()),
            curr_move_number: Some(curr.number as u32),
        }),
        SearchUpdate::PvLine(info) => emit_info(info),
    }
}

fn emit_bestmove(result: SearchResult) {
    let pv = if result.pv.is_empty() {
        None
    } else {
        Some(result.pv.iter().map(|m| m.to_usi()).collect())
    };
    let (score_cp, score_mate) = score_fields(result.score);
    emit_event(EventPayload::BestMove {
        mv: result.best_move.to_usi(),
        ponder: if result.ponder_move == Move::NONE {
            None
        } else {
            Some(result.ponder_move.to_usi())
        },
        pv,
        score_cp,
        score_mate,
        depth: Some(result.depth.max(0) as u32),
    });
}

fn score_fields(value: Value) -> (Option<i32>, Option<i32>) {
    // Match the logic in SearchInfo::to_usi_string:
    // Only treat as mate score if it's a true mate score AND within valid range
    // Boundary values like ±INFINITE should be treated as CP scores
    if value.is_mate_score() && value.raw().abs() < Value::INFINITE.raw() {
        let mate_ply = value.mate_ply();
        let signed = if value.is_loss() { -mate_ply } else { mate_ply };
        (None, Some(signed))
    } else {
        (Some(value.raw()), None)
    }
}

fn with_engine_mut<R, F>(f: F) -> Result<R, JsValue>
where
    F: FnOnce(&mut EngineState) -> Result<R, JsValue>,
{
    with_analysis_engine(|engine| {
        if let Some(session) = engine.analysis.take() {
            engine.search = Some(session.into_search());
        }
        engine.analysis_run = None;
        f(engine)
    })
}

fn with_analysis_engine<R, F>(f: F) -> Result<R, JsValue>
where
    F: FnOnce(&mut EngineState) -> Result<R, JsValue>,
{
    install_panic_hook();
    ENGINE.with(|cell| {
        let mut guard = cell.borrow_mut();
        if guard.is_none() {
            *guard = Some(EngineState::new(DEFAULT_TT_SIZE_MB));
        }
        let engine = guard.as_mut().unwrap();
        f(engine)
    })
}

fn as_i64(value: &serde_json::Value) -> Option<i64> {
    match value {
        serde_json::Value::Number(num) => num.as_i64(),
        serde_json::Value::String(s) => s.parse().ok(),
        _ => None,
    }
}

fn as_usize(value: &serde_json::Value) -> Option<usize> {
    as_i64(value).and_then(|v| if v >= 0 { Some(v as usize) } else { None })
}

fn as_bool(value: &serde_json::Value) -> Option<bool> {
    match value {
        serde_json::Value::Bool(v) => Some(*v),
        serde_json::Value::Number(n) => n.as_i64().map(|v| v != 0),
        serde_json::Value::String(s) => s.parse().ok(),
        _ => None,
    }
}

fn as_string(value: &serde_json::Value) -> Option<String> {
    match value {
        serde_json::Value::String(s) => Some(s.clone()),
        serde_json::Value::Number(n) => Some(n.to_string()),
        serde_json::Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

#[wasm_bindgen]
pub fn set_event_handler(callback: Option<js_sys::Function>) {
    EVENT_CALLBACK.with(|cb| {
        *cb.borrow_mut() = callback;
    });
}

#[wasm_bindgen]
pub fn wasm_get_initial_board() -> Result<JsValue, JsValue> {
    let board = Position::initial_board_json();
    swb::to_value(&board).map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[wasm_bindgen]
pub fn wasm_parse_sfen_to_board(sfen: String) -> Result<JsValue, JsValue> {
    let board = Position::parse_sfen_to_json(&sfen).map_err(|e| JsValue::from_str(&e))?;
    swb::to_value(&board).map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[wasm_bindgen]
pub fn wasm_board_to_sfen(board_json: JsValue) -> Result<String, JsValue> {
    let board: BoardStateJson = swb::from_value(board_json)
        .map_err(|e| JsValue::from_str(&format!("Deserialization error: {e}")))?;
    let pos = Position::from_board_state_json(&board).map_err(|e| JsValue::from_str(&e))?;
    Ok(pos.to_sfen())
}

#[wasm_bindgen]
pub fn wasm_get_legal_moves(
    sfen: String,
    moves: Option<JsValue>,
    pass_rights: Option<JsValue>,
) -> Result<JsValue, JsValue> {
    let parsed_moves = parse_moves(moves)?;
    let pass_rights: Option<PassRightsInput> = pass_rights
        .map(swb::from_value)
        .transpose()
        .map_err(|e| JsValue::from_str(&format!("invalid passRights: {e}")))?;

    let position = build_position(&sfen, &parsed_moves, pass_rights)?;
    let mut list = MoveList::new();
    generate_legal_allowing_missing_kings(&position, &mut list);
    let legal_moves: Vec<String> = list.as_slice().iter().map(|mv| mv.to_usi()).collect();

    swb::to_value(&legal_moves).map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[wasm_bindgen]
pub fn wasm_replay_moves_strict(
    sfen: String,
    moves: JsValue,
    pass_rights: Option<JsValue>,
) -> Result<JsValue, JsValue> {
    let parsed_moves = parse_moves(Some(moves))?;
    let pass_rights: Option<PassRightsInput> = pass_rights
        .map(swb::from_value)
        .transpose()
        .map_err(|e| JsValue::from_str(&format!("invalid passRights: {e}")))?;
    let pass_rights_tuple = pass_rights.map(|pr| (pr.sente, pr.gote));
    let result = Position::replay_moves_strict(&sfen, &parsed_moves, pass_rights_tuple)
        .map_err(|e| JsValue::from_str(&e))?;
    swb::to_value(&result).map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[wasm_bindgen]
pub fn init(opts: Option<JsValue>) -> Result<(), JsValue> {
    let opts = parse_init_options(opts)?;
    install_panic_hook();

    ENGINE.with(|state| {
        let mut engine = EngineState::new(opts.tt_size_mb.unwrap_or(DEFAULT_TT_SIZE_MB));
        if let Some(mpv) = opts.multi_pv {
            engine.default_multi_pv = mpv.max(1);
        }
        if let Some(min_nodes) = opts.update_min_nodes {
            engine.update_min_nodes = min_nodes;
        }
        if let Some(threads) = opts.threads {
            engine
                .search
                .as_mut()
                .expect("normal engine owns search")
                .set_num_threads(threads);
            engine.threads = threads;
        }
        *state.borrow_mut() = Some(engine);
    });

    Ok(())
}

// Re-export wasm-bindgen-rayon's init_thread_pool for async Worker initialization.
// This returns a Promise that resolves when all workers are ready.
#[cfg(feature = "wasm-threads")]
pub use wasm_bindgen_rayon::init_thread_pool;

#[wasm_bindgen]
pub fn configure_layer_stacks(options: JsValue) -> Result<(), JsValue> {
    let options = if options.is_null() || options.is_undefined() {
        None
    } else {
        Some(
            swb::from_value(options)
                .map_err(|e| JsValue::from_str(&format!("Invalid LayerStacks settings: {e}")))?,
        )
    };
    LAYER_STACKS_OPTIONS.with(|state| *state.borrow_mut() = options);
    Ok(())
}

fn load_model_bytes(bytes: &[u8]) -> Result<(), String> {
    if yo_sfnn::is_yo_sfnn(bytes) {
        LAYER_STACKS_OPTIONS
            .with(|state| nnue_settings::require_yo_routing(bytes, state.borrow().as_ref()))?;
    }
    let normalized = yo_sfnn::normalize_model(bytes)?;
    let bytes = normalized.as_ref();
    let routing = LAYER_STACKS_OPTIONS.with(|state| {
        nnue_settings::prepare_routing(&mut Cursor::new(bytes), state.borrow().as_ref())
    })?;
    init_nnue_from_bytes(bytes).map_err(|e| e.to_string())?;
    nnue_settings::apply_routing(routing)?;
    disable_material();
    clear_tt_after_eval_change();
    Ok(())
}

/// `use-lazy-evaluate` は置換表の評価値を静的評価として再利用するので、評価関数や評価の設定を
/// 替えたら置換表を空にする。残すと前の評価関数の値で枝刈りする。
fn clear_tt_after_eval_change() {
    ENGINE.with(|cell| {
        if let Some(engine) = cell.borrow_mut().as_mut() {
            if let Some(session) = engine.analysis.take() {
                engine.search = Some(session.into_search());
            }
            engine.analysis_run = None;
            clear_engine_tt(engine);
        }
    });
}

fn clear_engine_tt(engine: &mut EngineState) {
    if let Some(search) = engine.search.as_mut() {
        search.clear_tt();
    }
}

#[wasm_bindgen]
pub fn load_model(bytes: &[u8]) -> Result<(), JsValue> {
    load_model_bytes(bytes).map_err(|e| JsValue::from_str(&e))
}

/// JS が Wasm メモリへ直接書き込めるように確保する。確保できない場合は null を返す。
#[wasm_bindgen]
pub fn alloc_nnue_buffer(len: usize) -> *mut u8 {
    NNUE_BUFFERS.with(|buffers| buffers.borrow_mut().alloc(len))
}

/// 台帳のポインタと長さが一致したバッファを消費し、モデルのロード結果に関わらず解放する。
#[wasm_bindgen]
pub fn load_model_from_ptr(ptr: *mut u8, len: usize) -> Result<(), JsValue> {
    let bytes = NNUE_BUFFERS
        .with(|buffers| buffers.borrow_mut().take(ptr, len))
        .map_err(JsValue::from_str)?;
    load_model_bytes(&bytes).map_err(|e| JsValue::from_str(&e))
}

/// 台帳のポインタと長さが一致した未使用バッファを解放する。
#[wasm_bindgen]
pub fn free_nnue_buffer(ptr: *mut u8, len: usize) {
    let _ = NNUE_BUFFERS.with(|buffers| buffers.borrow_mut().take(ptr, len));
}

/// NNUE フォーマット情報（JS 向け）
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NnueFormatInfoJs {
    /// アーキテクチャ名（例: "HalfKA1024", "HalfKA_hm1024", "LayerStacks"）
    architecture: String,

    /// L1 次元（例: 256, 512, 1024, 1536）
    l1_dimension: u32,

    /// L2 次元（例: 8, 32）
    l2_dimension: u32,

    /// L3 次元（例: 32, 96）
    l3_dimension: u32,

    /// 活性化関数（"CReLU" or "SCReLU"）
    activation: String,

    /// バージョンヘッダ（16進数文字列）
    version_header: String,
}

/// NNUE ファイルのフォーマット情報を検出（ファイルサイズベースの自動判定）
///
/// nnue-pytorch が生成するファイルはヘッダーに不正確なアーキテクチャ情報を
/// 含むことがあるため、ファイルサイズから正確なアーキテクチャを検出する。
///
/// # Arguments
/// * `header` - NNUE ファイルのヘッダー（先頭1KB程度）
/// * `file_size` - ファイル全体のサイズ（ファイルサイズベースの検出に必要）
///
/// # Returns
/// * フォーマット情報を含む JS オブジェクト
#[wasm_bindgen]
pub fn detect_nnue_format(header: &[u8], file_size: u64) -> Result<JsValue, JsValue> {
    let info = detect_format(header, file_size).map_err(|e| JsValue::from_str(&e.to_string()))?;

    let result = NnueFormatInfoJs {
        architecture: info.architecture,
        l1_dimension: info.l1_dimension,
        l2_dimension: info.l2_dimension,
        l3_dimension: info.l3_dimension,
        activation: info.activation,
        version_header: format!("0x{:08X}", info.version),
    };

    swb::to_value(&result).map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

/// NNUE ファイルが現在のエンジンと互換性があるか確認
#[wasm_bindgen]
pub fn is_nnue_compatible(header: &[u8], file_size: u64) -> bool {
    detect_format(header, file_size).is_ok()
}

#[wasm_bindgen]
pub fn load_position(
    sfen: &str,
    moves: Option<JsValue>,
    pass_rights: Option<JsValue>,
) -> Result<(), JsValue> {
    let moves = parse_moves(moves)?;
    let pass_rights: Option<PassRightsInput> = pass_rights
        .map(swb::from_value)
        .transpose()
        .map_err(|e| JsValue::from_str(&format!("invalid passRights: {e}")))?;
    let position = build_position(sfen, &moves, pass_rights)?;

    // 解析のセッションは壊さずに残す（次の解析の準備で、置換表・履歴を残したまま局面を替える）。
    with_analysis_engine(|engine| {
        engine.position = position;
        engine.analysis_stale = true;
        engine.analysis_run = None;
        Ok(())
    })
}

#[wasm_bindgen]
pub fn apply_moves(moves: JsValue) -> Result<(), JsValue> {
    let parsed_moves = parse_moves(Some(moves))?;

    with_analysis_engine(|engine| {
        // 途中の手で失敗しても、局面と解析の状態がずれないよう、全部の手を適用できてから反映する。
        let mut position = engine.position.clone();
        for mv in &parsed_moves {
            apply_move_to_position(&mut position, mv)?;
        }
        engine.position = position;
        engine.analysis_stale = true;
        engine.analysis_run = None;
        Ok(())
    })
}

/// 同期探索の開始前に停止ハンドルを公開する。
#[wasm_bindgen]
pub fn prepare_analysis(resume: bool, budget: JsValue) -> Result<JsValue, JsValue> {
    #[derive(Deserialize)]
    #[serde(tag = "type", rename_all = "camelCase")]
    enum Budget {
        Unlimited,
        Time { milliseconds: u64 },
        Nodes { nodes: u64 },
    }
    let budget =
        match swb::from_value::<Budget>(budget).map_err(|e| JsValue::from_str(&e.to_string()))? {
            Budget::Unlimited => AnalysisBudget::Unlimited,
            Budget::Time { milliseconds } => AnalysisBudget::Time(milliseconds),
            Budget::Nodes { nodes } => AnalysisBudget::Nodes(nodes),
        };
    with_analysis_engine(|engine| {
        if resume {
            if engine.analysis_stale {
                return Err(JsValue::from_str("analysis session missing"));
            }
        } else {
            ensure_searchable(&engine.position)?;
            start_analysis_session(engine)?;
        }
        let session = engine
            .analysis
            .as_mut()
            .ok_or_else(|| JsValue::from_str("analysis session missing"))?;
        let handle = match session.prepare(budget) {
            Ok(handle) => handle,
            // 実行 ID を使い切ったら、新しく読み始めるときだけ、同じ探索器で新しいセッションを作り直す。
            Err(AnalysisError::GenerationExhausted) if !resume => {
                if let Some(old) = engine.analysis.take() {
                    engine.search = Some(old.into_search());
                }
                start_analysis_session(engine)?;
                engine
                    .analysis
                    .as_mut()
                    .ok_or_else(|| JsValue::from_str("analysis session missing"))?
                    .prepare(budget)
                    .map_err(|e| JsValue::from_str(&e.to_string()))?
            }
            Err(error) => return Err(JsValue::from_str(&error.to_string())),
        };
        #[cfg(target_arch = "wasm32")]
        let address = handle.control_address();
        #[cfg(not(target_arch = "wasm32"))]
        let address = 0usize;
        let descriptor = serde_json::json!({ "runId": handle.run_id(), "address": address });
        engine.analysis_run = Some(handle);
        descriptor
            .serialize(&swb::Serializer::json_compatible())
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}

/// 準備済みの解析を実行し、全 worker 停止後に完了情報を返す。
#[wasm_bindgen]
pub fn run_analysis(run_id: u32) -> Result<JsValue, JsValue> {
    with_analysis_engine(|engine| {
        let min_nodes = engine.update_min_nodes;
        let handle = engine
            .analysis_run
            .as_ref()
            .filter(|handle| handle.run_id() == run_id)
            .ok_or_else(|| JsValue::from_str("invalid analysis run"))?;
        let session = engine
            .analysis
            .as_mut()
            .ok_or_else(|| JsValue::from_str("analysis session missing"))?;
        let finished = session
            .run_with_updates(
                handle,
                Some(|info: &SearchInfo| emit_info(info)),
                search_update_options(min_nodes),
                |update: &SearchUpdate<'_>| emit_update(update),
            )
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        let reason = match finished.reason {
            rshogi_core::search::AnalysisEndReason::Paused => "paused",
            rshogi_core::search::AnalysisEndReason::BudgetReached => "budgetReached",
            rshogi_core::search::AnalysisEndReason::DepthReached => "depthReached",
            rshogi_core::search::AnalysisEndReason::Terminal => "terminal",
        };
        let value = serde_json::json!({ "runId": run_id, "reason": reason, "resumable": finished.resumable,
            "completedDepth": finished.result.depth, "nodes": finished.result.nodes,
            "bestmove": (!finished.result.best_move.is_none()).then(||finished.result.best_move.to_usi()),
            "timeMs": finished.time_ms, "totalNodes": finished.total_nodes, "totalTimeMs": finished.total_time_ms,
            "workerDepths": finished.worker_depths });
        value
            .serialize(&swb::Serializer::json_compatible())
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })
}

/// 停止済み解析を、続きから読めない状態にする。置換表・履歴は次の局面のために残す。
#[wasm_bindgen]
pub fn release_analysis() -> Result<(), JsValue> {
    with_analysis_engine(|engine| {
        engine.analysis_stale = true;
        engine.analysis_run = None;
        Ok(())
    })
}

/// いまの局面で新しく解析を始められるようにする。前のセッションがあれば、置換表・履歴を残したまま局面を替える
/// （評価関数が替わっていれば、rshogi 側で空にする）。
fn start_analysis_session(engine: &mut EngineState) -> Result<(), JsValue> {
    let position = engine.position.clone();
    let multi_pv = engine.default_multi_pv;
    if let Some(session) = engine.analysis.as_mut() {
        match session.set_position(position.clone(), multi_pv) {
            Ok(()) => {
                engine.analysis_stale = false;
                return Ok(());
            }
            // 前の実行が panic で失敗した探索器は引き継がず、新しい探索器から作り直す。
            Err(AnalysisError::RunFailed) => {
                engine.analysis = None;
                let mut search = Search::new_with_eval_hash(engine.tt_size_mb, EVAL_HASH_SIZE_MB);
                search.set_num_threads(engine.threads);
                engine.search = Some(search);
            }
            Err(error) => return Err(JsValue::from_str(&error.to_string())),
        }
    }
    let search = engine
        .search
        .take()
        .ok_or_else(|| JsValue::from_str("search state missing"))?;
    engine.analysis = Some(
        AnalysisSession::new(search, position, multi_pv)
            .map_err(|e| JsValue::from_str(&e.to_string()))?,
    );
    engine.analysis_stale = false;
    Ok(())
}

#[wasm_bindgen]
pub fn search(params: Option<JsValue>) -> Result<(), JsValue> {
    let params = parse_search_params(params)?;

    with_engine_mut(|engine| {
        ensure_searchable(&engine.position)?;
        let min_nodes = engine.update_min_nodes;
        // stop/ponderhitフラグをリセット（go()呼び出し前に必須）
        engine
            .search
            .as_mut()
            .expect("normal engine owns search")
            .reset_flags();

        let mut limits = LimitsType::new();
        limits.set_start_time();
        limits.multi_pv = engine.default_multi_pv.max(1);
        limits.ponder = params.ponder.unwrap_or(false);

        if let Some(lim) = params.limits {
            if let Some(depth) = lim.max_depth {
                limits.depth = depth;
            }
            if let Some(nodes) = lim.nodes {
                limits.nodes = nodes;
            }
            if let Some(btime) = lim.btime_ms {
                limits.time[Color::Black.index()] = btime;
            }
            if let Some(wtime) = lim.wtime_ms {
                limits.time[Color::White.index()] = wtime;
            }
            if let Some(byo) = lim.byoyomi_ms {
                limits.byoyomi = [byo, byo];
            }
            if let Some(binc) = lim.binc_ms {
                limits.inc[Color::Black.index()] = binc;
            }
            if let Some(winc) = lim.winc_ms {
                limits.inc[Color::White.index()] = winc;
            }
            if let Some(mt) = lim.movetime_ms {
                limits.movetime = mt;
            }
        }

        let result = engine
            .search
            .as_mut()
            .expect("normal engine owns search")
            .go_with_updates(
                &mut engine.position,
                limits,
                Some(|info: &SearchInfo| emit_info(info)),
                search_update_options(min_nodes),
                |update: &SearchUpdate<'_>| emit_update(update),
            );
        emit_bestmove(result);
        Ok(())
    })
}

#[wasm_bindgen]
pub fn stop() {
    let _ = with_engine_mut(|engine| {
        engine
            .search
            .as_mut()
            .expect("normal engine owns search")
            .stop();
        Ok(())
    });
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsMateParams {
    /// "Speed" / "Power" (既定 Power)
    mode: Option<String>,
    /// 1 局面を解くスレッド数 (既定 1)。スレッドの無いビルドでは常に 1
    threads: Option<usize>,
    /// 置換表の大きさ (MB、既定 64、上限 `MAX_MATE_HASH_MB`)
    hash_mb: Option<usize>,
    /// 時間の上限 (ミリ秒、0 か省略で無制限)
    time_ms: Option<u64>,
    /// ノード数の上限 (0 か省略で無制限)
    nodes: Option<u64>,
    /// "tsume" で詰将棋のルールの最短手順を求める (省略で通常の詰み判定)
    shortest: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum JsMateResult {
    Mate { pv: Vec<String> },
    NoMate,
    Unknown,
    Unsupported,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JsMateOutcome {
    result: JsMateResult,
    nodes: u64,
    elapsed_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum JsMateLineKind {
    Estimated,
    Bounded,
}

#[derive(Serialize)]
struct JsMateLine {
    kind: JsMateLineKind,
    pv: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JsMateProgress {
    nodes: u64,
    elapsed_ms: u64,
}

/// 現在の局面 (`load_position` で読み込んだもの) の手番側が詰ませられるかを df-pn で解く。
///
/// 終わるまで戻らない (`time_ms` / `nodes` で打ち切る)。`on_progress` は約 1 秒ごとに
/// `{ nodes, elapsedMs }` で呼ばれる。置換表は解くたびに空にするが、確保した領域は持ち回る。
/// `shortest: "tsume"` では、最短手順を求め終わる前に分かった手順を `on_line` に
/// `{ kind: "estimated" | "bounded", pv }` で知らせる。
#[wasm_bindgen]
pub fn solve_mate(
    params: Option<JsValue>,
    on_progress: Option<js_sys::Function>,
    on_line: Option<js_sys::Function>,
) -> Result<JsValue, JsValue> {
    let params: JsMateParams = match params {
        Some(value) if !value.is_null() && !value.is_undefined() => swb::from_value(value)
            .map_err(|e| JsValue::from_str(&format!("invalid mate params: {e}")))?,
        _ => JsMateParams::default(),
    };
    let mode = match params.mode.as_deref() {
        Some(name) => MateMode::from_name(name)
            .ok_or_else(|| JsValue::from_str(&format!("unknown mate mode: {name}")))?,
        None => MateMode::default(),
    };
    let shortest = match params.shortest.as_deref() {
        Some("tsume") => Some(ShortestMode::Tsume),
        Some(name) => return Err(JsValue::from_str(&format!("unknown shortest mode: {name}"))),
        None => None,
    };
    let hash_mb = params
        .hash_mb
        .unwrap_or(DEFAULT_MATE_HASH_MB)
        .clamp(1, MAX_MATE_HASH_MB);
    let limits = MateLimits {
        nodes: params.nodes.unwrap_or(0),
        time_ms: params.time_ms.unwrap_or(0),
    };

    with_engine_mut(|engine| {
        // 使い回せない古い置換表は、新しい表を確保する前に解放する (線形メモリは縮まないので、
        // 両方を同時に持つとその分だけ上限に近づく)
        let reusable = engine
            .mate
            .take()
            .filter(|state| state.hash_mb == hash_mb && state.mode == mode);
        let mut state = reusable.unwrap_or_else(|| MateSolverState {
            hash_mb,
            mode,
            solver: DfpnSolver::with_mode(hash_mb, mode),
        });
        state.solver.set_threads(params.threads.unwrap_or(1));
        state.solver.set_shortest(shortest);
        let stop = std::sync::atomic::AtomicBool::new(false);
        let started = js_sys::Date::now();
        let result = state.solver.solve_with_lines(
            &mut engine.position,
            &limits,
            &stop,
            |p: MateProgress| {
                if let Some(callback) = on_progress.as_ref()
                    && let Ok(value) = swb::to_value(&JsMateProgress {
                        nodes: p.nodes,
                        elapsed_ms: p.elapsed_ms,
                    })
                {
                    let _ = callback.call1(&JsValue::NULL, &value);
                }
            },
            |line: MateLine<'_>| {
                if let Some(callback) = on_line.as_ref()
                    && let Ok(value) = swb::to_value(&JsMateLine {
                        kind: match line.kind {
                            MateLineKind::Estimated => JsMateLineKind::Estimated,
                            MateLineKind::Bounded => JsMateLineKind::Bounded,
                        },
                        pv: line.pv.iter().map(|m| m.to_usi()).collect(),
                    })
                {
                    let _ = callback.call1(&JsValue::NULL, &value);
                }
            },
        );
        let outcome = JsMateOutcome {
            result: match result {
                MateResult::Mate(pv) => JsMateResult::Mate {
                    pv: pv.iter().map(|m| m.to_usi()).collect(),
                },
                MateResult::NoMate => JsMateResult::NoMate,
                MateResult::Unknown => JsMateResult::Unknown,
                MateResult::Unsupported => JsMateResult::Unsupported,
            },
            nodes: state.solver.nodes(),
            elapsed_ms: (js_sys::Date::now() - started).max(0.0) as u64,
        };
        engine.mate = Some(state);
        swb::to_value(&outcome).map_err(|e| JsValue::from_str(&format!("{e}")))
    })
}

#[wasm_bindgen]
pub fn set_option(name: &str, value: Option<JsValue>) -> Result<(), JsValue> {
    let value = parse_set_option_value(value)?;

    with_engine_mut(|engine| {
        match name {
            "USI_Hash" => {
                if let Some(size) = as_usize(&value) {
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .resize_tt(size.max(1));
                    engine.tt_size_mb = size.max(1);
                }
            }
            "NetworkDelay" => {
                if let Some(v) = as_i64(&value) {
                    let mut opts = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .time_options();
                    opts.network_delay = v;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_time_options(opts);
                }
            }
            "NetworkDelay2" => {
                if let Some(v) = as_i64(&value) {
                    let mut opts = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .time_options();
                    opts.network_delay2 = v;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_time_options(opts);
                }
            }
            "MinimumThinkingTime" => {
                if let Some(v) = as_i64(&value) {
                    let mut opts = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .time_options();
                    opts.minimum_thinking_time = v;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_time_options(opts);
                }
            }
            "SlowMover" => {
                if let Some(v) = as_i64(&value) {
                    let mut opts = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .time_options();
                    opts.slow_mover = v as i32;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_time_options(opts);
                }
            }
            "USI_Ponder" => {
                if let Some(v) = as_bool(&value) {
                    let mut opts = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .time_options();
                    opts.usi_ponder = v;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_time_options(opts);
                }
            }
            "Stochastic_Ponder" => {
                if let Some(v) = as_bool(&value) {
                    let mut opts = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .time_options();
                    opts.stochastic_ponder = v;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_time_options(opts);
                }
            }
            "MultiPV" => {
                if let Some(v) = as_usize(&value) {
                    engine.default_multi_pv = v.max(1);
                }
            }
            "Skill Level" => {
                if let Some(v) = as_i64(&value) {
                    let mut opts: SkillOptions = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .skill_options();
                    opts.skill_level = v as i32;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_skill_options(opts);
                }
            }
            "UCI_LimitStrength" => {
                if let Some(v) = as_bool(&value) {
                    let mut opts: SkillOptions = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .skill_options();
                    opts.uci_limit_strength = v;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_skill_options(opts);
                }
            }
            "UCI_Elo" => {
                if let Some(v) = as_i64(&value) {
                    let mut opts: SkillOptions = engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .skill_options();
                    opts.uci_elo = v as i32;
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_skill_options(opts);
                }
            }
            "MaxMovesToDraw" => {
                if let Some(v) = as_i64(&value) {
                    engine
                        .search
                        .as_mut()
                        .expect("normal engine owns search")
                        .set_max_moves_to_draw(v as i32);
                }
            }
            "MaterialLevel" => {
                if let Some(v) = as_i64(&value) {
                    if let Some(level) = MaterialLevel::from_value(v as u8) {
                        set_material_level(level);
                        clear_engine_tt(engine);
                    } else {
                        emit_event(EventPayload::Error {
                            message: format!("Invalid MaterialLevel value {v}"),
                        });
                    }
                }
            }
            "FV_SCALE" => {
                if let Some(v) = as_i64(&value) {
                    let fv_scale = v as i32;
                    if !(1..=100).contains(&fv_scale) {
                        emit_event(EventPayload::Error {
                            message: format!("FV_SCALE must be between 1 and 100, got {fv_scale}"),
                        });
                    } else {
                        set_fv_scale_override(fv_scale);
                        clear_engine_tt(engine);
                    }
                }
            }
            other => {
                if let Some(val) = as_string(&value) {
                    emit_event(EventPayload::Error {
                        message: format!("Unknown option {other}={val}"),
                    });
                }
            }
        }

        Ok(())
    })
}

#[wasm_bindgen]
pub fn dispose() {
    NNUE_BUFFERS.with(|buffers| buffers.borrow_mut().clear());
    ENGINE.with(|state| {
        state.borrow_mut().take();
    });
}
