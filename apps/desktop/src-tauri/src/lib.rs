mod batch_engine;
mod command_error;
mod csa_builtin_engine;
mod csa_engine;
mod csa_game;
mod csa_session;
mod csa_sink;
mod csa_types;
mod engine_lock;
#[path = "../../../../packages/rust-core/shared/engine_options.rs"]
mod engine_options;
mod engine_store;
mod native_analysis;
mod nnue_file;
#[path = "../../../../packages/rust-core/shared/nnue_settings.rs"]
mod nnue_settings;
mod tools;
mod usi_engine;
#[path = "../../../../packages/rust-core/shared/yo_sfnn.rs"]
mod yo_sfnn;

/// integration test (`tests/csa_session_contract.rs`) から CSA 関連の internal
/// API を呼ぶための再エクスポート。production code から直接利用しない。
#[doc(hidden)]
pub mod test_support {
    pub use crate::EngineState;
    pub use crate::csa_builtin_engine::BuiltinEngineDriver;
    pub use crate::csa_session::run_csa_session;
    pub use crate::csa_sink::TauriEventSink;
    pub use crate::csa_types::{
        CsaConfig, CsaEngineConfig, CsaEngineType, CsaGameConfig, CsaReconnectConfig,
        CsaRecordConfig, CsaServerConfig, CsaSessionEvent, CsaSide, CsaTimeConfig,
    };
}

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use engine_options::{EngineOption, parse_engine_option};
use rshogi_core::eval::{self, MaterialLevel};
use rshogi_core::movegen::{MoveList, generate_legal_allowing_missing_kings};
use rshogi_core::nnue::{get_fv_scale_override, set_fv_scale_override};
use rshogi_core::position::{Position, SFEN_HIRATE};
use rshogi_core::search::{
    DEFAULT_EVAL_HASH_SIZE_MB, DEFAULT_MAX_MOVES_TO_DRAW, LimitsType, Search, SearchInfo,
    SearchResult, SearchUpdate, SearchUpdateOptions, SkillOptions, TimeOptions,
};
use rshogi_core::types::json::{BoardStateJson, ReplayResultJson, ReplayValidationJson};
use rshogi_core::types::{Color, Move, PieceType, Value};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State, Window};
use tauri_plugin_store::StoreExt;
use tokio::io::AsyncReadExt;
use uuid::Uuid;
use yo_sfnn::detect_format;

use command_error::{CommandError, ErrorCode};

const ENGINE_EVENT: &str = "engine://event";
const SEARCH_STACK_SIZE: usize = 64 * 1024 * 1024;

#[derive(Serialize, Clone)]
#[serde(tag = "type")]
enum EngineEvent {
    #[serde(rename = "info")]
    Info {
        depth: Option<u32>,
        seldepth: Option<u32>,
        nodes: Option<u64>,
        nps: Option<u64>,
        #[serde(rename = "timeMs")]
        time_ms: Option<u64>,
        #[serde(rename = "scoreCp")]
        score_cp: Option<i32>,
        #[serde(rename = "scoreMate")]
        score_mate: Option<i32>,
        multipv: Option<usize>,
        pv: Option<Vec<String>>,
        hashfull: Option<u32>,
        /// いま調べている根の手（USI の currmove）。`multipv` はその手を調べている本の番号。
        #[serde(rename = "currMove", skip_serializing_if = "Option::is_none")]
        curr_move: Option<String>,
        /// `curr_move` の通し番号（USI の currmovenumber。MultiPV の確定済みの本の数を含む）。
        #[serde(rename = "currMoveNumber", skip_serializing_if = "Option::is_none")]
        curr_move_number: Option<usize>,
    },
    #[serde(rename = "bestmove")]
    BestMove {
        #[serde(rename = "move")]
        mv: String,
        ponder: Option<String>,
    },
    #[serde(rename = "error")]
    Error { message: String },
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(Default)]
enum EngineStopMode {
    Cooperative,
    #[default]
    Terminate,
}

#[derive(Clone, Debug)]
struct EngineOptions {
    tt_size_mb: usize,
    multi_pv: usize,
    num_threads: usize,
    time_options: TimeOptions,
    skill_options: SkillOptions,
    max_moves_to_draw: i32,
    stop_mode: EngineStopMode,
}

impl Default for EngineOptions {
    fn default() -> Self {
        Self {
            tt_size_mb: 256,
            multi_pv: 1,
            num_threads: 1,
            time_options: TimeOptions::default(),
            skill_options: SkillOptions::default(),
            max_moves_to_draw: DEFAULT_MAX_MOVES_TO_DRAW,
            stop_mode: EngineStopMode::default(),
        }
    }
}

impl EngineOptions {
    fn apply_to_search(&self, search: &mut Search) {
        search.set_num_threads(self.num_threads);
        search.set_time_options(self.time_options);
        search.set_skill_options(self.skill_options);
        search.set_max_moves_to_draw(self.max_moves_to_draw);
    }

