#![cfg_attr(
    all(target_arch = "wasm32", feature = "wasm-threads"),
    feature(thread_local)
)]

use std::cell::RefCell;
use std::io::Cursor;

#[path = "../../../shared/engine_options.rs"]
mod engine_options;
mod nnue_buffer;
#[path = "../../../shared/nnue_settings.rs"]
mod nnue_settings;
#[path = "../../../shared/yo_sfnn.rs"]
mod yo_sfnn;

use engine_options::{EngineOption, parse_engine_option};
use rshogi_core::eval::{disable_material, set_material_level};
use rshogi_core::mate::dfpn::{
    DfpnSolver, MateLimits, MateLine, MateLineKind, MateMode, MateProgress, MateResult,
    ShortestMode,
};
use rshogi_core::movegen::{MoveList, generate_legal_allowing_missing_kings};
use rshogi_core::nnue::{init_nnue_from_bytes, set_fv_scale_override};
use rshogi_core::position::Position;
use rshogi_core::search::{
    AnalysisBudget, AnalysisError, AnalysisRunHandle, AnalysisSession, LimitsType, Search,
    SearchInfo, SearchResult, SearchUpdate, SearchUpdateOptions, SkillOptions, TimeOptions,
};
use rshogi_core::types::json::BoardStateJson;
use rshogi_core::types::{Color, Move, PieceType, Value};
use serde::{Deserialize, Serialize};
use serde_wasm_bindgen as swb;
use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;
use yo_sfnn::detect_format;

const DEFAULT_TT_SIZE_MB: usize = 64;
/// 2048 MB 以上はスレッド版の線形メモリ (2 GiB) に収まらず、4096 MB 以上は wasm32 で大きさの計算が桁あふれする。
/// どちらも Worker ごと落ちるので、詰み探索の置換表と同じく半分までに抑える
const MAX_TT_SIZE_MB: usize = 1024;
/// 探索と詰み探索の置換表は同時に残るので、合わせて線形メモリ (2 GiB) の 4 分の 3 までにする
const MAX_HASH_TOTAL_MB: usize = 1536;
/// 1 年。対局の持ち時間としては十分に長い
const MAX_TIME_MS: i64 = 365 * 24 * 60 * 60 * 1000;
const DEFAULT_THREADS: usize = 1;
const ENGINE_BUSY: &str = "the engine is busy with another call";
const NO_SEARCH: &str = "the engine has no search";
/// 評価値は `use-lazy-evaluate` で置換表から再利用するので、EvalHash は確保しない
const EVAL_HASH_SIZE_MB: usize = 0;
const DEFAULT_MATE_HASH_MB: usize = 64;
/// スレッド版の線形メモリは 2 GiB までで、探索の置換表や評価関数もそこに置くので、詰み探索の置換表はその半分まで
const MAX_MATE_HASH_MB: usize = 1024;
/// スレッドごとの作業領域をこの数だけ確保するので、通常の探索のスレッド数と同じ上限で抑える
const MAX_MATE_THREADS: usize = 512;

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
    /// 探索の失敗や解析のセッションを作れなかったときに `Search` を作り直すための大きさとスレッド数。
    tt_size_mb: usize,
    /// 通常探索または継続解析が置換表に書き込んだ可能性があるか。
    tt_dirty: bool,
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
    fn new(tt_size_mb: usize, threads: usize) -> Self {
        let tt_size_mb = tt_size_mb_for_wasm(tt_size_mb);
        let search = new_search(tt_size_mb, threads);
        let mut position = Position::new();
        position.set_hirate();

        Self {
            threads: search.num_threads(),
            search: Some(search),
            analysis: None,
            analysis_stale: false,
            analysis_run: None,
            tt_size_mb,
            tt_dirty: false,
            position,
            default_multi_pv: 1,
            update_min_nodes: SearchUpdateOptions::default().min_nodes,
            mate: None,
        }
    }

    fn reclaim_mate_when_idle(slot: &RefCell<Option<Self>>) -> bool {
        let Ok(mut slot) = slot.try_borrow_mut() else {
            return false;
        };
        slot.as_mut()
            .is_some_and(|engine| engine.analysis_run.is_none() && engine.mate.take().is_some())
    }

    fn take_or_create_mate(&mut self, hash_mb: usize, mode: MateMode) -> MateSolverState {
        // 使い回せない置換表は、新しい表を確保する前に解放する。線形メモリは縮まない。
        self.mate
            .take()
            .filter(|state| state.hash_mb == hash_mb && state.mode == mode)
            .unwrap_or_else(|| MateSolverState {
                hash_mb,
                mode,
                solver: DfpnSolver::with_mode(hash_mb, mode),
            })
    }

    fn search_mut(&mut self) -> Result<&mut Search, String> {
        Ok(self.search.as_mut().ok_or(NO_SEARCH)?)
    }

    /// 解析のセッションが持っている探索器を、通常の探索と設定のために取り戻す。
    fn reclaim_search(&mut self) {
        if let Some(session) = self.analysis.take() {
            self.search = Some(session.into_search());
        }
        self.analysis_run = None;
    }
}

fn tt_size_mb_for_wasm(size_mb: usize) -> usize {
    size_mb.clamp(1, MAX_TT_SIZE_MB)
}

fn mate_hash_mb_within_budget(requested_mb: usize, tt_size_mb: usize) -> usize {
    requested_mb.clamp(1, MAX_HASH_TOTAL_MB.saturating_sub(tt_size_mb).max(1))
}

fn new_search(tt_size_mb: usize, threads: usize) -> Search {
    let mut search = Search::new_with_eval_hash(tt_size_mb, EVAL_HASH_SIZE_MB);
    search.set_num_threads(threads);
    search
}

fn js_error(message: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&message.to_string())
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
    get_optional_i64(object, key).map(|value| value.and_then(non_negative_usize))
}