    fn update_from_init(&mut self, opts: &InitOptions) {
        if let Some(tt) = opts.tt_size_mb {
            self.tt_size_mb = tt.max(1);
        }
        if let Some(multi) = opts.multi_pv {
            self.multi_pv = multi.max(1);
        }
        if let Some(stop_mode) = opts.stop_mode {
            self.stop_mode = stop_mode;
        }
        if let Some(threads) = opts.threads {
            // TS 側でも 32 に clamp しているが、IPC 経由の極端な値に対する防御として上限を設ける
            self.num_threads = threads.clamp(1, 128);
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InitOptions {
    stop_mode: Option<EngineStopMode>,
    tt_size_mb: Option<usize>,
    multi_pv: Option<usize>,
    threads: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchLimitsInput {
    max_depth: Option<i32>,
    nodes: Option<u64>,
    btime_ms: Option<i64>,
    wtime_ms: Option<i64>,
    byoyomi_ms: Option<i64>,
    binc_ms: Option<i64>,
    winc_ms: Option<i64>,
    movetime_ms: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchParamsInput {
    limits: Option<SearchLimitsInput>,
    ponder: Option<bool>,
}

struct SearchTaskResult {
    search: Search,
}

struct ActiveSearch {
    handle: thread::JoinHandle<SearchTaskResult>,
    stop_flag: Arc<AtomicBool>,
    evaluation_finished: Arc<AtomicBool>,
}

/// CSA Builtin engine driver から共有する内蔵 search instance のラッパー。
///
/// 本 struct は Tauri の `State` 経由で `Arc<EngineState>` として注入され、
/// UI 経路 (`engine_search` 等) と CSA Builtin engine driver
/// (`csa_builtin_engine`) の双方が同じ instance を共有する。
#[doc(hidden)]
pub struct EngineState {
    pub(crate) inner: Mutex<EngineStateInner>,
    batch: Mutex<batch_engine::BatchEngines>,
    models: NnueRegistry,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Evaluator {
    material: Option<MaterialLevel>,
    fv_scale: i32,
}

impl Evaluator {
    fn current() -> Self {
        Self {
            material: eval::is_material_enabled().then(eval::get_material_level),
            fv_scale: get_fv_scale_override().unwrap_or(0),
        }
    }

    fn apply(self) {
        if self == Self::current() {
            return;
        }
        if let Some(level) = self.material {
            eval::set_material_level(level);
        } else {
            eval::disable_material();
        }
        set_fv_scale_override(self.fv_scale);
    }
}

#[doc(hidden)]
pub struct EngineStateInner {
    options: EngineOptions,
    eval_hash_size_mb: usize,
    cached_evaluator: Option<Evaluator>,
    pub(crate) position: Position,
    pub(crate) search: Option<Search>,
    active_search: Option<ActiveSearch>,
}

impl EngineStateInner {
    fn new() -> Self {
        Self::with_options(EngineOptions::default(), DEFAULT_EVAL_HASH_SIZE_MB)
    }

    fn with_options(options: EngineOptions, eval_hash_size_mb: usize) -> Self {
        let mut search = Search::new_with_eval_hash(options.tt_size_mb, eval_hash_size_mb);
        options.apply_to_search(&mut search);

        Self {
            options,
            eval_hash_size_mb,
            cached_evaluator: None,
            position: Position::new(),
            search: Some(search),
            active_search: None,
        }
    }

    pub(crate) fn create_search(&self) -> Search {
        let mut search =
            Search::new_with_eval_hash(self.options.tt_size_mb, self.eval_hash_size_mb);
        self.options.apply_to_search(&mut search);
        search
    }

    fn running(&self) -> bool {
        self.active_search
            .as_ref()
            .is_some_and(|active| !active.evaluation_finished.load(Ordering::Acquire))
    }

    fn reclaim_finished(&mut self) {
        if let Some(active) = self.active_search.as_ref()
            && active.handle.is_finished()
        {
            let active = self.active_search.take().unwrap();
            let result = active.handle.join();
            self.restore_search(result);
        }
    }

    fn restore_search(&mut self, result: thread::Result<SearchTaskResult>) {
        let search = match result {
            Ok(task) => task.search,
            Err(err) => {
                eprintln!("Engine search thread panicked: {err:?}");
                self.create_search()
            }
        };
        self.search = Some(search);
    }

    fn update_search_options(&mut self, previous_tt_size_mb: usize) {
        if let Some(search) = self.search.as_mut() {
            if self.options.tt_size_mb != previous_tt_size_mb {
                search.resize_tt(self.options.tt_size_mb);
            }
            self.options.apply_to_search(search);
        }
    }

    fn prepare_evaluator_cache(&mut self, evaluator: Evaluator) {
        if self.cached_evaluator != Some(evaluator) {
            self.clear_search_cache();
        }
        self.cached_evaluator = Some(evaluator);
    }

    fn clear_search_cache(&mut self) {
        self.cached_evaluator = None;
        if let Some(search) = self.search.as_mut() {
            search.clear_tt();
            search.clear_eval_hash();
        }
    }

    fn clear_for_model_change(&mut self) {
        if let Some(active) = self.active_search.take() {
            self.restore_search(active.handle.join());
        }
        if let Some(search) = &mut self.search {
            search.clear_tt();
            search.clear_eval_hash();
            search.clear_for_new_game();
        }
    }

    fn stop_and_reclaim(&mut self) {
        self.reclaim_finished();
        if let Some(active) = self.stop_active_search() {
            self.restore_search(active.handle.join());
        }
    }

    fn stop_active_search(&mut self) -> Option<ActiveSearch> {
        if let Some(active) = self.active_search.take() {
            active.stop_flag.store(true, Ordering::SeqCst);
            Some(active)
        } else {
            None
        }
    }
}

impl EngineState {
    fn new() -> Self {
        Self {
            inner: Mutex::new(EngineStateInner::new()),
            batch: Mutex::default(),
            models: NnueRegistry::default(),
        }
    }
}

impl Default for EngineState {
    fn default() -> Self {
        Self::new()
    }
}

fn emit_event(window: &Window, event: EngineEvent) {
    if let Err(err) = window.emit(ENGINE_EVENT, event) {
        eprintln!("Failed to emit engine event: {err:?}");
    }
}

fn mate_score(value: Value) -> Option<i32> {
    (value.is_mate_score() && value.raw().unsigned_abs() < Value::INFINITE.raw() as u32).then(
        || {
            let plies = value.mate_ply();
            if value.is_loss() { -plies } else { plies }
        },
    )
}

fn info_event(info: &SearchInfo) -> EngineEvent {
    let score_mate = mate_score(info.score);
    let score_cp = score_mate.is_none().then(|| info.score.raw());

    let pv = if info.pv.is_empty() {
        None
    } else {
        Some(info.pv.iter().map(|m| m.to_usi()).collect())
    };

    EngineEvent::Info {
        depth: Some(info.depth.max(0) as u32),
        seldepth: Some(info.sel_depth.max(0) as u32),
        nodes: Some(info.nodes),
        nps: Some(info.nps),
        time_ms: Some(info.time_ms),
        multipv: Some(info.multi_pv),
        pv,
        hashfull: Some(info.hashfull),
        score_cp,
        score_mate,
        curr_move: None,
        curr_move_number: None,
    }
}

/// 探索の途中経過（局面数・いま調べている手・MultiPV の本ごとの値）を出し始めるメインスレッドの局面数。
/// 浅い段は段の終わりの info で十分速く更新されるので、深い段だけで出す。
const SEARCH_UPDATE_MIN_NODES: u64 = 5_000_000;

/// 探索の途中経過を info にする。候補（評価値・読み筋）の無い info は、画面で「いま読んでいる段」の
/// 知らせとして扱う。
fn update_event(update: &SearchUpdate<'_>) -> EngineEvent {
    match update {
        SearchUpdate::Progress(status) => EngineEvent::Info {
            depth: Some(status.depth.max(0) as u32),
            seldepth: None,
            nodes: Some(status.nodes),
            nps: Some(status.nps),
            time_ms: Some(status.time_ms),
            score_cp: None,
            score_mate: None,
            multipv: None,
            pv: None,
            hashfull: None,
            curr_move: None,
            curr_move_number: None,
        },
        SearchUpdate::CurrMove(curr) => EngineEvent::Info {
            depth: Some(curr.depth.max(0) as u32),
            seldepth: None,
            nodes: None,
            nps: None,
            time_ms: None,
            score_cp: None,
            score_mate: None,
            multipv: Some(curr.multi_pv),
            pv: None,
            hashfull: None,
            curr_move: Some(curr.mv.to_usi()),
            curr_move_number: Some(curr.number),
        },
        SearchUpdate::PvLine(info) => info_event(info),
    }
}

fn bestmove_event(result: &SearchResult) -> EngineEvent {
    let mv = if result.best_move == Move::NONE {
        "resign".to_string()
    } else {
        result.best_move.to_usi()
    };
    let ponder = if result.ponder_move == Move::NONE {
        None
    } else {
        Some(result.ponder_move.to_usi())
    };

    EngineEvent::BestMove { mv, ponder }
}

/// いま調べている手の知らせを送る最短の間隔。根の手ごとに届くので、そのまま送ると IPC が多くなる。
const CURR_MOVE_INTERVAL: Duration = Duration::from_millis(100);

/// いま調べている手の知らせを、送る間隔が `CURR_MOVE_INTERVAL` 以上になるよう間引く。間引いた最新の分は、
/// 間隔が過ぎていれば次の進み具合・本の値の前に送る（進み具合は一定間隔で届くので、長く遅れない）。
#[derive(Default)]
struct UpdateThrottle {
    last_curr_move: Option<Instant>,
    pending_curr_move: Option<EngineEvent>,
}

impl UpdateThrottle {
    fn accept(&mut self, update: &SearchUpdate<'_>, now: Instant) -> Vec<EngineEvent> {
        let event = update_event(update);
        let due = self
            .last_curr_move
            .is_none_or(|last| now.duration_since(last) >= CURR_MOVE_INTERVAL);
        if matches!(update, SearchUpdate::CurrMove(_)) {
            if !due {
                self.pending_curr_move = Some(event);
                return Vec::new();
            }
            self.last_curr_move = Some(now);
            self.pending_curr_move = None;
            return vec![event];
        }
        let mut events = Vec::with_capacity(2);
        if due && let Some(pending) = self.pending_curr_move.take() {
            self.last_curr_move = Some(now);
            events.push(pending);
        }
        events.push(event);
        events
    }
}

fn send_shared_event<F: Fn(EngineEvent)>(target: &Mutex<F>, event: EngineEvent) {
    let emit = target
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    emit(event);
}

fn spawn_search(
    search: Search,
    mut position: Position,
    limits: LimitsType,
    emit: impl Fn(EngineEvent) + Send + 'static,
) -> Result<ActiveSearch, String> {
    let stop_flag = search.stop_flag();
    search.reset_flags();

    let evaluation_finished = Arc::new(AtomicBool::new(false));
    let finished = Arc::clone(&evaluation_finished);
    let handle = thread::Builder::new()
        .name("engine-search".into())
        .stack_size(SEARCH_STACK_SIZE)
        .spawn(move || {
            // 送り先は本の値・途中経過・bestmove の 3 か所から呼ぶが、`Sync` でないので `Arc` だけでは共有
            // できない。Mutex に入れて共有する（どれも探索のこのスレッドから順に呼ぶので待たない）。
            let shared = Arc::new(Mutex::new(emit));
            let emit = {
                let shared = Arc::clone(&shared);
                move |event: EngineEvent| send_shared_event(&shared, event)
            };
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let mut search = search;
                // 局面の読み込み時と探索時で評価設定が異なると、盤面の利きが未更新のことがある。
                position.pause_board_effects(false);
                let update_target = Arc::clone(&shared);
                let mut updates = UpdateThrottle::default();
                let result = search.go_with_updates(
                    &mut position,
                    limits,
                    Some(|info: &SearchInfo| emit(info_event(info))),
                    SearchUpdateOptions {
                        min_nodes: SEARCH_UPDATE_MIN_NODES,
                        ..SearchUpdateOptions::default()
                    },
                    move |update: &SearchUpdate<'_>| {
                        for event in updates.accept(update, Instant::now()) {
                            send_shared_event(&update_target, event);
                        }
                    },
                );
                (search, result)
            }));
            finished.store(true, Ordering::Release);
            match result {
                Ok((search, result)) => {
                    emit(bestmove_event(&result));
                    SearchTaskResult { search }
                }
                Err(panic) => {
                    emit(EngineEvent::Error {
                        message: "Engine search panicked".to_string(),
                    });
                    std::panic::resume_unwind(panic);
                }
            }
        })
        .map_err(|e| format!("Failed to spawn search thread: {e}"))?;

    Ok(ActiveSearch {
        handle,
        stop_flag,
        evaluation_finished,
    })
}

fn validate_search_position(position: &Position) -> Result<(), String> {
    let has_king = |color| !position.pieces(color, PieceType::King).is_empty();
    if has_king(Color::Black) && has_king(Color::White) {
        return Ok(());
    }
    Err("cannot search a position without both kings".to_string())
}

/// パス権設定
#[derive(Clone, Debug, Deserialize)]
struct PassRightsInput {
    sente: u8,
    gote: u8,
}

fn parse_position(
    sfen: &str,
    moves: Option<Vec<String>>,
    pass_rights: Option<PassRightsInput>,
) -> Result<Position, String> {
    parse_position_moves(
        sfen,
        moves.iter().flatten().map(String::as_str),
        pass_rights,
    )
}

fn parse_position_moves<'a>(
    sfen: &str,
    moves: impl Iterator<Item = &'a str>,
    pass_rights: Option<PassRightsInput>,
) -> Result<Position, String> {
    let mut position = Position::new();

    if sfen.trim() == "startpos" {
        position
            .set_sfen(SFEN_HIRATE)
            .map_err(|e| format!("Failed to set startpos: {e}"))?;
    } else {
        position
            .set_sfen(sfen)
            .map_err(|e| format!("Failed to parse SFEN: {e}"))?;
    }

    // 合法手の生成は各色の玉が 1 枚までであることを前提にする。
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
        let parsed =
            Move::from_usi_strict(mv).ok_or_else(|| format!("Invalid move in position: {mv}"))?;
        let mut legal = MoveList::new();
        generate_legal_allowing_missing_kings(&position, &mut legal);
        if !legal
            .iter()
            .any(|candidate| candidate.raw() == parsed.raw())
        {
            return Err(format!("Illegal move in position: {mv}"));
        }
        position.do_move_allowing_missing_kings(parsed);
    }

    Ok(position)
}