/// wasm32 の usize は 32 ビットなので、`as` で切り捨てず上限に寄せる (後で上限に抑える値が小さく化けない)
fn non_negative_usize(value: i64) -> Option<usize> {
    (value >= 0).then(|| usize::try_from(value).unwrap_or(usize::MAX))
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
        btime_ms: get_optional_time_ms(&value, "btimeMs")?,
        wtime_ms: get_optional_time_ms(&value, "wtimeMs")?,
        byoyomi_ms: get_optional_time_ms(&value, "byoyomiMs")?,
        binc_ms: get_optional_time_ms(&value, "bincMs")?,
        winc_ms: get_optional_time_ms(&value, "wincMs")?,
        movetime_ms: get_optional_time_ms(&value, "movetimeMs")?,
    })
}

/// 時間の計算は持ち時間・加算・秒読みの和を取るので、桁あふれしない範囲に抑える
fn get_optional_time_ms(object: &JsValue, key: &str) -> Result<Option<i64>, JsValue> {
    Ok(get_optional_i64(object, key)?.map(clamp_time_ms))
}

fn clamp_time_ms(ms: i64) -> i64 {
    ms.clamp(0, MAX_TIME_MS)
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
    // 長さだけ大きい疎な配列もあるので、長さから先に確保しない
    let mut moves = Vec::new();
    for mv in array.iter() {
        let mv = mv
            .as_string()
            .ok_or_else(|| JsValue::from_str("moves must be an array of strings"))?;
        moves.push(mv);
    }
    Ok(moves)
}

/// Desktop は値を JSON で受け取り、NaN・Infinity は null になる。それ以外の型も null に寄せて名前の解釈に回す
/// (既知の名前なら断り、知らない名前なら無視する点で Desktop と同じ結果になる)。
fn parse_set_option_value(value: Option<JsValue>) -> serde_json::Value {
    let Some(value) = value else {
        return serde_json::Value::Null;
    };
    if let Some(v) = value.as_bool() {
        return serde_json::Value::Bool(v);
    }
    if let Some(v) = value.as_string() {
        return serde_json::Value::String(v);
    }
    value
        .as_f64()
        .map_or(serde_json::Value::Null, number_to_json)
}