fn build_limits(params: &SearchParamsInput, options: &EngineOptions) -> LimitsType {
    let mut limits = LimitsType::default();
    limits.set_start_time();

    eprintln!("build_limits: params.limits = {:?}", params.limits);

    if let Some(limits_input) = &params.limits {
        if let Some(depth) = limits_input.max_depth {
            eprintln!("build_limits: setting depth = {}", depth);
            limits.depth = depth;
        }
        if let Some(nodes) = limits_input.nodes {
            eprintln!("build_limits: setting nodes = {}", nodes);
            limits.nodes = nodes;
        }
        if let Some(btime) = limits_input.btime_ms {
            limits.time[Color::Black.index()] = btime;
        }
        if let Some(wtime) = limits_input.wtime_ms {
            limits.time[Color::White.index()] = wtime;
        }
        if let Some(byoyomi) = limits_input.byoyomi_ms {
            eprintln!("build_limits: setting byoyomi = {}", byoyomi);
            limits.byoyomi = [byoyomi; Color::NUM];
            eprintln!(
                "build_limits: after setting, limits.byoyomi = {:?}",
                limits.byoyomi
            );
        }
        if let Some(binc) = limits_input.binc_ms {
            limits.inc[Color::Black.index()] = binc;
        }
        if let Some(winc) = limits_input.winc_ms {
            limits.inc[Color::White.index()] = winc;
        }
        if let Some(movetime) = limits_input.movetime_ms {
            eprintln!("build_limits: setting movetime = {}", movetime);
            limits.movetime = movetime;
        }
    }

    limits.ponder = params.ponder.unwrap_or(false);
    limits.multi_pv = options.multi_pv;

    eprintln!(
        "build_limits: final limits -> depth={}, nodes={}, time={:?}, byoyomi={:?}, movetime={}, ponder={}",
        limits.depth, limits.nodes, limits.time, limits.byoyomi, limits.movetime, limits.ponder
    );

    limits
}

fn apply_engine_option(
    inner: &mut EngineStateInner,
    name: &str,
    value: &serde_json::Value,
) -> Result<(), String> {
    if let Some(option) = parse_engine_option(name, value)? {
        apply_parsed_engine_option(inner, option);
    }
    Ok(())
}

fn apply_parsed_engine_option(inner: &mut EngineStateInner, option: EngineOption) {
    let previous_tt_size_mb = inner.options.tt_size_mb;
    let options = &mut inner.options;
    match option {
        EngineOption::HashMb(size_mb) => options.tt_size_mb = size_mb,
        EngineOption::Threads(n) => options.num_threads = n,
        EngineOption::MultiPv(n) => options.multi_pv = n,
        EngineOption::NetworkDelay(v) => options.time_options.network_delay = v,
        EngineOption::NetworkDelay2(v) => options.time_options.network_delay2 = v,
        EngineOption::MinimumThinkingTime(v) => options.time_options.minimum_thinking_time = v,
        EngineOption::SlowMover(v) => options.time_options.slow_mover = v,
        EngineOption::UsiPonder(v) => options.time_options.usi_ponder = v,
        EngineOption::StochasticPonder(v) => options.time_options.stochastic_ponder = v,
        EngineOption::SkillLevel(v) => options.skill_options.skill_level = v,
        EngineOption::UciLimitStrength(v) => options.skill_options.uci_limit_strength = v,
        EngineOption::UciElo(v) => options.skill_options.uci_elo = v,
        EngineOption::MaxMovesToDraw(v) => {
            options.max_moves_to_draw = if v > 0 { v } else { DEFAULT_MAX_MOVES_TO_DRAW };
        }
        EngineOption::FvScale(scale) => {
            set_fv_scale_override(scale);
            inner.clear_search_cache();
        }
        EngineOption::MaterialLevel(level) => {
            rshogi_core::eval::set_material_level(level);
            inner.clear_search_cache();
        }
    }

    inner.update_search_options(previous_tt_size_mb);
}

#[cfg(test)]
mod engine_option_tests {
    use super::*;
    use engine_options::{Expected, parity_cases};

    fn small_engine() -> EngineStateInner {
        let options = EngineOptions {
            tt_size_mb: 1,
            ..EngineOptions::default()
        };
        EngineStateInner::with_options(options, 0)
    }

    /// 探索器に渡った値を読む。置換表の大きさと MultiPV は探索器が持たないので、設定から読む。
    fn read_back(inner: &EngineStateInner, option: EngineOption) -> EngineOption {
        let search = inner.search.as_ref().unwrap();
        let time = search.time_options();
        let skill = search.skill_options();
        match option {
            EngineOption::HashMb(_) => EngineOption::HashMb(inner.options.tt_size_mb),
            EngineOption::Threads(_) => EngineOption::Threads(search.num_threads()),
            EngineOption::MultiPv(_) => EngineOption::MultiPv(inner.options.multi_pv),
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
                assert!(eval::is_material_enabled());
                EngineOption::MaterialLevel(eval::get_material_level())
            }
        }
    }

    fn settings(inner: &EngineStateInner) -> String {
        let search = inner.search.as_ref().unwrap();
        format!(
            "{:?} {} {:?} {:?} {} {:?}",
            inner.options,
            search.num_threads(),
            search.time_options(),
            search.skill_options(),
            search.max_moves_to_draw(),
            Evaluator::current()
        )
    }

    struct RestoreEvaluator(Evaluator);

    impl Drop for RestoreEvaluator {
        fn drop(&mut self) {
            self.0.apply();
        }
    }

    #[test]
    fn options_give_the_same_result_as_the_wasm_engine() {
        let _guard = crate::batch_engine::tests::EVALUATOR_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _restore = RestoreEvaluator(Evaluator::current());
        for (name, value, expected) in parity_cases() {
            let mut inner = small_engine();
            let before = settings(&inner);
            let result = apply_engine_option(&mut inner, name, &value);
            match expected {
                Expected::Applied(option) => {
                    assert_eq!(result, Ok(()), "{name}={value}");
                    assert_eq!(read_back(&inner, option), option, "{name}={value}");
                }
                Expected::Ignored => {
                    assert_eq!(result, Ok(()), "{name}={value}");
                    assert_eq!(settings(&inner), before, "{name}={value}");
                }
                Expected::Rejected => {
                    assert!(result.is_err(), "{name}={value} should be rejected");
                    assert_eq!(settings(&inner), before, "{name}={value}");
                }
            }
        }
    }
}

// ロックを握った処理が panic してロックが壊れても、以後の操作をすべて失敗させずに続ける。
// 呼び出し側が `?` でつないでいるので Result の形は残す。
fn lock_engine<T>(mutex: &Mutex<T>) -> Result<std::sync::MutexGuard<'_, T>, String> {
    Ok(mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner))
}

fn stop_active_search(state: &EngineState) -> Result<(), String> {
    let mut inner = lock_engine(&state.inner)?;
    inner.stop_and_reclaim();
    Ok(())
}

#[tauri::command]
fn csa_engine_lock_status(lock: State<'_, Arc<engine_lock::EngineLock>>) -> Result<bool, String> {
    Ok(lock.is_locked())
}

// NNUE の初期化前に駒得を切ると、探索に使える評価関数がなくなる。
pub(crate) fn restore_nnue_eval() {
    if rshogi_core::nnue::is_nnue_initialized() {
        rshogi_core::eval::disable_material();
    }
}

#[tauri::command]
fn engine_init(
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
    opts: Option<serde_json::Value>,
) -> Result<(), CommandError> {
    let _admission = lock.available()?;
    lock_engine(&state.batch)?.require_idle()?;
    stop_active_search(&state)?;

    let parsed_opts: Option<InitOptions> = if let Some(opts) = opts {
        Some(
            serde_json::from_value(opts)
                .map_err(|e| format!("Invalid engine init options: {e}"))?,
        )
    } else {
        None
    };

    let mut inner = lock_engine(&state.inner)?;

    inner.reclaim_finished();
    let previous_tt_size_mb = inner.options.tt_size_mb;
    if let Some(opts) = parsed_opts.as_ref() {
        inner.options.update_from_init(opts);
    }

    // 評価を選んだクライアントは探索の要求ごとに当て直すが、評価を載せない要求は全体の設定で読む。
    // 別の画面が駒得で読んだ設定を、その要求に持ち越さないよう NNUE へ戻す。
    restore_nnue_eval();

    if inner.search.is_none() {
        inner.search = Some(inner.create_search());
    } else {
        inner.update_search_options(previous_tt_size_mb);
    }
    inner.clear_search_cache();

    let mut position = Position::new();
    position
        .set_sfen(SFEN_HIRATE)
        .map_err(|e| format!("Failed to set startpos: {e}"))?;
    inner.position = position;

    Ok(())
}

#[tauri::command]
fn engine_position(
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
    sfen: String,
    moves: Option<Vec<String>>,
    pass_rights: Option<PassRightsInput>,
) -> Result<(), CommandError> {
    let _admission = lock.available()?;
    eprintln!(
        "engine_position: sfen={}, moves={:?}, passRights={:?}",
        sfen, moves, pass_rights
    );
    let position = parse_position(&sfen, moves, pass_rights)?;

    eprintln!("engine_position: resulting SFEN = {}", position.to_sfen());

    let mut inner = lock_engine(&state.inner)?;
    inner.reclaim_finished();
    inner.position = position;

    Ok(())
}

#[tauri::command]
fn engine_option(
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
    name: String,
    value: serde_json::Value,
) -> Result<(), CommandError> {
    let _admission = lock.available()?;
    lock_engine(&state.batch)?.require_idle()?;
    stop_active_search(&state)?;

    let mut inner = lock_engine(&state.inner)?;
    inner.reclaim_finished();
    Ok(apply_engine_option(&mut inner, &name, &value)?)
}

#[tauri::command]
fn engine_search(
    evaluator: Option<SearchEvaluator>,
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    window: Window,
    state: State<'_, Arc<EngineState>>,
    params: serde_json::Value,
) -> Result<(), CommandError> {
    let _admission = lock.available()?;

    eprintln!("engine_search: received params = {}", params);

    let search_params: SearchParamsInput = match serde_json::from_value(params.clone()) {
        Ok(value) => value,
        Err(err) => {
            eprintln!("engine_search: deserialization error: {}", err);
            let message = format!("Invalid search params: {err}");
            emit_event(
                &window,
                EngineEvent::Error {
                    message: message.clone(),
                },
            );
            return Err(message.into());
        }
    };

    eprintln!("engine_search: parsed params = {:?}", search_params);

    let (position, options, search) = {
        let mut batch = lock_engine(&state.batch)?;
        let mut inner = lock_engine(&state.inner)?;
        prepare_main_search(
            &mut inner,
            &mut batch,
            &state.models,
            evaluator,
            NnueModel::load,
        )?;
        if let Err(message) = validate_search_position(&inner.position) {
            emit_event(
                &window,
                EngineEvent::Error {
                    message: message.clone(),
                },
            );
            return Err(message.into());
        }
        let position = inner.position.clone();
        let options = inner.options.clone();
        let search = inner.search.take().unwrap_or_else(|| inner.create_search());
        (position, options, search)
    };

    eprintln!("engine_search: position SFEN = {}", position.to_sfen());

    let limits = build_limits(&search_params, &options);
    // Emit a starter info so the UI can confirm subscription before search results arrive.
    emit_event(
        &window,
        EngineEvent::Info {
            depth: Some(0),
            seldepth: None,
            nodes: Some(0),
            nps: None,
            time_ms: None,
            multipv: Some(options.multi_pv),
            pv: None,
            hashfull: None,
            score_cp: None,
            score_mate: None,
            curr_move: None,
            curr_move_number: None,
        },
    );
    let event_window = window.clone();
    let active_search = match spawn_search(search, position, limits, move |event| {
        emit_event(&event_window, event);
    }) {
        Ok(active) => active,
        Err(err) => {
            emit_event(
                &window,
                EngineEvent::Error {
                    message: err.clone(),
                },
            );
            let mut inner = lock_engine(&state.inner)?;
            inner.search = Some(inner.create_search());
            return Err(err.into());
        }
    };

    let mut inner = lock_engine(&state.inner)?;
    inner.active_search = Some(active_search);

    Ok(())
}

#[tauri::command]
fn engine_stop(
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), CommandError> {
    // フロントエンドからの直接停止を禁止。CSA セッション内部は stop_active_search() を直接呼ぶ。
    let _admission = lock.available()?;
    eprintln!("engine_stop: requested");
    Ok(stop_active_search(&state)?)
}

#[tauri::command]
fn engine_legal_moves(
    sfen: String,
    moves: Option<Vec<String>>,
    pass_rights: Option<PassRightsInput>,
) -> Result<Vec<String>, String> {
    let position = parse_position(&sfen, moves, pass_rights)?;
    let mut list = MoveList::new();
    generate_legal_allowing_missing_kings(&position, &mut list);
    let usi_moves = list.as_slice().iter().map(|mv| mv.to_usi()).collect();
    Ok(usi_moves)
}

/// Thread information for debugging parallel search
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ThreadInfoResponse {
    /// Number of threads currently configured
    active_threads: usize,
    /// Maximum threads allowed (hardware concurrency)
    max_threads: usize,
    /// Whether threaded execution is available (always true for native)
    threaded_available: bool,
    /// Hardware concurrency reported by the system
    hardware_concurrency: usize,
}

#[tauri::command]
fn engine_record_options(
    state: State<'_, Arc<EngineState>>,
    worker_id: Option<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    let options = if let Some(id) = worker_id {
        lock_engine(&state.batch)?.worker_options(&id)?.clone()
    } else {
        lock_engine(&state.inner)?.options.clone()
    };
    Ok([
        ("Threads".into(), options.num_threads.to_string()),
        ("USI_Hash".into(), options.tt_size_mb.to_string()),
        ("MultiPV".into(), options.multi_pv.to_string()),
    ]
    .into())
}

#[tauri::command]
fn engine_thread_info(
    state: State<'_, Arc<EngineState>>,
    worker_id: Option<String>,
) -> Result<ThreadInfoResponse, String> {
    let active_threads = if let Some(worker_id) = worker_id {
        lock_engine(&state.batch)?
            .worker_options(&worker_id)?
            .num_threads
    } else {
        lock_engine(&state.inner)?.options.num_threads
    };

    let hardware_concurrency = available_logical_cpus();

    Ok(ThreadInfoResponse {
        active_threads,
        max_threads: hardware_concurrency,
        threaded_available: true,
        hardware_concurrency,
    })
}

fn available_logical_cpus() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
}

fn get_initial_board_impl() -> Result<BoardStateJson, String> {
    Ok(Position::initial_board_json())
}

fn parse_sfen_to_board_impl(sfen: String) -> Result<BoardStateJson, String> {
    Position::parse_sfen_to_json(&sfen)
}

fn board_to_sfen_impl(board: BoardStateJson) -> Result<String, String> {
    let pos = Position::from_board_state_json(&board)?;
    Ok(pos.to_sfen())
}

fn engine_replay_moves_strict_impl(
    sfen: String,
    moves: Vec<String>,
    pass_rights: Option<PassRightsInput>,
) -> Result<ReplayResultJson, String> {
    let pass_rights_tuple = pass_rights.map(|pr| (pr.sente, pr.gote));
    Position::replay_moves_strict(&sfen, &moves, pass_rights_tuple)
}

#[tauri::command]
fn get_initial_board() -> Result<BoardStateJson, String> {
    get_initial_board_impl()
}

#[tauri::command]
fn parse_sfen_to_board(sfen: String) -> Result<BoardStateJson, String> {
    parse_sfen_to_board_impl(sfen)
}

#[tauri::command]
fn board_to_sfen(board: BoardStateJson) -> Result<String, String> {
    board_to_sfen_impl(board)
}

#[tauri::command]
fn engine_replay_moves_strict(
    sfen: String,
    moves: Vec<String>,
    pass_rights: Option<PassRightsInput>,
) -> Result<ReplayResultJson, String> {
    engine_replay_moves_strict_impl(sfen, moves, pass_rights)
}

#[tauri::command]
fn engine_validate_moves_strict(
    sfen: String,
    moves: Vec<String>,
    pass_rights: Option<PassRightsInput>,
) -> Result<ReplayValidationJson, String> {
    let pass_rights_tuple = pass_rights.map(|pr| (pr.sente, pr.gote));
    Position::validate_moves_strict(&sfen, &moves, pass_rights_tuple)
}

#[cfg(test)]
#[test]
fn validate_moves_strict_command_returns_only_prefix_count_and_error() {
    let checked = engine_validate_moves_strict(
        "startpos".into(),
        ["7g7f", "pass", "2g2f", "pass", "bad"]
            .map(String::from)
            .into(),
        Some(PassRightsInput { sente: 1, gote: 1 }),
    )
    .unwrap();
    assert_eq!(
        serde_json::to_value(checked).unwrap(),
        serde_json::json!({ "appliedCount": 3, "error": "illegal move: pass" })
    );
    assert!(engine_validate_moves_strict("bad SFEN".into(), vec![], None).is_err());
    assert!(engine_validate_moves_strict("startpos".into(), vec!["bad".into()], None).is_err());
}

// テスト用にコマンド実装を公開
pub fn get_initial_board_for_test() -> Result<BoardStateJson, String> {
    get_initial_board_impl()
}

pub fn parse_sfen_to_board_for_test(sfen: String) -> Result<BoardStateJson, String> {
    parse_sfen_to_board_impl(sfen)
}

pub fn board_to_sfen_for_test(board: BoardStateJson) -> Result<String, String> {
    board_to_sfen_impl(board)
}

// ============================================================
// NNUE ファイル管理
// ============================================================

/// NNUE ファイルの保存ディレクトリを取得
fn get_nnue_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .expect("failed to get app data dir")
        .join("nnue")
}

fn validate_nnue_id(id: &str) -> Result<String, String> {
    let parsed = Uuid::parse_str(id).map_err(|_| "Invalid NNUE id".to_string())?;
    let normalized = parsed.to_string();
    if !id.eq_ignore_ascii_case(&normalized) {
        return Err("Invalid NNUE id".to_string());
    }
    Ok(normalized)
}

fn nnue_path_with_id(app: &AppHandle, normalized_id: &str, ext: &str) -> PathBuf {
    get_nnue_dir(app).join(format!("{normalized_id}.{ext}"))
}