fn number_to_json(raw: f64) -> serde_json::Value {
    if raw.fract() == 0.0 && raw >= i64::MIN as f64 && raw <= i64::MAX as f64 {
        return serde_json::Value::Number((raw as i64).into());
    }
    serde_json::Number::from_f64(raw).map_or(serde_json::Value::Null, serde_json::Value::Number)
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
) -> Result<Position, String> {
    let mut position = Position::new();
    if sfen.trim() == "startpos" {
        position.set_hirate();
    } else {
        position.set_sfen(sfen).map_err(|e| e.to_string())?;
    }
    // set_sfen は玉の総数だけを見るが、合法手の生成は各色の玉が 1 枚までを前提にする
    for color in [Color::Black, Color::White] {
        if position.pieces(color, PieceType::King).count() > 1 {
            return Err(format!("{color:?} has more than one king"));
        }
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
fn ensure_searchable(position: &Position) -> Result<(), String> {
    let has_king = |color| !position.pieces(color, PieceType::King).is_empty();
    if has_king(Color::Black) && has_king(Color::White) {
        Ok(())
    } else {
        Err("cannot search a position without both kings".to_string())
    }
}

/// 棋譜の再生中は、各局面の全合法手を列挙せず、入力された手だけを調べる。
fn is_legal_input(position: &Position, mv: Move) -> bool {
    if [Color::Black, Color::White]
        .into_iter()
        .all(|color| !position.pieces(color, PieceType::King).is_empty())
    {
        // is_legal は移動規則や駒台を検査済みの手を前提とする。
        return position.pseudo_legal(mv) && position.is_legal(mv);
    }

    // 玉のない側の既定の升を玉とみなさないよう、専用の生成器で照合する。
    let mut legal = MoveList::new();
    generate_legal_allowing_missing_kings(position, &mut legal);
    legal.iter().any(|candidate| candidate.raw() == mv.raw())
}

fn apply_move_to_position(position: &mut Position, mv: &str) -> Result<(), String> {
    let parsed = Move::from_usi(mv).ok_or_else(|| format!("invalid move: {mv}"))?;
    if !is_legal_input(position, parsed) {
        return Err(format!("illegal move: {mv}"));
    }
    position.do_move_allowing_missing_kings(parsed);
    Ok(())
}

fn emit_event(event: EventPayload) {
    // 借用を手放してから呼ぶ (コールバックの中から set_event_handler を呼べるように)
    let callback = EVENT_CALLBACK.with(|callback| callback.borrow().clone());
    if let Some(cb) = callback
        && let Ok(value) = swb::to_value(&event)
    {
        let _ = cb.call1(&JsValue::NULL, &value);
    }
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
    if value.raw().abs() >= Value::INFINITE.raw() {
        // The search returns this initial value when it stops before finishing the first depth.
        // The best move is still valid, but there is no score to report.
        (None, None)
    } else if value.is_mate_score() {
        let mate_ply = value.mate_ply();
        let signed = if value.is_loss() { -mate_ply } else { mate_ply };
        (None, Some(signed))
    } else {
        (Some(value.raw()), None)
    }
}

fn with_engine_mut<R, F>(f: F) -> Result<R, String>
where
    F: FnOnce(&mut EngineState) -> Result<R, String>,
{
    with_analysis_engine(|engine| {
        engine.reclaim_search();
        f(engine)
    })
}

/// 探索中に呼ばれる JS のコールバックから入れ子でエンジンを触る呼び出しは、借用を重ねずにエラーにする。
fn with_analysis_engine<R, F>(f: F) -> Result<R, String>
where
    F: FnOnce(&mut EngineState) -> Result<R, String>,
{
    install_panic_hook();
    ENGINE.with(|cell| {
        let mut guard = cell.try_borrow_mut().map_err(|_| ENGINE_BUSY.to_string())?;
        let engine =
            guard.get_or_insert_with(|| EngineState::new(DEFAULT_TT_SIZE_MB, DEFAULT_THREADS));
        f(engine)
    })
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

    let position = build_position(&sfen, &parsed_moves, pass_rights).map_err(js_error)?;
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
pub fn wasm_validate_moves_strict(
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
    let result = Position::validate_moves_strict(&sfen, &parsed_moves, pass_rights_tuple)
        .map_err(|e| JsValue::from_str(&e))?;
    swb::to_value(&result).map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[wasm_bindgen]
pub fn init(opts: Option<JsValue>) -> Result<(), JsValue> {
    let opts = parse_init_options(opts)?;
    install_panic_hook();

    ENGINE.with(|state| {
        let mut slot = state.try_borrow_mut().map_err(|_| js_error(ENGINE_BUSY))?;
        // 古い置換表を先に手放してから新しい表を確保する (線形メモリは縮まないので、両方を同時に持たない)
        slot.take();
        *slot = Some(engine_from_init_options(&opts));
        Ok(())
    })
}

fn engine_from_init_options(opts: &InitOptions) -> EngineState {
    let mut engine = EngineState::new(
        opts.tt_size_mb.unwrap_or(DEFAULT_TT_SIZE_MB),
        opts.threads.unwrap_or(DEFAULT_THREADS),
    );
    if let Some(mpv) = opts.multi_pv {
        engine.default_multi_pv = mpv.max(1);
    }
    if let Some(min_nodes) = opts.update_min_nodes {
        engine.update_min_nodes = min_nodes;
    }
    engine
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

/// 探索中のコールバックから入れ子で呼ばれたら、評価関数を差し替える前に断る。
fn load_model_bytes(bytes: &[u8]) -> Result<(), String> {
    ENGINE.with(|cell| {
        let mut engine = cell.try_borrow_mut().map_err(|_| ENGINE_BUSY.to_string())?;
        // 読み込み中は新旧の評価関数が同時に載るので、作り直せる詰み探索の表は先に手放す
        if let Some(engine) = engine.as_mut() {
            engine.mate = None;
        }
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
        if let Some(engine) = engine.as_mut() {
            clear_tt_after_eval_change(engine);
        }
        Ok(())
    })
}

/// `use-lazy-evaluate` は置換表の評価値を静的評価として再利用するので、評価関数や評価の設定を
/// 替えたら置換表を空にする。残すと前の評価関数の値で枝刈りする。
fn clear_tt_after_eval_change(engine: &mut EngineState) {
    engine.reclaim_search();
    clear_engine_tt(engine);
}

fn clear_engine_tt(engine: &mut EngineState) {
    // 初期化直後や評価設定を続けて変更するときは、空の表を何度もゼロで埋めない。
    if !engine.tt_dirty {
        return;
    }
    if let Some(search) = engine.search.as_mut() {
        search.clear_tt();
        engine.tt_dirty = false;
    }
}

#[wasm_bindgen]
pub fn load_model(bytes: &[u8]) -> Result<(), JsValue> {
    load_model_bytes(bytes).map_err(|e| JsValue::from_str(&e))
}

/// JS が Wasm メモリへ直接書き込めるように確保する。確保できない場合は null を返す。
#[wasm_bindgen]
pub fn alloc_nnue_buffer(len: usize) -> *mut u8 {
    NNUE_BUFFERS.with(|buffers| {
        // 読み込み本体より先にバッファを確保するので、失敗した場合は再生成できる詰み探索の表を空ける。
        buffers
            .borrow_mut()
            .alloc(len, || ENGINE.with(EngineState::reclaim_mate_when_idle))
    })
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
    embedded_routing: bool,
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
        embedded_routing: nnue_settings::has_embedded_routing(&info.arch_string),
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
    let position = build_position(sfen, &moves, pass_rights).map_err(js_error)?;

    with_analysis_engine(|engine| {
        replace_position(engine, position);
        Ok(())
    })
    .map_err(js_error)
}

/// 解析のセッションは壊さずに残す（次の解析の準備で、置換表・履歴を残したまま局面を替える）。
fn replace_position(engine: &mut EngineState, position: Position) {
    engine.position = position;
    engine.analysis_stale = true;
    engine.analysis_run = None;
}

#[wasm_bindgen]
pub fn apply_moves(moves: JsValue) -> Result<(), JsValue> {
    let parsed_moves = parse_moves(Some(moves))?;
    with_analysis_engine(|engine| apply_moves_to_engine(engine, &parsed_moves)).map_err(js_error)
}

/// 途中の手で失敗しても、局面と解析の状態がずれないよう、全部の手を適用できてから反映する。
fn apply_moves_to_engine(engine: &mut EngineState, moves: &[String]) -> Result<(), String> {
    let mut position = engine.position.clone();
    for mv in moves {
        apply_move_to_position(&mut position, mv)?;
    }
    replace_position(engine, position);
    Ok(())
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
    let (run_id, address) =
        with_analysis_engine(|engine| prepare_analysis_run(engine, resume, budget))
            .map_err(js_error)?;
    serde_json::json!({ "runId": run_id, "address": address })
        .serialize(&swb::Serializer::json_compatible())
        .map_err(js_error)
}

/// 実行 ID と、JS が停止を書き込む番地を返す。
fn prepare_analysis_run(
    engine: &mut EngineState,
    resume: bool,
    budget: AnalysisBudget,
) -> Result<(u32, usize), String> {
    const SESSION_MISSING: &str = "analysis session missing";
    if resume {
        if engine.analysis_stale {
            return Err(SESSION_MISSING.to_string());
        }
    } else {
        ensure_searchable(&engine.position)?;
        start_analysis_session(engine)?;
    }
    let session = engine.analysis.as_mut().ok_or(SESSION_MISSING)?;
    let handle = match session.prepare(budget) {
        Ok(handle) => handle,
        // 実行 ID を使い切ったら、新しく読み始めるときだけ、同じ探索器で新しいセッションを作り直す。
        Err(AnalysisError::GenerationExhausted) if !resume => {
            engine.reclaim_search();
            start_analysis_session(engine)?;
            engine
                .analysis
                .as_mut()
                .ok_or(SESSION_MISSING)?
                .prepare(budget)
                .map_err(|e| e.to_string())?
        }
        Err(error) => return Err(error.to_string()),
    };
    #[cfg(target_arch = "wasm32")]
    let address = handle.control_address();
    #[cfg(not(target_arch = "wasm32"))]
    let address = 0usize;
    let run_id = handle.run_id();
    engine.analysis_run = Some(handle);
    Ok((run_id, address))
}

/// 準備済みの解析を実行し、全 worker 停止後に完了情報を返す。
#[wasm_bindgen]
pub fn run_analysis(run_id: u32) -> Result<JsValue, JsValue> {
    with_analysis_engine(|engine| run_prepared_analysis(engine, run_id))
        .map_err(js_error)?
        .serialize(&swb::Serializer::json_compatible())
        .map_err(js_error)
}

fn run_prepared_analysis(
    engine: &mut EngineState,
    run_id: u32,
) -> Result<serde_json::Value, String> {
    let min_nodes = engine.update_min_nodes;
    let handle = engine
        .analysis_run
        .as_ref()
        .filter(|handle| handle.run_id() == run_id)
        .ok_or("invalid analysis run")?;
    let session = engine.analysis.as_mut().ok_or("analysis session missing")?;
    engine.tt_dirty = true;
    let finished = session
        .run_with_updates(
            handle,
            Some(|info: &SearchInfo| emit_info(info)),
            search_update_options(min_nodes),
            |update: &SearchUpdate<'_>| emit_update(update),
        )
        .map_err(|e| e.to_string())?;
    let reason = match finished.reason {
        rshogi_core::search::AnalysisEndReason::Paused => "paused",
        rshogi_core::search::AnalysisEndReason::BudgetReached => "budgetReached",
        rshogi_core::search::AnalysisEndReason::DepthReached => "depthReached",
        rshogi_core::search::AnalysisEndReason::Terminal => "terminal",
    };
    Ok(
        serde_json::json!({ "runId": run_id, "reason": reason, "resumable": finished.resumable,
        "completedDepth": finished.result.depth, "nodes": finished.result.nodes,
        "bestmove": (!finished.result.best_move.is_none()).then(||finished.result.best_move.to_usi()),
        "timeMs": finished.time_ms, "totalNodes": finished.total_nodes, "totalTimeMs": finished.total_time_ms,
        "workerDepths": finished.worker_depths }),
    )
}

/// 停止済み解析を、続きから読めない状態にする。置換表・履歴は次の局面のために残す。
#[wasm_bindgen]
pub fn release_analysis() -> Result<(), JsValue> {
    with_analysis_engine(|engine| {
        engine.analysis_stale = true;
        engine.analysis_run = None;
        Ok(())
    })
    .map_err(js_error)
}

/// いまの局面で新しく解析を始められるようにする。前のセッションがあれば、置換表・履歴を残したまま局面を替える
/// （評価関数が替わっていれば、rshogi 側で空にする）。
fn start_analysis_session(engine: &mut EngineState) -> Result<(), String> {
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
                engine.search = Some(new_search(engine.tt_size_mb, engine.threads));
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    let search = engine.search.take().ok_or(NO_SEARCH)?;
    match AnalysisSession::new(search, position, multi_pv) {
        Ok(session) => {
            engine.analysis = Some(session);
            engine.analysis_stale = false;
            Ok(())
        }
        // 断られた探索器は戻ってこないので、通常の探索と設定を続けられるよう作り直しておく
        Err(error) => {
            engine.search = Some(new_search(engine.tt_size_mb, engine.threads));
            Err(error.to_string())
        }
    }
}

#[wasm_bindgen]
pub fn search(params: Option<JsValue>) -> Result<(), JsValue> {
    let params = parse_search_params(params)?;

    with_engine_mut(|engine| {
        ensure_searchable(&engine.position)?;
        let min_nodes = engine.update_min_nodes;
        let search = engine.search.as_mut().ok_or(NO_SEARCH)?;
        // stop/ponderhitフラグをリセット（go()呼び出し前に必須）
        search.reset_flags();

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

        engine.tt_dirty = true;
        let result = search.go_with_updates(
            &mut engine.position,
            limits,
            Some(|info: &SearchInfo| emit_info(info)),
            search_update_options(min_nodes),
            |update: &SearchUpdate<'_>| emit_update(update),
        );
        emit_bestmove(result);
        Ok(())
    })
    .map_err(js_error)
}

#[wasm_bindgen]
pub fn stop() {
    let _ = with_engine_mut(|engine| {
        engine.search_mut()?.stop();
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

    let outcome = with_engine_mut(|engine| {
        let hash_mb = mate_hash_mb_within_budget(hash_mb, engine.tt_size_mb);
        let mut state = engine.take_or_create_mate(hash_mb, mode);
        state
            .solver
            .set_threads(params.threads.unwrap_or(1).min(MAX_MATE_THREADS));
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
        Ok(outcome)
    })
    .map_err(js_error)?;
    swb::to_value(&outcome).map_err(js_error)
}

#[wasm_bindgen]
pub fn set_option(name: &str, value: Option<JsValue>) -> Result<(), JsValue> {
    let value = parse_set_option_value(value);

    with_engine_mut(|engine| {
        let Some(option) = parse_engine_option(name, &value)? else {
            return Ok(());
        };
        apply_engine_option(engine, option)
    })
    .map_err(js_error)
}

fn apply_engine_option(engine: &mut EngineState, option: EngineOption) -> Result<(), String> {
    match option {
        EngineOption::HashMb(size_mb) => {
            let size_mb = tt_size_mb_for_wasm(size_mb);
            if size_mb == engine.tt_size_mb {
                engine.search_mut()?.clear_tt();
                engine.tt_dirty = false;
            } else {
                rebuild_search_with_tt(engine, size_mb)?;
            }
        }
        // スレッド数はスレッドプールと一緒に init で決まるので、呼び出し側が次の init に回す。
        EngineOption::Threads(_) => {}
        EngineOption::MultiPv(n) => engine.default_multi_pv = n,
        EngineOption::NetworkDelay(v) => update_time_options(engine, |o| o.network_delay = v)?,
        EngineOption::NetworkDelay2(v) => update_time_options(engine, |o| o.network_delay2 = v)?,
        EngineOption::MinimumThinkingTime(v) => {
            update_time_options(engine, |o| o.minimum_thinking_time = v)?;
        }
        EngineOption::SlowMover(v) => update_time_options(engine, |o| o.slow_mover = v)?,
        EngineOption::UsiPonder(v) => update_time_options(engine, |o| o.usi_ponder = v)?,
        EngineOption::StochasticPonder(v) => {
            update_time_options(engine, |o| o.stochastic_ponder = v)?;
        }
        EngineOption::SkillLevel(v) => update_skill_options(engine, |o| o.skill_level = v)?,
        EngineOption::UciLimitStrength(v) => {
            update_skill_options(engine, |o| o.uci_limit_strength = v)?;
        }
        EngineOption::UciElo(v) => update_skill_options(engine, |o| o.uci_elo = v)?,
        EngineOption::MaxMovesToDraw(v) => engine.search_mut()?.set_max_moves_to_draw(v),
        EngineOption::FvScale(scale) => {
            set_fv_scale_override(scale);
            clear_engine_tt(engine);
        }
        EngineOption::MaterialLevel(level) => {
            set_material_level(level);
            clear_engine_tt(engine);
        }
    }
    Ok(())
}

/// `resize_tt` は新しい表を確保してから古い表を手放し、スレッド版では補助スレッドが次の探索まで古い表を
/// 持ち続ける。新旧が同時に線形メモリに載らないよう、探索器と詰み探索の表を先に手放して作り直す。
fn rebuild_search_with_tt(engine: &mut EngineState, tt_size_mb: usize) -> Result<(), String> {
    let old = engine.search.take().ok_or(NO_SEARCH)?;
    let time = old.time_options();
    let skill = old.skill_options();
    let max_moves_to_draw = old.max_moves_to_draw();
    drop(old);
    engine.mate = None;

    let mut search = new_search(tt_size_mb, engine.threads);
    search.set_time_options(time);
    search.set_skill_options(skill);
    search.set_max_moves_to_draw(max_moves_to_draw);
    engine.search = Some(search);
    engine.tt_size_mb = tt_size_mb;
    engine.tt_dirty = false;
    Ok(())
}

fn update_time_options(
    engine: &mut EngineState,
    update: impl FnOnce(&mut TimeOptions),
) -> Result<(), String> {
    let search = engine.search_mut()?;
    let mut options = search.time_options();
    update(&mut options);
    search.set_time_options(options);
    Ok(())
}

fn update_skill_options(
    engine: &mut EngineState,
    update: impl FnOnce(&mut SkillOptions),
) -> Result<(), String> {
    let search = engine.search_mut()?;
    let mut options = search.skill_options();
    update(&mut options);
    search.set_skill_options(options);
    Ok(())
}

#[wasm_bindgen]
pub fn dispose() -> Result<(), JsValue> {
    ENGINE.with(|state| {
        let mut slot = state.try_borrow_mut().map_err(|_| js_error(ENGINE_BUSY))?;
        slot.take();
        Ok::<(), JsValue>(())
    })?;
    NNUE_BUFFERS.with(|buffers| buffers.borrow_mut().clear());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use engine_options::{Expected, parity_cases};
    use rshogi_core::eval::{MaterialLevel, get_material_level, is_material_enabled};
    use rshogi_core::nnue::get_fv_scale_override;
    use rshogi_core::position::SFEN_HIRATE;

    #[test]
    fn score_fields_omits_the_initial_value_and_keeps_real_scores() {
        for unset in [Value::INFINITE, -Value::INFINITE] {
            assert_eq!(score_fields(unset), (None, None));
        }
        assert_eq!(score_fields(Value::new(-120)), (Some(-120), None));
        assert_eq!(score_fields(Value::mate_in(3)), (None, Some(3)));
        assert_eq!(score_fields(Value::mated_in(4)), (None, Some(-4)));
    }

    #[test]
    fn nnue_buffer_reclaim_only_releases_idle_mate_and_next_request_rebuilds_it() {
        on_large_stack(|| {
            let _evaluator = RestoreEvaluator::capture();
            ENGINE.with(|slot| {
                let initial = slot.replace(Some(EngineState::new(1, 1)));
                assert!(!EngineState::reclaim_mate_when_idle(slot));
                let mode = MateMode::default();
                let options = {
                    let mut guard = slot.borrow_mut();
                    let engine = guard.as_mut().unwrap();
                    engine.default_multi_pv = 3;
                    engine.mate = Some(engine.take_or_create_mate(1, mode));
                    let options = settings(engine);
                    assert!(!EngineState::reclaim_mate_when_idle(slot));
                    assert!(engine.mate.is_some());
                    options
                };

                assert!(alloc_nnue_buffer(0).is_null());
                let ptr = alloc_nnue_buffer(8);
                assert!(!ptr.is_null());
                free_nnue_buffer(ptr, 8);
                assert!(slot.borrow().as_ref().unwrap().mate.is_some());

                assert!(EngineState::reclaim_mate_when_idle(slot));
                assert!(!EngineState::reclaim_mate_when_idle(slot));
                {
                    let mut guard = slot.borrow_mut();
                    let engine = guard.as_mut().unwrap();
                    assert!(engine.mate.is_none());
                    assert_eq!(settings(engine), options);
                    let rebuilt = engine.take_or_create_mate(1, mode);
                    assert_eq!(rebuilt.hash_mb, 1);
                    assert!(rebuilt.mode == mode);
                    assert_eq!(settings(engine), options);
                }
                slot.replace(initial);
            });
        });
    }

    /// 設定の書き込み先をまとめて読む。読めた値は `EngineOption` と同じ形で比べる。
    fn settings(engine: &EngineState) -> String {
        let search = engine.search.as_ref().unwrap();
        format!(
            "{} {} {} {:?} {:?} {} {:?} {:?}",
            engine.tt_size_mb,
            engine.threads,
            engine.default_multi_pv,
            search.time_options(),
            search.skill_options(),
            search.max_moves_to_draw(),
            get_fv_scale_override(),
            is_material_enabled().then(get_material_level)
        )
    }

    static EVALUATOR_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// 評価関数の設定はプロセス全体で 1 つなので、変えるテストは順に走らせ、終わりに元へ戻す
    struct RestoreEvaluator {
        fv_scale: Option<i32>,
        material: Option<MaterialLevel>,
        _lock: std::sync::MutexGuard<'static, ()>,
    }

    impl RestoreEvaluator {
        fn capture() -> Self {
            let lock = EVALUATOR_LOCK
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            Self {
                fv_scale: get_fv_scale_override(),
                material: is_material_enabled().then(get_material_level),
                _lock: lock,
            }
        }
    }

    /// 探索は既定のテストスレッドのスタックでは足りないので、大きなスタックのスレッドで走らせる
    fn on_large_stack(f: impl FnOnce() + Send + 'static) {
        std::thread::Builder::new()
            .stack_size(64 * 1024 * 1024)
            .spawn(f)
            .unwrap()
            .join()
            .unwrap();
    }

    fn engine_state<R>(read: impl FnOnce(&EngineState) -> R) -> R {
        with_analysis_engine(|engine| Ok(read(engine))).unwrap()
    }

    impl Drop for RestoreEvaluator {
        fn drop(&mut self) {
            set_fv_scale_override(self.fv_scale.unwrap_or(0));
            match self.material {
                Some(level) => set_material_level(level),
                None => disable_material(),
            }
        }
    }

    fn read_back(engine: &EngineState, option: EngineOption) -> EngineOption {
        let search = engine.search.as_ref().unwrap();
        let time = search.time_options();
        let skill = search.skill_options();
        match option {
            EngineOption::HashMb(_) => EngineOption::HashMb(engine.tt_size_mb),
            EngineOption::Threads(_) => EngineOption::Threads(engine.threads),
            EngineOption::MultiPv(_) => EngineOption::MultiPv(engine.default_multi_pv),
            EngineOption::NetworkDelay(_) => EngineOption::NetworkDelay(time.network_delay),
            EngineOption::NetworkDelay2(_) => EngineOption::NetworkDelay2(time.network_delay2),
            EngineOption::MinimumThinkingTime(_) => {
                EngineOption::MinimumThinkingTime(time.minimum_thinking_time)
            }
            EngineOption::SlowMover(_) => EngineOption::SlowMover(time.slow_mover),
            EngineOption::UsiPonder(_) => EngineOption::UsiPonder(time.usi_ponder),
            EngineOption::StochasticPonder(_) => {
                EngineOption::StochasticPonder(time.stochastic_ponder)
            }
            EngineOption::SkillLevel(_) => EngineOption::SkillLevel(skill.skill_level),
            EngineOption::UciLimitStrength(_) => {
                EngineOption::UciLimitStrength(skill.uci_limit_strength)
            }
            EngineOption::UciElo(_) => EngineOption::UciElo(skill.uci_elo),
            EngineOption::MaxMovesToDraw(_) => {
                EngineOption::MaxMovesToDraw(search.max_moves_to_draw())
            }
            EngineOption::FvScale(_) => EngineOption::FvScale(get_fv_scale_override().unwrap_or(0)),
            EngineOption::MaterialLevel(_) => {
                assert!(is_material_enabled());
                EngineOption::MaterialLevel(get_material_level())
            }
        }
    }

    #[test]
    fn options_give_the_same_result_as_the_desktop_engine() {
        let _restore = RestoreEvaluator::capture();
        for (name, value, expected) in parity_cases() {
            let mut engine = EngineState::new(1, 1);
            let before = settings(&engine);
            let result = parse_engine_option(name, &value).and_then(|option| {
                option
                    .map(|o| apply_engine_option(&mut engine, o))
                    .transpose()
            });
            match expected {
                // スレッド数は init でスレッドプールと一緒に決まるので、受け付けても今の状態は変えない
                Expected::Applied(EngineOption::Threads(_)) => {
                    assert_eq!(result, Ok(Some(())), "{name}={value}");
                    assert_eq!(settings(&engine), before, "{name}={value}");
                }
                Expected::Applied(option) => {
                    assert_eq!(result, Ok(Some(())), "{name}={value}");
                    assert_eq!(read_back(&engine, option), option, "{name}={value}");
                }
                Expected::Ignored => {
                    assert_eq!(result, Ok(None), "{name}={value}");
                    assert_eq!(settings(&engine), before, "{name}={value}");
                }
                Expected::Rejected => {
                    assert!(result.is_err(), "{name}={value} should be rejected");
                    assert_eq!(settings(&engine), before, "{name}={value}");
                }
            }
        }
    }

    #[test]
    fn numbers_that_json_cannot_hold_become_null_like_on_desktop() {
        assert_eq!(number_to_json(f64::NAN), serde_json::Value::Null);
        assert_eq!(number_to_json(f64::INFINITY), serde_json::Value::Null);
        assert_eq!(number_to_json(3.0), serde_json::json!(3));
        assert_eq!(number_to_json(1.5), serde_json::json!(1.5));
        assert_eq!(
            parse_engine_option("NoSuchOption", &number_to_json(f64::NAN)),
            Ok(None)
        );
        assert!(parse_engine_option("FV_SCALE", &number_to_json(f64::NAN)).is_err());
    }

    #[test]
    fn unknown_options_are_ignored_without_touching_js() {
        assert!(set_option("NoSuchOption", None).is_ok());
    }

    #[test]
    fn calls_before_init_use_a_default_engine() {
        stop();
        release_analysis().unwrap();
        engine_state(|engine| {
            assert_eq!(engine.tt_size_mb, DEFAULT_TT_SIZE_MB);
            assert_eq!(engine.threads, DEFAULT_THREADS);
            assert!(engine.search.is_some());
        });
    }

    #[test]
    fn init_replaces_the_engine_with_the_requested_settings() {
        let opts = InitOptions {
            tt_size_mb: Some(0),
            multi_pv: Some(0),
            threads: Some(0),
            update_min_nodes: Some(7),
        };
        let engine = engine_from_init_options(&opts);
        assert_eq!(engine.tt_size_mb, 1);
        assert_eq!(engine.default_multi_pv, 1);
        assert_eq!(engine.threads, 1);
        assert_eq!(engine.update_min_nodes, 7);

        with_analysis_engine(|engine| {
            engine.default_multi_pv = 5;
            apply_moves_to_engine(engine, &["7g7f".into()])
        })
        .unwrap();
        init(None).unwrap();
        engine_state(|engine| {
            assert_eq!(engine.default_multi_pv, 1);
            assert_eq!(engine.position.to_sfen(), SFEN_HIRATE);
        });
    }

    #[test]
    fn hash_sizes_stay_within_what_wasm_memory_can_hold() {
        assert_eq!(tt_size_mb_for_wasm(0), 1);
        assert_eq!(tt_size_mb_for_wasm(64), 64);
        assert_eq!(tt_size_mb_for_wasm(4096), MAX_TT_SIZE_MB);
        assert_eq!(tt_size_mb_for_wasm(usize::MAX), MAX_TT_SIZE_MB);

        assert_eq!(mate_hash_mb_within_budget(64, 64), 64);
        assert_eq!(
            mate_hash_mb_within_budget(MAX_MATE_HASH_MB, MAX_TT_SIZE_MB),
            MAX_HASH_TOTAL_MB - MAX_TT_SIZE_MB
        );
        assert_eq!(mate_hash_mb_within_budget(0, usize::MAX), 1);

        assert_eq!(non_negative_usize(-1), None);
        assert_eq!(non_negative_usize(5), Some(5));
    }

    #[test]
    fn changing_evaluation_clears_the_table_after_each_analysis() {
        on_large_stack(|| {
            let _evaluator = RestoreEvaluator::capture();
            set_material_level(MaterialLevel::Lv1);
            let mut engine = EngineState::new(1, 1);
            assert!(!engine.tt_dirty);
            for _ in 0..2 {
                let (id, _) =
                    prepare_analysis_run(&mut engine, false, AnalysisBudget::Nodes(2000)).unwrap();
                run_prepared_analysis(&mut engine, id).unwrap();
                assert!(engine.tt_dirty);
                clear_tt_after_eval_change(&mut engine);
                assert!(!engine.tt_dirty);
                assert!(engine.search.is_some());
                clear_engine_tt(&mut engine);
                assert!(!engine.tt_dirty);
            }
        });
    }

    #[test]
    fn changing_the_hash_size_rebuilds_the_searcher_with_its_settings() {
        let with_mate = |engine: &mut EngineState| {
            let mode = MateMode::default();
            engine.mate = Some(MateSolverState {
                hash_mb: 1,
                mode,
                solver: DfpnSolver::with_mode(1, mode),
            });
        };
        let mut engine = EngineState::new(1, 1);
        for option in [
            EngineOption::NetworkDelay(300),
            EngineOption::SkillLevel(5),
            EngineOption::MaxMovesToDraw(256),
        ] {
            apply_engine_option(&mut engine, option).unwrap();
        }
        let before = settings(&engine);

        with_mate(&mut engine);
        apply_engine_option(&mut engine, EngineOption::HashMb(1)).unwrap();
        assert!(engine.mate.is_some());

        apply_engine_option(&mut engine, EngineOption::HashMb(2)).unwrap();
        assert!(engine.mate.is_none());
        assert_eq!(engine.tt_size_mb, 2);
        engine.tt_size_mb = 1;
        assert_eq!(settings(&engine), before);
    }

    #[test]
    fn times_stay_within_what_the_time_manager_can_add() {
        assert_eq!(clamp_time_ms(-1), 0);
        assert_eq!(clamp_time_ms(60_000), 60_000);
        assert_eq!(clamp_time_ms(i64::MAX), MAX_TIME_MS);
        assert!(MAX_TIME_MS.checked_mul(3).is_some());
    }

    #[test]
    fn positions_with_two_kings_on_one_side_are_refused() {
        assert!(build_position("9/9/9/9/9/9/9/9/4KK3 b - 1", &[], None).is_err());
        assert!(build_position("4k4/9/9/9/9/9/9/9/4KK3 b - 1", &[], None).is_err());
    }

    #[test]
    fn single_move_checks_match_full_generation() {
        use rshogi_core::types::Square;
        use std::collections::HashSet;

        // 平手、王手と合駒、両王手、ピン、打ち歩詰め、持ち駒・成り・不成を照合する。
        for sfen in [
            "startpos",
            "k3r4/9/9/9/9/9/9/9/4K4 b BGP 1",
            "k3r4/9/9/9/9/9/2b6/9/4K4 b G 1",
            "k3r4/9/9/9/9/9/9/4G4/4K4 b - 1",
            "8k/7R1/8G/9/9/9/9/9/K8 b P 1",
            "l6nl/5+P1gk/2np1S3/p1p4Pp/3P2Sp1/1PPb2P1P/P5GS1/R8/LN4bKL w GR5pnsg 1",
        ] {
            let rights = Some(PassRightsInput { sente: 1, gote: 1 });
            let position = build_position(sfen, &[], rights).unwrap();
            let mut list = MoveList::new();
            generate_legal_allowing_missing_kings(&position, &mut list);
            let expected: HashSet<_> = list.iter().map(|m| m.raw()).collect();
            let check = |mv: Move| {
                assert_eq!(
                    is_legal_input(&position, mv),
                    expected.contains(&mv.raw()),
                    "{sfen} {mv:?}"
                );
            };
            check(Move::PASS);
            for to in Square::all() {
                for from in Square::all() {
                    check(Move::new_move(from, to, false));
                    check(Move::new_move(from, to, true));
                }
                for piece in [
                    PieceType::Pawn,
                    PieceType::Lance,
                    PieceType::Knight,
                    PieceType::Silver,
                    PieceType::Gold,
                    PieceType::Bishop,
                    PieceType::Rook,
                ] {
                    check(Move::new_drop(piece, to));
                }
            }
        }
    }

    #[test]
    fn moves_that_are_not_legal_leave_the_position_unchanged() {
        let mut engine = EngineState::new(1, 1);
        let start = engine.position.to_sfen();
        for moves in [
            ["7g7f", "zz"],
            ["7g7f", "5e5d"],
            ["7g7f", "7f7e"],
            ["7g7f", "pass"],
            ["7g7f", "B*5e"],
        ] {
            let moves = moves.map(String::from);
            assert!(
                apply_moves_to_engine(&mut engine, &moves).is_err(),
                "{moves:?}"
            );
            assert_eq!(engine.position.to_sfen(), start, "{moves:?}");
        }
        apply_moves_to_engine(&mut engine, &["7g7f".into(), "3c3d".into()]).unwrap();
        assert_ne!(engine.position.to_sfen(), start);
    }

    #[test]
    fn legal_drops_and_passes_are_accepted() {
        let mut tsume =
            build_position("4k4/9/4P4/9/9/9/9/9/9 b G2r2b3g4s4n4l17p 1", &[], None).unwrap();
        apply_move_to_position(&mut tsume, "G*5b").unwrap();

        let rights = Some(PassRightsInput { sente: 1, gote: 1 });
        let mut with_rights = build_position("startpos", &[], rights).unwrap();
        apply_move_to_position(&mut with_rights, "pass").unwrap();
    }

    #[test]
    fn a_refused_analysis_session_leaves_a_searcher_for_normal_search() {
        let mut engine = EngineState::new(1, 1);
        engine.default_multi_pv = 0;
        assert!(prepare_analysis_run(&mut engine, false, AnalysisBudget::Nodes(1)).is_err());
        assert!(engine.search_mut().is_ok());

        engine.default_multi_pv = 1;
        assert!(prepare_analysis_run(&mut engine, false, AnalysisBudget::Nodes(1)).is_ok());
    }

    #[test]
    fn analysis_resumes_only_until_released_or_a_position_is_loaded() {
        let _restore = RestoreEvaluator::capture();
        set_material_level(MaterialLevel::Lv1);
        on_large_stack(|| {
            let budget = AnalysisBudget::Nodes(2_000);
            let prepare =
                |resume| with_analysis_engine(|e| prepare_analysis_run(e, resume, budget));
            let run = |run_id| with_analysis_engine(|e| run_prepared_analysis(e, run_id));

            assert!(prepare(true).is_err());
            let (first, _) = prepare(false).unwrap();
            assert!(run(first + 1).is_err());
            assert_eq!(run(first).unwrap()["runId"], first);

            let (resumed, _) = prepare(true).unwrap();
            run(resumed).unwrap();

            release_analysis().unwrap();
            assert!(prepare(true).is_err());
            let (again, _) = prepare(false).unwrap();
            run(again).unwrap();

            load_position("startpos", None, None).unwrap();
            assert!(prepare(true).is_err());
            let (moved, _) = prepare(false).unwrap();
            run(moved).unwrap();
        });
    }

    #[test]
    fn stopping_takes_the_searcher_back_from_the_analysis() {
        let _restore = RestoreEvaluator::capture();
        set_material_level(MaterialLevel::Lv1);
        on_large_stack(|| {
            let budget = AnalysisBudget::Nodes(500);
            let (run_id, _) =
                with_analysis_engine(|e| prepare_analysis_run(e, false, budget)).unwrap();
            with_analysis_engine(|e| run_prepared_analysis(e, run_id)).unwrap();
            assert!(engine_state(|engine| engine.search.is_none()));

            stop();
            engine_state(|engine| {
                assert!(engine.search.is_some());
                assert!(engine.analysis.is_none());
                assert!(engine.analysis_run.is_none());
            });
            assert!(with_analysis_engine(|e| run_prepared_analysis(e, run_id)).is_err());
        });
    }

    #[test]
    fn calls_made_while_the_engine_is_in_use_are_refused() {
        let _restore = RestoreEvaluator::capture();
        set_material_level(MaterialLevel::Lv1);
        with_analysis_engine(|_| {
            assert_eq!(with_engine_mut(|_| Ok(())), Err(ENGINE_BUSY.to_string()));
            assert_eq!(load_model_bytes(&[]), Err(ENGINE_BUSY.to_string()));
            Ok(())
        })
        .unwrap();
        assert!(is_material_enabled());
    }

    #[test]
    #[cfg(feature = "dense-concat")]
    #[ignore = "NNUE_TEST_FILE に Threat 512 の配布モデルを指定する"]
    fn dense_concat_static_eval() {
        use rshogi_core::nnue::{AccumulatorStackVariant, evaluate_dispatch, get_network};
        let bytes = std::fs::read(std::env::var("NNUE_TEST_FILE").unwrap()).unwrap();
        let _restore = RestoreEvaluator::capture();
        let manual = nnue_settings::LayerStacksOptions {
            bucket_mode: "kingrank9".into(),
            progress_buckets: None,
            progress_coeff_base64: None,
        };
        assert!(nnue_settings::prepare_routing(&mut Cursor::new(&bytes), Some(&manual)).is_err());
        load_model_bytes(&bytes).unwrap();
        set_fv_scale_override(14);
        let network = get_network().unwrap();
        assert_eq!(network.layer_stack_bucket_spec().unwrap().num_buckets(), 16);
        for (moves, expected) in [
            ("", 42),
            ("7g7f 3c3d 2g2f", -58),
            ("2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 2e2d 2c2d 2h2d", -78),
        ] {
            let moves = moves
                .split_whitespace()
                .map(String::from)
                .collect::<Vec<_>>();
            let pos = build_position("startpos", &moves, None).unwrap();
            let mut stack = AccumulatorStackVariant::from_network(&network);
            assert_eq!(
                evaluate_dispatch(&pos, &mut stack, &mut None).raw(),
                expected
            );
        }
    }

    #[test]
    fn a_model_that_fails_to_load_keeps_the_current_evaluator() {
        let _restore = RestoreEvaluator::capture();
        set_material_level(MaterialLevel::Lv1);
        with_analysis_engine(|engine| {
            engine.default_multi_pv = 5;
            Ok(())
        })
        .unwrap();
        assert!(load_model_bytes(&[0; 64]).is_err());
        assert!(is_material_enabled());
        engine_state(|engine| {
            assert_eq!(engine.default_multi_pv, 5);
            assert!(engine.search.is_some());
        });
    }
}