fn ensure_path_within_dir(dir: &Path, path: &Path) -> Result<(), String> {
    let dir = dir
        .canonicalize()
        .map_err(|e| format!("Failed to resolve NNUE base dir: {e}"))?;
    let path = path
        .canonicalize()
        .map_err(|e| format!("Failed to resolve NNUE path: {e}"))?;
    if !path.starts_with(&dir) {
        return Err("NNUE path escapes base dir".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        Color, EngineOptions, SearchLimitsInput, SearchParamsInput, build_limits,
        ensure_path_within_dir, loaded_nnue_key, nnue_settings, validate_nnue_id,
    };
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn engine_event_matches_the_desktop_listener_contract() {
        let events: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../packages/engine-tauri/fixtures/ipc-events.json"
        ))
        .unwrap();
        assert_eq!(super::ENGINE_EVENT, events["engine"]);
    }

    #[test]
    fn parse_position_checks_each_move_and_preserves_study_rules() {
        use super::{PassRightsInput, parse_position};

        for invalid in ["5e5d", "7f7e", "pass", "0000", "none", "B*5e", "3c3dx"] {
            let moves = vec!["7g7f".into(), invalid.into()];
            assert!(
                parse_position("startpos", Some(moves), None).is_err(),
                "{invalid}"
            );
        }
        assert!(parse_position("9/9/9/9/9/9/9/9/4KK3 b - 1", None, None).is_err());

        let rights = Some(PassRightsInput { sente: 1, gote: 1 });
        let mut moves = vec!["pass".into(), "0000".into()];
        let passed = parse_position("startpos", Some(moves.clone()), rights.clone()).unwrap();
        assert!(!passed.can_pass());
        moves.push("pass".into());
        assert!(parse_position("startpos", Some(moves), rights).is_err());

        let tsume = "4k4/9/4P4/9/9/9/9/9/9 b G2r2b3g4s4n4l17p 1";
        let after = parse_position(tsume, Some(vec!["G*5b".into()]), None).unwrap();
        assert!(after.to_sfen().starts_with("4k4/4G4/4P4/"));
    }

    #[test]
    fn lock_engine_recovers_a_poisoned_lock() {
        let mutex = std::sync::Mutex::new(1);
        let _ = std::panic::catch_unwind(|| {
            let _guard = mutex.lock().unwrap();
            panic!("poison");
        });
        assert!(mutex.is_poisoned());
        assert_eq!(*super::lock_engine(&mutex).unwrap(), 1);
    }

    #[test]
    fn search_updates_become_info_events() {
        use super::{EngineEvent, SearchUpdate, update_event};
        use rshogi_core::search::{CurrMove, SearchStatus};
        use rshogi_core::types::Move;

        let curr = update_event(&SearchUpdate::CurrMove(CurrMove {
            depth: 21,
            mv: Move::from_usi_strict("7g7f").expect("legal USI move"),
            number: 5,
            multi_pv: 2,
        }));
        let json = serde_json::to_value(&curr).expect("serializable");
        assert_eq!(json["currMove"], "7g7f");
        assert_eq!(json["currMoveNumber"], 5);
        assert_eq!(json["multipv"], 2);
        assert_eq!(json["depth"], 21);
        assert!(json["scoreCp"].is_null() && json["pv"].is_null());

        let progress = update_event(&SearchUpdate::Progress(SearchStatus {
            depth: 22,
            nodes: 12_000_000,
            time_ms: 4_000,
            nps: 3_000_000,
        }));
        let json = serde_json::to_value(&progress).expect("serializable");
        assert_eq!(json["nodes"], 12_000_000);
        assert_eq!(json["timeMs"], 4_000);
        // 調べている手の無い info には、その項目を出さない。
        assert!(json.get("currMove").is_none());
        assert!(matches!(progress, EngineEvent::Info { .. }));
    }

    #[test]
    fn curr_move_updates_are_thinned_and_flushed_before_other_updates() {
        use super::{EngineEvent, SearchUpdate, UpdateThrottle};
        use rshogi_core::search::{CurrMove, SearchStatus};
        use rshogi_core::types::Move;
        use std::time::{Duration, Instant};

        let curr = |mv: &str| {
            SearchUpdate::CurrMove(CurrMove {
                depth: 21,
                mv: Move::from_usi_strict(mv).expect("legal USI move"),
                number: 1,
                multi_pv: 1,
            })
        };
        let curr_move_of = |event: &EngineEvent| match event {
            EngineEvent::Info { curr_move, .. } => curr_move.clone(),
            _ => None,
        };
        let start = Instant::now();
        let mut throttle = UpdateThrottle::default();
        assert_eq!(throttle.accept(&curr("7g7f"), start).len(), 1);
        // 間隔より短く届いた分は送らずに持つ（最新の 1 件だけ）。
        assert!(
            throttle
                .accept(&curr("2g2f"), start + Duration::from_millis(10))
                .is_empty()
        );
        assert!(
            throttle
                .accept(&curr("5g5f"), start + Duration::from_millis(20))
                .is_empty()
        );
        let progress = SearchUpdate::Progress(SearchStatus {
            depth: 21,
            nodes: 6_000_000,
            time_ms: 2_000,
            nps: 3_000_000,
        });
        // 間隔が過ぎる前の進み具合では、持っている手を送らない。
        let events = throttle.accept(&progress, start + Duration::from_millis(30));
        assert_eq!(events.len(), 1);
        assert_eq!(curr_move_of(&events[0]), None);
        // 間隔が過ぎた次の進み具合の前に、持っていた最新の手を送る。
        let events = throttle.accept(&progress, start + Duration::from_millis(150));
        assert_eq!(events.len(), 2);
        assert_eq!(curr_move_of(&events[0]).as_deref(), Some("5g5f"));
        // 送った時刻から数えるので、すぐ次の手は持つ。
        let soon = throttle.accept(&curr("2g2f"), start + Duration::from_millis(200));
        assert!(soon.is_empty());
        let later = throttle.accept(&curr("2g2f"), start + Duration::from_millis(260));
        assert_eq!(later.len(), 1);
    }

    fn unique_temp_dir(prefix: &str) -> PathBuf {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time before unix epoch")
            .as_nanos();
        std::env::temp_dir().join(format!("{prefix}-{nanos}-{n}"))
    }

    #[test]
    fn build_limits_maps_sente_and_gote_time() {
        let params = SearchParamsInput {
            limits: Some(SearchLimitsInput {
                max_depth: None,
                nodes: None,
                btime_ms: Some(12_000),
                wtime_ms: Some(6_500),
                byoyomi_ms: Some(1_000),
                binc_ms: None,
                winc_ms: None,
                movetime_ms: None,
            }),
            ponder: Some(false),
        };

        let limits = build_limits(&params, &EngineOptions::default());

        assert_eq!(limits.time[Color::Black.index()], 12_000);
        assert_eq!(limits.time[Color::White.index()], 6_500);
        assert_eq!(limits.byoyomi, [1_000; Color::NUM]);
    }

    #[test]
    fn build_limits_maps_fischer_increment_per_side() {
        let params = SearchParamsInput {
            limits: Some(SearchLimitsInput {
                max_depth: None,
                nodes: None,
                btime_ms: Some(60_000),
                wtime_ms: Some(55_000),
                byoyomi_ms: None,
                binc_ms: Some(1_000),
                winc_ms: Some(2_000),
                movetime_ms: None,
            }),
            ponder: Some(false),
        };

        let limits = build_limits(&params, &EngineOptions::default());

        assert_eq!(limits.inc[Color::Black.index()], 1_000);
        assert_eq!(limits.inc[Color::White.index()], 2_000);
        assert_eq!(limits.byoyomi, [0; Color::NUM]);
    }

    #[test]
    fn nnue_load_requires_idle_only_for_a_new_key() {
        for loaded in [None, Some("a")] {
            assert_eq!(super::needs_nnue_load(loaded, "b", false), Ok(true));
            assert_eq!(
                super::needs_nnue_load(loaded, "b", true).map_err(|error| error.code()),
                Err(Some(super::ErrorCode::EvaluatorInUse))
            );
        }
        for running in [false, true] {
            assert_eq!(super::needs_nnue_load(Some("a"), "a", running), Ok(false));
        }
    }

    #[test]
    fn loaded_nnue_key_distinguishes_id_and_routing() {
        let id = "550e8400-e29b-41d4-a716-446655440000";
        let other = "550e8400-e29b-41d4-a716-446655440001";
        let routing = |mode: &str| nnue_settings::LayerStacksOptions {
            bucket_mode: mode.to_string(),
            progress_buckets: None,
            progress_coeff_base64: None,
        };
        let king = routing("kingrank9");
        let progress = routing("progress8kpabs");

        assert_eq!(loaded_nnue_key(id, None), loaded_nnue_key(id, None));
        assert_eq!(
            loaded_nnue_key(id, Some(&king)),
            loaded_nnue_key(id, Some(&king.clone()))
        );
        assert_ne!(loaded_nnue_key(id, None), loaded_nnue_key(other, None));
        assert_ne!(loaded_nnue_key(id, None), loaded_nnue_key(id, Some(&king)));
        assert_ne!(
            loaded_nnue_key(id, Some(&king)),
            loaded_nnue_key(id, Some(&progress))
        );
    }

    #[test]
    fn validate_nnue_id_accepts_canonical_uuid() {
        let id = "550e8400-e29b-41d4-a716-446655440000";
        let result = validate_nnue_id(id).expect("expected valid uuid");
        assert_eq!(result, id);
    }

    #[test]
    fn validate_nnue_id_normalizes_case() {
        let id = "550E8400-E29B-41D4-A716-446655440000";
        let result = validate_nnue_id(id).expect("expected valid uuid");
        assert_eq!(result, "550e8400-e29b-41d4-a716-446655440000");
    }

    #[test]
    fn validate_nnue_id_rejects_non_canonical_uuid() {
        let id = "urn:uuid:550e8400-e29b-41d4-a716-446655440000";
        assert!(validate_nnue_id(id).is_err());
    }

    #[test]
    fn validate_nnue_id_rejects_path_traversal() {
        let id = "../550e8400-e29b-41d4-a716-446655440000";
        assert!(validate_nnue_id(id).is_err());
    }

    #[test]
    fn ensure_path_within_dir_accepts_child_path() {
        let base = unique_temp_dir("nnue-base");
        fs::create_dir_all(&base).expect("failed to create base dir");
        let inside = base.join("inside.nnue");
        fs::write(&inside, b"test").expect("failed to write file");

        assert!(ensure_path_within_dir(&base, &inside).is_ok());

        let _ = fs::remove_file(&inside);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn ensure_path_within_dir_rejects_outside_path() {
        let base = unique_temp_dir("nnue-base");
        let outside_dir = unique_temp_dir("nnue-outside");
        fs::create_dir_all(&base).expect("failed to create base dir");
        fs::create_dir_all(&outside_dir).expect("failed to create outside dir");
        let outside = outside_dir.join("outside.nnue");
        fs::write(&outside, b"test").expect("failed to write file");

        assert!(ensure_path_within_dir(&base, &outside).is_err());

        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&outside_dir);
        let _ = fs::remove_dir_all(&base);
    }
}

/// NNUE インポート結果
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NnueImportResult {
    id: String,
    size: u64,
    path: String,
    format: NnueFormatInfo,
}

/// NNUE インポートの引数
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportNnueFromPathArgs {
    src_path: String,
    id: String,
}

/// ユーザーが選択したファイルを app_data にコピー
/// ⚠️ Vec<u8> でバイト列を渡さない（IPC のオーバーヘッドを避ける）
/// ⚠️ 一時ファイル経由で原子的にコピー（途中失敗でゴミファイルが残らない）
#[tauri::command]
async fn import_nnue_from_path(
    app: AppHandle,
    args: ImportNnueFromPathArgs,
) -> Result<NnueImportResult, CommandError> {
    let ImportNnueFromPathArgs { src_path, id } = args;
    let normalized_id = validate_nnue_id(&id)?;
    tools::ensure_nnue_not_in_use(&app, &normalized_id)?;
    let dir = get_nnue_dir(&app);
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Failed to create NNUE directory: {e}"))?;

    let temp_path = nnue_path_with_id(&app, &normalized_id, "tmp");
    let dest_path = nnue_path_with_id(&app, &normalized_id, "nnue");

    // 1. 一時ファイルにコピー（途中で失敗しても .nnue は残らない）
    if let Err(e) = tokio::fs::copy(&src_path, &temp_path).await {
        // 失敗時は一時ファイルを削除（存在する場合）
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("Failed to copy NNUE file: {e}").into());
    }

    let format = match read_nnue_format(&temp_path).await {
        Ok(format) => format,
        Err(error) => {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(error.into());
        }
    };

    // コピーの間に始まったジョブがこの評価関数を使っていないかを、置き換えの直前に確かめ直す。
    let _reserved = match tools::reserve_nnue_change(&app, &normalized_id).await {
        Ok(reserved) => reserved,
        Err(error) => {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(error);
        }
    };

    // 2. 一時ファイルを本番パスにリネーム（ほぼ原子的）
    // ⚠️ Windows では rename が既存ファイルを上書きできないため、先に削除
    #[cfg(target_os = "windows")]
    if dest_path.exists() {
        let _ = tokio::fs::remove_file(&dest_path).await;
    }

    if let Err(e) = tokio::fs::rename(&temp_path, &dest_path).await {
        // リネーム失敗時は一時ファイルを削除
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("Failed to finalize NNUE file: {e}").into());
    }

    // メタデータ取得
    let metadata = tokio::fs::metadata(&dest_path)
        .await
        .map_err(|e| format!("Failed to get file metadata: {e}"))?;

    Ok(NnueImportResult {
        id: normalized_id,
        size: metadata.len(),
        path: dest_path.to_string_lossy().into_owned(),
        format,
    })
}

/// NNUE ファイルのパスを取得
#[tauri::command]
fn get_nnue_path(app: AppHandle, id: String) -> Result<String, String> {
    let normalized_id = validate_nnue_id(&id)?;
    let path = nnue_path_with_id(&app, &normalized_id, "nnue");
    if !path.exists() {
        return Err(format!("NNUE not found: {normalized_id}"));
    }
    ensure_path_within_dir(&get_nnue_dir(&app), &path)?;
    Ok(path.to_string_lossy().into_owned())
}

/// NNUE ファイルを削除
#[tauri::command]
async fn delete_nnue(app: AppHandle, id: String) -> Result<(), CommandError> {
    let normalized_id = validate_nnue_id(&id)?;
    let _reserved = tools::reserve_nnue_change(&app, &normalized_id).await?;
    let path = nnue_path_with_id(&app, &normalized_id, "nnue");
    if path.exists() {
        ensure_path_within_dir(&get_nnue_dir(&app), &path)?;
        tokio::fs::remove_file(&path)
            .await
            .map_err(|e| format!("Failed to delete NNUE file: {e}"))?;
    }
    let progress = nnue_path_with_id(&app, &normalized_id, "progress");
    if progress.exists() {
        ensure_path_within_dir(&get_nnue_dir(&app), &progress)?;
        tokio::fs::remove_file(progress)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Deserialize)]
struct SaveNnueProgressArgs {
    id: String,
    base64: Option<String>,
}

/// 係数を NNUE と同じディレクトリへ保存し、localStorage の容量制限を避ける。
#[tauri::command]
async fn save_nnue_progress(
    app: AppHandle,
    args: SaveNnueProgressArgs,
) -> Result<(), CommandError> {
    let id = validate_nnue_id(&args.id)?;
    let _reserved = tools::reserve_nnue_change(&app, &id).await?;
    let path = nnue_path_with_id(&app, &id, "progress");
    if path.exists() {
        ensure_path_within_dir(&get_nnue_dir(&app), &path)?;
    }
    if let Some(encoded) = args.base64 {
        let bytes = nnue_settings::decode_progress_coefficients(&encoded)?;
        tokio::fs::create_dir_all(get_nnue_dir(&app))
            .await
            .map_err(|e| e.to_string())?;
        let temp = nnue_path_with_id(&app, &id, "progress.tmp");
        tokio::fs::write(&temp, bytes)
            .await
            .map_err(|e| e.to_string())?;
        tokio::fs::rename(&temp, &path)
            .await
            .map_err(|e| format!("Failed to save progress coefficients: {e}"))?;
    } else if path.exists() {
        tokio::fs::remove_file(path)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn read_nnue_progress(app: AppHandle, id: String) -> Result<Option<String>, String> {
    use base64::Engine;
    let id = validate_nnue_id(&id)?;
    let path = nnue_path_with_id(&app, &id, "progress");
    if !path.exists() {
        return Ok(None);
    }
    ensure_path_within_dir(&get_nnue_dir(&app), &path)?;
    let size = tokio::fs::metadata(&path)
        .await
        .map_err(|e| e.to_string())?
        .len();
    if size != (rshogi_core::nnue::SHOGI_PROGRESS_KP_ABS_NUM_WEIGHTS * 8) as u64 {
        return Err("Invalid progress coefficient file size".into());
    }
    let bytes = tokio::fs::read(path).await.map_err(|e| e.to_string())?;
    Ok(Some(
        base64::engine::general_purpose::STANDARD.encode(bytes),
    ))
}

/// SHA-256 ハッシュを計算（検証用）
/// ⚠️ ストリーム方式で計算（72MB 丸読みを避ける）
#[tauri::command]
async fn calculate_nnue_hash(app: AppHandle, id: String) -> Result<String, CommandError> {
    let normalized_id = validate_nnue_id(&id)?;
    let path = nnue_path_with_id(&app, &normalized_id, "nnue");
    if !path.exists() {
        return Err(format!("NNUE not found: {normalized_id}").into());
    }
    ensure_path_within_dir(&get_nnue_dir(&app), &path)?;
    hash_file(&path).await
}

async fn hash_file(path: &Path) -> Result<String, CommandError> {
    let mut file = tokio::fs::File::open(path).await.map_err(|e| {
        CommandError::coded_with(
            ErrorCode::FileOpenFailed,
            "Failed to open file",
            e.to_string(),
        )
    })?;

    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024]; // 64KB バッファ

    loop {
        let n = file.read(&mut buffer).await.map_err(|e| {
            CommandError::coded_with(
                ErrorCode::FileReadFailed,
                "Failed to read file",
                e.to_string(),
            )
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }

    let hash = hasher.finalize();
    Ok(hex::encode(hash))
}

#[tauri::command]
async fn calculate_engine_hash() -> Result<String, CommandError> {
    hash_file(&std::env::current_exe().map_err(|e| e.to_string())?).await
}

#[tauri::command]
async fn save_study_file(app: AppHandle, file_name: String, text: String) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    let name = Path::new(&file_name)
        .file_name()
        .and_then(|part| part.to_str())
        .ok_or_else(|| "File name is not usable".to_string())?
        .to_owned();
    let path = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().set_file_name(name).blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    if let Some(path) = path {
        tokio::fs::write(path.into_path().map_err(|e| e.to_string())?, text)
            .await
            .map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}

/// NNUE ファイル一覧を取得
#[tauri::command]
async fn list_nnue_files(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = get_nnue_dir(&app);
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut entries = tokio::fs::read_dir(&dir)
        .await
        .map_err(|e| format!("Failed to read NNUE directory: {e}"))?;

    let mut ids = Vec::new();
    while let Some(entry) = entries
        .next_entry()
        .await
        .map_err(|e| format!("Failed to read directory entry: {e}"))?
    {
        let path = entry.path();
        if let Some(ext) = path.extension()
            && ext == "nnue"
            && let Some(stem) = path.file_stem()
        {
            ids.push(stem.to_string_lossy().into_owned());
        }
    }

    Ok(ids)
}

/// NNUE チャンク保存の引数
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveNnueChunkArgs {
    id: String,
    chunk_index: u32,
    data_base64: String,
}

/// NNUE チャンクを保存（大きいファイル対応）
/// チャンクごとに base64 エンコードされたデータを受け取り、一時ファイルに追記
#[tauri::command]
async fn save_nnue_chunk(app: AppHandle, args: SaveNnueChunkArgs) -> Result<(), String> {
    let SaveNnueChunkArgs {
        id,
        chunk_index,
        data_base64,
    } = args;
    let normalized_id = validate_nnue_id(&id)?;
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use tokio::io::AsyncWriteExt;

    let dir = get_nnue_dir(&app);
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Failed to create NNUE directory: {e}"))?;

    // base64 デコード
    let data = STANDARD
        .decode(&data_base64)
        .map_err(|e| format!("Failed to decode base64 data: {e}"))?;

    let temp_path = nnue_path_with_id(&app, &normalized_id, "tmp");
    let index_path = nnue_path_with_id(&app, &normalized_id, "idx");

    let received_len = if chunk_index == 0 {
        0
    } else {
        tokio::fs::metadata(&temp_path)
            .await
            .map_err(|e| format!("Failed to read temp file size: {e}"))?
            .len()
    };
    if let Err(e) = nnue_file::check_upload_size(received_len, data.len()) {
        nnue_file::discard_upload(&temp_path, &index_path).await;
        return Err(e);
    }

    // チャンク順序の検証
    if chunk_index == 0 {
        // 最初のチャンク: 一時ファイルを新規作成、インデックスファイルも作成
        if temp_path.exists() {
            let _ = tokio::fs::remove_file(&temp_path).await;
        }
        if index_path.exists() {
            let _ = tokio::fs::remove_file(&index_path).await;
        }
        tokio::fs::write(&temp_path, &data)
            .await
            .map_err(|e| format!("Failed to write first chunk: {e}"))?;
        tokio::fs::write(&index_path, b"1")
            .await
            .map_err(|e| format!("Failed to write index file: {e}"))?;
    } else {
        // 後続のチャンク: インデックスを検証して追記
        let expected_index = tokio::fs::read_to_string(&index_path)
            .await
            .map_err(|e| format!("Failed to read index file (chunk order error?): {e}"))?
            .parse::<u32>()
            .map_err(|e| format!("Invalid index file: {e}"))?;

        if chunk_index != expected_index {
            return Err(format!(
                "Chunk order mismatch: expected {}, got {}",
                expected_index, chunk_index
            ));
        }

        // 追記
        let mut file = tokio::fs::OpenOptions::new()
            .append(true)
            .open(&temp_path)
            .await
            .map_err(|e| format!("Failed to open temp file for append: {e}"))?;

        file.write_all(&data)
            .await
            .map_err(|e| format!("Failed to append chunk: {e}"))?;
        // tokio の File は write_all の後も書き込みを裏で続け得る。次のチャンクで
        // 受信済みサイズを読む前に書き終えておく。
        file.flush()
            .await
            .map_err(|e| format!("Failed to append chunk: {e}"))?;

        // インデックスを更新
        tokio::fs::write(&index_path, (chunk_index + 1).to_string())
            .await
            .map_err(|e| format!("Failed to update index file: {e}"))?;
    }

    Ok(())
}

/// NNUE 保存を完了（一時ファイルを正式ファイルにリネーム）
#[tauri::command]
async fn finalize_nnue_save(app: AppHandle, id: String) -> Result<NnueImportResult, CommandError> {
    let normalized_id = validate_nnue_id(&id)?;
    tools::ensure_nnue_not_in_use(&app, &normalized_id)?;
    let temp_path = nnue_path_with_id(&app, &normalized_id, "tmp");
    let index_path = nnue_path_with_id(&app, &normalized_id, "idx");
    let dest_path = nnue_path_with_id(&app, &normalized_id, "nnue");

    // 一時ファイルの存在確認
    if !temp_path.exists() {
        return Err(format!("Temp file not found: {normalized_id}").into());
    }

    // ファイルサイズ確認（0バイト対策）
    let metadata = tokio::fs::metadata(&temp_path)
        .await
        .map_err(|e| format!("Failed to get temp file metadata: {e}"))?;

    if metadata.len() == 0 {
        let _ = tokio::fs::remove_file(&temp_path).await;
        let _ = tokio::fs::remove_file(&index_path).await;
        return Err("Temp file is empty".into());
    }
    if let Err(e) = nnue_file::check_upload_size(metadata.len(), 0) {
        nnue_file::discard_upload(&temp_path, &index_path).await;
        return Err(e.into());
    }

    let format = read_nnue_format(&temp_path).await?;

    let _reserved = tools::reserve_nnue_change(&app, &normalized_id).await?;
    nnue_file::replace_with_upload(&temp_path, &index_path, &dest_path).await?;

    Ok(NnueImportResult {
        id: normalized_id,
        size: metadata.len(),
        path: dest_path.to_string_lossy().into_owned(),
        format,
    })
}

/// NNUE 保存を中止（一時ファイルを削除）
#[tauri::command]
async fn abort_nnue_save(app: AppHandle, id: String) -> Result<(), String> {
    let normalized_id = validate_nnue_id(&id)?;
    let temp_path = nnue_path_with_id(&app, &normalized_id, "tmp");
    let index_path = nnue_path_with_id(&app, &normalized_id, "idx");

    let _ = tokio::fs::remove_file(&temp_path).await;
    let _ = tokio::fs::remove_file(&index_path).await;

    Ok(())
}

/// NNUE フォーマット検出結果
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NnueFormatInfo {
    architecture: String,
    l1_dimension: u32,
    l2_dimension: u32,
    l3_dimension: u32,
    activation: String,
    version_header: String,
}

impl From<rshogi_core::nnue::NnueFormatInfo> for NnueFormatInfo {
    fn from(info: rshogi_core::nnue::NnueFormatInfo) -> Self {
        Self {
            architecture: info.architecture,
            l1_dimension: info.l1_dimension,
            l2_dimension: info.l2_dimension,
            l3_dimension: info.l3_dimension,
            activation: info.activation,
            version_header: format!("0x{:08X}", info.version),
        }
    }
}

async fn read_nnue_format(path: &Path) -> Result<NnueFormatInfo, String> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|e| e.to_string())?;
    let size = file.metadata().await.map_err(|e| e.to_string())?.len();
    let mut header = vec![0; size.min(1024) as usize];
    file.read_exact(&mut header)
        .await
        .map_err(|e| e.to_string())?;
    detect_format(&header, size).map(Into::into)
}

/// NNUE フォーマット検出コマンドの引数
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DetectNnueFormatArgs {
    /// NNUE ファイルのヘッダー（Base64 エンコード）
    header: String,
    /// ファイル全体のサイズ
    file_size: u64,
}

/// NNUE ファイルのフォーマット情報を検出
#[tauri::command]
fn detect_nnue_format_cmd(args: DetectNnueFormatArgs) -> Result<NnueFormatInfo, String> {
    use base64::Engine;
    let header = base64::engine::general_purpose::STANDARD
        .decode(&args.header)
        .map_err(|e| format!("Invalid base64: {e}"))?;

    let info = detect_format(&header, args.file_size)
        .map_err(|e| format!("Failed to detect NNUE format: {e}"))?;

    Ok(NnueFormatInfo {
        architecture: info.architecture,
        l1_dimension: info.l1_dimension,
        l2_dimension: info.l2_dimension,
        l3_dimension: info.l3_dimension,
        activation: info.activation,
        version_header: format!("0x{:08X}", info.version),
    })
}

/// NNUE ファイルが互換性があるか確認
#[tauri::command]
fn is_nnue_compatible_cmd(args: DetectNnueFormatArgs) -> Result<bool, String> {
    use base64::Engine;
    let header = base64::engine::general_purpose::STANDARD
        .decode(&args.header)
        .map_err(|e| format!("Invalid base64: {e}"))?;

    Ok(detect_format(&header, args.file_size).is_ok())
}

/// NNUE ロードコマンドの引数
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct EngineLoadNnueArgs {
    nnue_id: String,
    layer_stacks: Option<nnue_settings::LayerStacksOptions>,
}

#[tauri::command]
fn engine_load_nnue(
    app: AppHandle,
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
    args: EngineLoadNnueArgs,
) -> Result<String, CommandError> {
    drop(lock.available()?);
    let model = state
        .models
        .register(NnueModel::new(&app, args)?, NnueModel::load)?;
    Ok(model.key.clone())
}

#[derive(Default)]
struct NnueRegistry {
    models: Mutex<std::collections::HashMap<String, Arc<NnueModel>>>,
}

impl NnueRegistry {
    fn get(&self, key: &str) -> Result<Option<Arc<NnueModel>>, String> {
        Ok(lock_engine(&self.models)?.get(key).cloned())
    }

    fn register(&self, model: NnueModel, load: LoadNetwork) -> Result<Arc<NnueModel>, String> {
        if let Some(known) = self.get(&model.key)? {
            known.checked_path()?;
            return Ok(known);
        }
        load(&model, LoadMode::Validate)?;
        Ok(lock_engine(&self.models)?
            .entry(model.key.clone())
            .or_insert_with(|| Arc::new(model))
            .clone())
    }
}

struct NnueModel {
    key: String,
    id: String,
    dir: PathBuf,
    layer_stacks: Option<nnue_settings::LayerStacksOptions>,
}

impl NnueModel {
    fn new(app: &AppHandle, args: EngineLoadNnueArgs) -> Result<Self, String> {
        let id = validate_nnue_id(&args.nnue_id)?;
        let dir = get_nnue_dir(app);
        Ok(Self {
            key: loaded_nnue_key(&id, args.layer_stacks.as_ref()),
            id,
            dir,
            layer_stacks: args.layer_stacks,
        })
    }

    fn checked_path(&self) -> Result<PathBuf, String> {
        let path = self.dir.join(format!("{}.nnue", self.id));
        check_nnue_path(&self.dir, &path, &self.id)?;
        Ok(path)
    }

    fn load(&self, mode: LoadMode) -> Result<Option<nnue_settings::PreparedRouting>, String> {
        let path = self.checked_path()?;
        let mut file =
            std::fs::File::open(&path).map_err(|e| format!("Failed to open NNUE: {e}"))?;
        let mut header = [0; 256];
        let count = std::io::Read::read(&mut file, &mut header).map_err(|e| e.to_string())?;
        let options = self.layer_stacks.as_ref();
        if yo_sfnn::is_yo_sfnn(&header[..count]) {
            let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
            nnue_settings::require_yo_routing(&bytes, options)?;
            let normalized = yo_sfnn::normalize_model(&bytes)?;
            let routing = nnue_settings::prepare_routing(
                &mut std::io::Cursor::new(normalized.as_ref()),
                options,
            )?;
            if matches!(mode, LoadMode::Validate) {
                rshogi_core::nnue::NNUENetwork::from_bytes(&normalized)
                    .map_err(|e| e.to_string())?;
            } else {
                rshogi_core::nnue::init_nnue_from_bytes(&normalized).map_err(|e| e.to_string())?;
            }
            Ok(routing)
        } else {
            let routing = nnue_settings::prepare_routing(&mut file, options)?;
            match mode {
                LoadMode::Validate => rshogi_core::nnue::NNUENetwork::load(&path).map(drop),
                LoadMode::Install => rshogi_core::nnue::init_nnue(&path),
            }
            .map_err(|e| format!("Failed to load NNUE: {e}"))?;
            Ok(routing)
        }
    }
}

fn check_nnue_path(dir: &Path, path: &Path, id: &str) -> Result<(), String> {
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Err(format!("NNUE not found: {id}"));
    }
    ensure_path_within_dir(dir, path)
}

#[derive(PartialEq, Eq, Debug)]
enum LoadMode {
    Validate,
    Install,
}

type LoadNetwork =
    fn(&NnueModel, LoadMode) -> Result<Option<nnue_settings::PreparedRouting>, String>;

fn load_nnue_model(
    main: &mut EngineStateInner,
    batch: &mut batch_engine::BatchEngines,
    model: &NnueModel,
    load: LoadNetwork,
) -> Result<(), CommandError> {
    if !needs_nnue_load(
        batch.loaded_nnue.as_deref(),
        &model.key,
        main.running() || batch.running_count() != 0,
    )? {
        return Ok(());
    }
    let routing = load(model, LoadMode::Install)?;
    batch.loaded_nnue = None;
    main.clear_for_model_change();
    batch.clear_for_model_change();
    nnue_settings::apply_routing(routing)?;
    batch.loaded_nnue = Some(model.key.clone());
    Ok(())
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum SearchEvaluator {
    Material { level: u8 },
    Nnue { key: String, fv_scale: u8 },
}

fn prepare_main_search(
    main: &mut EngineStateInner,
    batch: &mut batch_engine::BatchEngines,
    models: &NnueRegistry,
    request: Option<SearchEvaluator>,
    load: LoadNetwork,
) -> Result<(), CommandError> {
    batch.require_idle()?;
    main.stop_and_reclaim();
    let evaluator = match request {
        Some(SearchEvaluator::Material { level }) => Evaluator {
            material: Some(
                MaterialLevel::from_value(level)
                    .ok_or_else(|| format!("Invalid MaterialLevel value {level}"))?,
            ),
            fv_scale: 0,
        },
        Some(SearchEvaluator::Nnue { key, fv_scale }) => {
            if fv_scale > 100 {
                return Err(format!("Invalid FV_SCALE value {fv_scale}").into());
            }
            let model = models.get(&key)?.ok_or_else(|| {
                CommandError::coded(
                    ErrorCode::EvaluatorNotRegistered,
                    "Evaluator is not registered",
                )
            })?;
            load_nnue_model(main, batch, &model, load)?;
            Evaluator {
                material: None,
                fv_scale: i32::from(fv_scale),
            }
        }
        None => {
            batch.check_current_evaluator()?;
            Evaluator::current()
        }
    };
    evaluator.apply();
    main.prepare_evaluator_cache(evaluator);
    Ok(())
}

fn needs_nnue_load(
    loaded: Option<&str>,
    requested: &str,
    running: bool,
) -> Result<bool, CommandError> {
    if loaded == Some(requested) {
        Ok(false)
    } else if running {
        Err(CommandError::coded(
            ErrorCode::EvaluatorInUse,
            "Built-in engine is using another evaluator",
        ))
    } else {
        Ok(true)
    }
}

/// 読み込み済みの NNUE を見分ける鍵（ID と LayerStacks の設定）。
fn loaded_nnue_key(
    normalized_id: &str,
    layer_stacks: Option<&nnue_settings::LayerStacksOptions>,
) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let Some(options) = layer_stacks else {
        return normalized_id.to_owned();
    };
    let mut hash = DefaultHasher::new();
    options.bucket_mode.hash(&mut hash);
    options.progress_buckets.hash(&mut hash);
    options.progress_coeff_base64.hash(&mut hash);
    format!("{normalized_id}-{:016x}", hash.finish())
}

// ── USI Engine IPC Commands ──────────────────────────────────────

#[tauri::command]
async fn usi_engine_probe(
    path: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<usi_engine::ProbeResult, CommandError> {
    manager.probe(&path).await
}

#[tauri::command]
async fn usi_engine_start(
    app: AppHandle,
    registration_id: String,
    threads: Option<u32>,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<String, CommandError> {
    // Look up registration from store
    let store = app
        .store("store.json")
        .map_err(|e| format!("store error: {e}"))?;
    let reg = engine_store::find_registration(&*store, &registration_id)?
        .ok_or_else(|| CommandError::coded(ErrorCode::EngineNotFound, "Engine not found"))?;

    // Load saved options
    let options_key = format!("engine-options:{registration_id}");
    let mut saved_options: Vec<usi_engine::OptionValue> = store
        .get(&options_key)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();

    if let Some(threads) = threads {
        if threads == 0 {
            return Err("Threads must be at least 1".into());
        }
        saved_options.retain(|option| option.name != "Threads");
        saved_options.push(usi_engine::OptionValue {
            name: "Threads".to_string(),
            value: serde_json::json!(threads),
        });
    }

    manager
        .start(&registration_id, &reg.path, &saved_options, &app)
        .await
}

#[tauri::command]
async fn usi_engine_position(
    session_id: String,
    sfen: String,
    moves: Vec<String>,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<(), CommandError> {
    manager.position(&session_id, &sfen, &moves).await
}

#[tauri::command]
async fn usi_engine_go(
    session_id: String,
    params: usi_engine::SearchParamsInput,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<(), CommandError> {
    manager.go(&session_id, &params).await
}

#[tauri::command]
async fn usi_engine_stop(
    session_id: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<(), CommandError> {
    manager.stop(&session_id).await
}

#[tauri::command]
async fn usi_engine_setoption(
    session_id: String,
    name: String,
    value: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<(), CommandError> {
    manager.setoption(&session_id, &name, &value).await
}

#[tauri::command]
async fn usi_engine_send_button(
    session_id: String,
    name: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<(), CommandError> {
    manager.send_button(&session_id, &name).await
}

#[tauri::command]
async fn usi_engine_quit(
    session_id: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<(), CommandError> {
    manager.quit(&session_id).await
}

// ── USI Engine Registration (Store) Commands ─────────────────────

#[tauri::command]
async fn usi_engine_save(
    app: AppHandle,
    registration: usi_engine::EngineRegistration,
) -> Result<(), CommandError> {
    let store = app
        .store("store.json")
        .map_err(|e| format!("store error: {e}"))?;
    engine_store::upsert_registration(&*store, registration)
}

#[tauri::command]
async fn usi_engine_delete(app: AppHandle, registration_id: String) -> Result<(), CommandError> {
    let store = app
        .store("store.json")
        .map_err(|e| format!("store error: {e}"))?;
    engine_store::delete_registration(&*store, &registration_id)
}

#[tauri::command]
async fn usi_engine_record_info(
    session_id: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<usi_engine::EngineRecordInfo, CommandError> {
    manager.record_info(&session_id).await
}

#[tauri::command]
async fn usi_engine_list(
    app: AppHandle,
) -> Result<Vec<usi_engine::EngineRegistration>, CommandError> {
    let store = app
        .store("store.json")
        .map_err(|e| format!("store error: {e}"))?;
    engine_store::load_registrations(&*store)
}

#[tauri::command]
async fn usi_engine_save_options(
    app: AppHandle,
    registration_id: String,
    options: Vec<usi_engine::OptionValue>,
) -> Result<(), CommandError> {
    let store = app
        .store("store.json")
        .map_err(|e| format!("store error: {e}"))?;
    let key = format!("engine-options:{registration_id}");
    store.set(
        &key,
        serde_json::to_value(&options).map_err(|e| format!("serialize error: {e}"))?,
    );
    store.save().map_err(|e| format!("store save error: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn usi_engine_load_options(
    app: AppHandle,
    registration_id: String,
) -> Result<Vec<usi_engine::OptionValue>, CommandError> {
    let store = app
        .store("store.json")
        .map_err(|e| format!("store error: {e}"))?;
    let key = format!("engine-options:{registration_id}");
    let options: Vec<usi_engine::OptionValue> = store
        .get(&key)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    Ok(options)
}

#[tauri::command]
async fn usi_engine_status(
    session_id: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<usi_engine::EngineStatus, CommandError> {
    manager.get_status(&session_id).await
}

#[tauri::command]
async fn usi_engine_registration_id(
    session_id: String,
    manager: State<'_, usi_engine::UsiEngineManager>,
) -> Result<String, CommandError> {
    manager.get_registration_id(&session_id).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // rshogi-csa-client が wss:// 経路で必要とする rustls CryptoProvider を install。
    // 既に他経路で install 済みの場合は no-op (二重 install panic を避けるため expect ではなく let _)。
    let _ = rustls::crypto::ring::default_provider().install_default();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        // Arc 化: CSA 対局の tokio タスクから EngineState を共有するため
        .manage(Arc::new(EngineState::default()))
        .manage(Arc::new(engine_lock::EngineLock::default()))
        .manage(Arc::new(csa_game::CsaGameManager::default()))
        .manage(usi_engine::UsiEngineManager::default())
        .invoke_handler(tauri::generate_handler![
            engine_init,
            engine_position,
            engine_search,
            engine_stop,
            engine_option,
            engine_legal_moves,
            engine_thread_info,
            engine_record_options,
            engine_load_nnue,
            batch_engine::engine_batch_init,
            batch_engine::engine_batch_analysis_start,
            batch_engine::engine_batch_analysis_pause,
            batch_engine::engine_batch_analysis_release,
            batch_engine::engine_batch_position,
            batch_engine::engine_batch_option,
            batch_engine::engine_batch_load_nnue,
            batch_engine::engine_batch_search,
            batch_engine::engine_batch_stop,
            batch_engine::engine_batch_dispose,
            get_initial_board,
            parse_sfen_to_board,
            board_to_sfen,
            engine_replay_moves_strict,
            engine_validate_moves_strict,
            // NNUE 管理
            import_nnue_from_path,
            get_nnue_path,
            delete_nnue,
            save_nnue_progress,
            read_nnue_progress,
            calculate_nnue_hash,
            calculate_engine_hash,
            save_study_file,
            list_nnue_files,
            save_nnue_chunk,
            finalize_nnue_save,
            abort_nnue_save,
            detect_nnue_format_cmd,
            is_nnue_compatible_cmd,
            // CSA 対局
            csa_engine_lock_status,
            csa_game::csa_start,
            csa_game::csa_stop,
            csa_game::csa_save_config,
            csa_game::csa_load_config,
            // USI エンジン管理
            usi_engine_probe,
            usi_engine_start,
            usi_engine_position,
            usi_engine_go,
            usi_engine_stop,
            usi_engine_setoption,
            usi_engine_send_button,
            usi_engine_quit,
            usi_engine_save,
            usi_engine_delete,
            usi_engine_list,
            usi_engine_record_info,
            usi_engine_save_options,
            usi_engine_load_options,
            usi_engine_status,
            usi_engine_registration_id,
            // ツール
            tools::tools_list,
            tools::tools_describe,
            tools::tools_validate,
            tools::tools_job_start,
            tools::tools_job_restart_plan,
            tools::tools_job_list,
            tools::tools_job_get,
            tools::tools_job_log,
            tools::tools_job_stop,
            tools::tools_job_mark_seen,
            tools::tools_job_remove,
            tools::tools_reveal_path,
            tools::tools_engine_choices,
            tools::tools_nnue_paths,
            tools::tools_match_summary,
            tools::tools_settings_get,
            tools::tools_settings_set,
            tools::tools_platform,
            tools::tools_close_handler_ready,
            tools::tools_close_stop_all,
            tools::tools_close_proceed,
        ])
        .setup(|app| {
            app.manage(tools::ToolsState::new(app.handle()));
            tools::spawn_watcher(app.handle().clone());
            Ok(())
        })
        .on_window_event(tools::on_window_event)
        .on_page_load(tools::on_page_load)
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = &event {
                tools::on_exit_requested(app_handle, api);
            }
            if let tauri::RunEvent::Exit = event {
                let engine = app_handle.state::<Arc<EngineState>>();
                if let Ok(mut batch) = lock_engine(&engine.batch) {
                    batch.dispose();
                }
                let manager = app_handle.state::<usi_engine::UsiEngineManager>();
                tauri::async_runtime::block_on(manager.quit_all());
            }
        });
}
