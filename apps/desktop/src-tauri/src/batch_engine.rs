use std::collections::HashMap;

use tauri::ipc::Channel;

use super::*;

struct BatchWorker {
    inner: EngineStateInner,
    evaluator: Evaluator,
    // 他のワーカーがグローバルの NNUE を替えても、次の探索でこの選択に戻せるようにする。
    selected_nnue: Option<Arc<NnueModel>>,
    search_id: Option<String>,
    analysis: Option<native_analysis::Analysis>,
}

impl BatchWorker {
    fn apply_option(&mut self, name: &str, value: &serde_json::Value) -> Result<(), String> {
        // 評価関数の設定は全体の状態ではなく、この worker の評価に持たせる
        match parse_engine_option(name, value)? {
            Some(EngineOption::MaterialLevel(level)) => {
                self.evaluator.material = Some(level);
                self.selected_nnue = None;
            }
            Some(EngineOption::FvScale(scale)) => self.evaluator.fv_scale = scale,
            option => {
                self.inner.stop_and_reclaim();
                if let Some(option) = option {
                    apply_parsed_engine_option(&mut self.inner, option);
                }
            }
        }
        Ok(())
    }

    fn new(opts: Option<InitOptions>) -> Self {
        let mut options = EngineOptions {
            tt_size_mb: 16,
            ..EngineOptions::default()
        };
        if let Some(opts) = opts {
            options.update_from_init(&opts);
        }
        Self {
            inner: EngineStateInner::with_options(options, 0),
            evaluator: Evaluator {
                material: Some(eval::material::DEFAULT_MATERIAL_LEVEL),
                fv_scale: 0,
            },
            selected_nnue: None,
            search_id: None,
            analysis: None,
        }
    }

    fn release_analysis(&mut self) {
        if let Some(active) = self.analysis.take() {
            self.inner.search = active.reclaim().ok().map(|session| session.into_search());
        }
    }

    fn running(&self) -> bool {
        self.inner.running() || self.analysis.as_ref().is_some_and(|run| run.running())
    }
}

#[derive(Default)]
pub(crate) struct BatchEngines {
    // NNUE はプロセスに一つなので、メインと全ワーカーの探索開始を直列化するロックで鍵も保護する。
    pub(super) loaded_nnue: Option<String>,
    workers: HashMap<String, BatchWorker>,
    // ワーカーが走っている間は評価設定を切り替えられない。停止後は GUI/CSA で使っていた設定へ戻す。
    evaluator: Option<(Evaluator, Evaluator)>,
}

impl BatchEngines {
    pub(super) fn clear_for_model_change(&mut self) {
        for worker in self.workers.values_mut() {
            worker.release_analysis();
            worker.inner.clear_for_model_change();
        }
    }

    pub(super) fn running_count(&self) -> usize {
        self.workers
            .values()
            .filter(|worker| worker.running())
            .count()
    }

    fn restore_if_idle(&mut self) -> usize {
        let running = self.running_count();
        if running == 0
            && let Some((_, previous)) = self.evaluator.take()
        {
            previous.apply();
        }
        running
    }

    pub(super) fn check_current_evaluator(&self) -> Result<(), CommandError> {
        if self.loaded_nnue.is_none()
            && rshogi_core::nnue::is_nnue_initialized()
            && !eval::is_material_enabled()
        {
            return Err(CommandError::coded(
                ErrorCode::EvaluatorNotReady,
                "Evaluator setup is incomplete",
            ));
        }
        Ok(())
    }

    pub(crate) fn require_idle(&mut self) -> Result<(), CommandError> {
        if self.restore_if_idle() != 0 {
            return Err(CommandError::coded(
                ErrorCode::BatchAnalysisRunning,
                "Built-in engine is busy with batch analysis",
            ));
        }
        Ok(())
    }

    fn worker(&mut self, id: &str) -> Result<&mut BatchWorker, String> {
        self.workers
            .get_mut(id)
            .ok_or_else(|| "Batch worker is unavailable".to_string())
    }

    pub(crate) fn worker_options(&mut self, id: &str) -> Result<&EngineOptions, String> {
        Ok(&self.worker(id)?.inner.options)
    }

    fn prepare_worker(
        &mut self,
        main: &mut EngineStateInner,
        worker_id: &str,
        load: LoadNetwork,
        resuming: bool,
    ) -> Result<&mut BatchWorker, CommandError> {
        let worker = self.worker(worker_id)?;
        if worker.running() {
            return Err("Batch worker is already searching".into());
        }
        if !resuming {
            worker.release_analysis();
        }
        worker.inner.stop_and_reclaim();
        validate_search_position(&worker.inner.position)?;
        let evaluator = worker.evaluator;
        if let Some(model) = worker.selected_nnue.clone() {
            load_nnue_model(main, self, &model, load)?;
        }
        let running = self.running_count();
        if running == 0 && self.evaluator.is_some_and(|(old, _)| old != evaluator) {
            self.restore_if_idle();
        }
        if running >= available_logical_cpus() {
            return Err(CommandError::coded(
                ErrorCode::BatchConcurrencyLimit,
                "Batch analysis concurrency limit reached",
            ));
        }
        if let Some((current, _)) = self.evaluator {
            if current != evaluator {
                return Err(CommandError::coded(
                    ErrorCode::BatchEvaluatorMismatch,
                    "Batch analysis is running with another evaluator",
                ));
            }
        } else {
            let previous = Evaluator::current();
            evaluator.apply();
            self.evaluator = Some((evaluator, previous));
        }

        let worker = self.worker(worker_id)?;
        worker.inner.prepare_evaluator_cache(evaluator);
        Ok(worker)
    }

    fn start(
        &mut self,
        main: &mut EngineStateInner,
        worker_id: &str,
        search_id: String,
        params: &SearchParamsInput,
        load: LoadNetwork,
        emit: impl Fn(EngineEvent) + Send + 'static,
    ) -> Result<(), CommandError> {
        let worker = self.prepare_worker(main, worker_id, load, false)?;
        let position = worker.inner.position.clone();
        let search = worker
            .inner
            .search
            .take()
            .unwrap_or_else(|| worker.inner.create_search());
        let limits = build_limits(params, &worker.inner.options);
        let result = spawn_search(search, position, limits, emit);
        match result {
            Ok(active) => {
                worker.inner.active_search = Some(active);
                worker.search_id = Some(search_id);
                Ok(())
            }
            Err(error) => {
                self.restore_if_idle();
                Err(error.into())
            }
        }
    }

    fn select_nnue(&mut self, id: &str, model: Arc<NnueModel>) -> Result<(), String> {
        let worker = self.worker(id)?;
        worker.release_analysis();
        worker.selected_nnue = Some(model);
        worker.evaluator.material = None;
        Ok(())
    }

    fn stop(&mut self, worker_id: &str, search_id: Option<&str>) {
        if let Some(worker) = self.workers.get_mut(worker_id)
            && (search_id.is_none() || search_id == worker.search_id.as_deref())
        {
            worker.release_analysis();
            worker.inner.stop_and_reclaim();
            worker.search_id = None;
        }
        self.restore_if_idle();
    }

    pub(crate) fn dispose(&mut self) {
        for worker in self.workers.values_mut() {
            if let Some(active) = &worker.inner.active_search {
                active.stop_flag.store(true, Ordering::SeqCst);
            }
        }
        for (_, mut worker) in self.workers.drain() {
            worker.release_analysis();
            if let Some(active) = worker.inner.stop_active_search() {
                let _ = active.handle.join();
            }
        }
        self.restore_if_idle();
    }
}

#[tauri::command]
pub(crate) fn engine_batch_init(
    worker_id: String,
    opts: Option<InitOptions>,
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), CommandError> {
    let _admission = lock.available()?;
    let mut batch = lock_engine(&state.batch)?;
    if batch.workers.contains_key(&worker_id) {
        return Err("Batch worker is already initialized".into());
    }
    batch.workers.insert(worker_id, BatchWorker::new(opts));
    Ok(())
}

#[tauri::command]
pub(crate) fn engine_batch_position(
    worker_id: String,
    sfen: String,
    moves: Option<Vec<String>>,
    pass_rights: Option<PassRightsInput>,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), String> {
    let position = parse_position(&sfen, moves, pass_rights)?;
    let mut batch = lock_engine(&state.batch)?;
    let worker = batch.worker(&worker_id)?;
    worker.release_analysis();
    worker.inner.position = position;
    Ok(())
}

#[tauri::command]
pub(crate) fn engine_batch_option(
    worker_id: String,
    name: String,
    value: serde_json::Value,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), String> {
    let mut batch = lock_engine(&state.batch)?;
    let worker = batch.worker(&worker_id)?;
    worker.release_analysis();
    worker.apply_option(&name, &value)
}

#[tauri::command]
pub(crate) fn engine_batch_load_nnue(
    worker_id: String,
    app: AppHandle,
    args: EngineLoadNnueArgs,
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), CommandError> {
    let model = state
        .models
        .register(NnueModel::new(&app, args)?, NnueModel::load)?;
    let _admission = lock.available()?;
    Ok(lock_engine(&state.batch)?.select_nnue(&worker_id, model)?)
}

#[tauri::command]
pub(crate) fn engine_batch_search(
    worker_id: String,
    search_id: String,
    params: SearchParamsInput,
    events: Channel<EngineEvent>,
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), CommandError> {
    let _admission = lock.available()?;
    let mut batch = lock_engine(&state.batch)?;
    let mut main = lock_engine(&state.inner)?;
    if main.running() {
        return Err(search_in_progress());
    }
    main.stop_and_reclaim();
    batch.start(
        &mut main,
        &worker_id,
        search_id,
        &params,
        NnueModel::load,
        move |event| {
            if let Err(error) = events.send(event) {
                log::debug!("Could not send batch search event: {error}");
            }
        },
    )
}

#[tauri::command]
pub(crate) fn engine_batch_stop(
    worker_id: String,
    search_id: Option<String>,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), String> {
    lock_engine(&state.batch)?.stop(&worker_id, search_id.as_deref());
    Ok(())
}

#[tauri::command]
pub(crate) fn engine_batch_dispose(
    worker_id: String,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), String> {
    let mut batch = lock_engine(&state.batch)?;
    if let Some(mut worker) = batch.workers.remove(&worker_id) {
        worker.release_analysis();
        worker.inner.stop_and_reclaim();
    }
    batch.restore_if_idle();
    Ok(())
}

#[tauri::command]
pub(crate) fn engine_batch_analysis_start(
    worker_id: String,
    session_id: String,
    resume: bool,
    budget: native_analysis::Budget,
    events: Channel<native_analysis::Message>,
    lock: State<'_, Arc<engine_lock::EngineLock>>,
    state: State<'_, Arc<EngineState>>,
) -> Result<u32, CommandError> {
    let _admission = lock.available()?;
    let mut batch = lock_engine(&state.batch)?;
    let mut main = lock_engine(&state.inner)?;
    if main.running() {
        return Err(search_in_progress());
    }
    if resume
        && batch
            .worker(&worker_id)?
            .analysis
            .as_ref()
            .is_none_or(|a| a.session_id != session_id)
    {
        return Err(analysis_session_unavailable());
    }
    let result = (|| -> Result<u32, CommandError> {
        let worker = batch.prepare_worker(&mut main, &worker_id, NnueModel::load, resume)?;
        let session = if resume {
            worker
                .analysis
                .take()
                .ok_or_else(analysis_session_unavailable)?
                .reclaim()?
        } else {
            let search = worker
                .inner
                .search
                .take()
                .unwrap_or_else(|| worker.inner.create_search());
            let mut position = worker.inner.position.clone();
            position.pause_board_effects(false);
            rshogi_core::search::AnalysisSession::new(
                search,
                position,
                worker.inner.options.multi_pv,
            )?
        };
        let active =
            native_analysis::Analysis::spawn(session_id, session, budget, move |message| {
                let _ = events.send(message);
            })?;
        let run_id = active.run_id();
        worker.analysis = Some(active);
        Ok(run_id)
    })();
    if result.is_err() {
        batch.restore_if_idle();
    }
    result
}

fn search_in_progress() -> CommandError {
    CommandError::coded(
        ErrorCode::SearchInProgress,
        "Built-in engine is running another search",
    )
}

fn analysis_session_unavailable() -> CommandError {
    CommandError::coded(
        ErrorCode::AnalysisSessionUnavailable,
        "Analysis session is no longer available",
    )
}

#[tauri::command]
pub(crate) fn engine_batch_analysis_pause(
    worker_id: String,
    session_id: String,
    run_id: u32,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), String> {
    if let Some(active) = &lock_engine(&state.batch)?.worker(&worker_id)?.analysis {
        active.pause(&session_id, run_id);
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn engine_batch_analysis_release(
    worker_id: String,
    state: State<'_, Arc<EngineState>>,
) -> Result<(), String> {
    let mut batch = lock_engine(&state.batch)?;
    batch.worker(&worker_id)?.release_analysis();
    batch.restore_if_idle();
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use std::cell::Cell;
    use std::sync::mpsc;
    use std::time::Duration;

    use rshogi_core::movegen::generate_legal_with_pass;

    use super::*;

    /// 評価関数の設定はプロセス全体で 1 つなので、読み書きするテストはこれで順に走らせる
    pub(crate) static EVALUATOR_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn evaluation_options_stay_on_the_worker() {
        let _guard = EVALUATOR_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let previous = Evaluator::current();
        let mut worker = BatchWorker::new(None);
        let before = worker.evaluator;

        assert!(
            worker
                .apply_option("FV_SCALE", &serde_json::json!(0))
                .is_err()
        );
        assert!(
            worker
                .apply_option("MaterialLevel", &serde_json::json!(5))
                .is_err()
        );
        assert_eq!(worker.evaluator, before);

        worker
            .apply_option("FV_SCALE", &serde_json::json!(24))
            .unwrap();
        worker
            .apply_option("MaterialLevel", &serde_json::json!("1"))
            .unwrap();
        assert_eq!(
            worker.evaluator,
            Evaluator {
                material: Some(eval::MaterialLevel::Lv1),
                fv_scale: 24,
            }
        );
        assert_eq!(Evaluator::current(), previous);
    }

    fn shallow_search() -> SearchParamsInput {
        SearchParamsInput {
            limits: Some(SearchLimitsInput {
                max_depth: Some(1),
                nodes: None,
                btime_ms: None,
                wtime_ms: None,
                byoyomi_ms: None,
                binc_ms: None,
                winc_ms: None,
                movetime_ms: None,
            }),
            ponder: None,
        }
    }

    fn model(id: &str) -> NnueModel {
        NnueModel {
            key: id.into(),
            id: id.into(),
            dir: PathBuf::new(),
            layer_stacks: None,
        }
    }

    fn mock_load(
        _: &NnueModel,
        mode: LoadMode,
    ) -> Result<Option<nnue_settings::PreparedRouting>, String> {
        assert_eq!(mode, LoadMode::Install);
        Ok(None)
    }

    fn hold_search(inner: &mut EngineStateInner) -> mpsc::Sender<()> {
        let (release, wait) = mpsc::channel();
        let search = inner.search.take().unwrap();
        inner.active_search = Some(ActiveSearch {
            stop_flag: search.stop_flag(),
            evaluation_finished: Arc::new(AtomicBool::new(false)),
            handle: thread::spawn(move || {
                let _ = wait.recv_timeout(Duration::from_secs(5));
                SearchTaskResult { search }
            }),
        });
        release
    }

    #[test]
    fn analysis_resume_preserves_nodes_and_ignores_an_old_pause() {
        use native_analysis::{Analysis, Budget, Message};
        let _guard = EVALUATOR_LOCK.lock().unwrap();
        let previous = Evaluator::current();
        eval::set_material_level(eval::material::DEFAULT_MATERIAL_LEVEL);
        let position = parse_position("startpos", None, None).unwrap();
        let search = Search::new_with_eval_hash(1, 0);
        let session = rshogi_core::search::AnalysisSession::new(search, position, 1).unwrap();
        let (tx, rx) = mpsc::channel();
        let emit = move |message| {
            if let Message::Finished(result) = message {
                tx.send(result).unwrap();
            }
        };
        let first = Analysis::spawn(
            "root".into(),
            session,
            Budget::Nodes { nodes: 256 },
            emit.clone(),
        )
        .unwrap();
        let first_result = rx.recv_timeout(Duration::from_secs(20)).unwrap();
        assert_eq!(first_result["reason"], "budgetReached");
        let bestmove = first_result["bestmove"].as_str().unwrap();
        assert!(parse_position("startpos", Some(vec![bestmove.to_string()]), None).is_ok());
        let first_nodes = first_result["totalNodes"].as_u64().unwrap();
        let old_id = first.run_id();
        let session = first.reclaim().unwrap();
        let next =
            Analysis::spawn("root".into(), session, Budget::Nodes { nodes: 512 }, emit).unwrap();
        next.pause("root", old_id);
        let next_result = rx.recv_timeout(Duration::from_secs(20)).unwrap();
        assert_eq!(next_result["reason"], "budgetReached");
        assert_eq!(
            next_result["totalNodes"].as_u64().unwrap(),
            first_nodes + next_result["nodes"].as_u64().unwrap()
        );
        next.reclaim().unwrap();
        previous.apply();
    }

    #[test]
    fn changing_another_workers_model_releases_the_paused_analysis() {
        let _guard = EVALUATOR_LOCK.lock().unwrap();
        let previous = Evaluator::current();
        let mut main = EngineStateInner::new();
        let mut batch = BatchEngines::default();
        for id in ["a", "b"] {
            batch.workers.insert(id.into(), BatchWorker::new(None));
            batch.select_nnue(id, Arc::new(model(id))).unwrap();
            let worker = batch.worker(id).unwrap();
            worker.evaluator.material = Some(eval::material::DEFAULT_MATERIAL_LEVEL);
            worker.inner.position = parse_position("startpos", None, None).unwrap();
        }
        let worker = batch
            .prepare_worker(&mut main, "a", mock_load, false)
            .unwrap();
        let session = rshogi_core::search::AnalysisSession::new(
            worker.inner.search.take().unwrap(),
            worker.inner.position.clone(),
            1,
        )
        .unwrap();
        let (tx, rx) = mpsc::channel();
        worker.analysis = Some(
            native_analysis::Analysis::spawn(
                "position-a".into(),
                session,
                native_analysis::Budget::Nodes { nodes: 64 },
                move |event| {
                    if matches!(event, native_analysis::Message::Finished(_)) {
                        tx.send(()).unwrap();
                    }
                },
            )
            .unwrap(),
        );
        rx.recv_timeout(Duration::from_secs(20)).unwrap();
        batch
            .prepare_worker(&mut main, "b", mock_load, false)
            .unwrap();
        assert!(batch.worker("a").unwrap().analysis.is_none());
        let worker = batch
            .prepare_worker(&mut main, "a", mock_load, false)
            .unwrap();
        assert!(worker.inner.search.is_some());
        assert_eq!(batch.loaded_nnue.as_deref(), Some("a"));
        previous.apply();
    }

    #[test]
    fn worker_reloads_its_selection_and_clears_cached_scores() {
        let _guard = EVALUATOR_LOCK.lock().unwrap();
        let mut main = EngineStateInner::new();
        let mut batch = BatchEngines::default();
        for id in ["a", "b"] {
            batch.workers.insert(id.into(), BatchWorker::new(None));
            batch.select_nnue(id, Arc::new(model(id))).unwrap();
        }
        let cache = main.search.as_ref().unwrap().eval_hash();
        cache.store(123, 45);
        assert_eq!(cache.probe(123), Some(45));
        batch.worker("a").unwrap().inner.position = parse_position("startpos", None, None).unwrap();
        // 読み込みの代役はネットワークを登録しないため、探索の評価には駒得を使う。
        batch.worker("a").unwrap().evaluator.material =
            Some(eval::material::DEFAULT_MATERIAL_LEVEL);
        let (tx, rx) = mpsc::channel();
        batch
            .start(
                &mut main,
                "a",
                "search-a".into(),
                &shallow_search(),
                mock_load,
                move |event| {
                    tx.send(event).unwrap();
                },
            )
            .unwrap();
        assert_legal_result(&rx, &batch.worker("a").unwrap().inner.position);
        batch.stop("a", None);
        assert_eq!(batch.loaded_nnue.as_deref(), Some("a"));
        assert_eq!(cache.probe(123), None);
    }

    #[test]
    fn main_search_applies_the_clients_evaluator_and_invalidates_cached_scores() {
        let _guard = EVALUATOR_LOCK.lock().unwrap();
        let previous = Evaluator::current();
        let mut main = EngineStateInner::new();
        let mut batch = BatchEngines::default();
        let models = NnueRegistry::default();
        for id in ["a", "b"] {
            models
                .register(model(id), |_, mode| {
                    assert_eq!(mode, LoadMode::Validate);
                    Ok(None)
                })
                .unwrap();
        }
        let nnue = |key: &str, fv_scale| SearchEvaluator::Nnue {
            key: key.into(),
            fv_scale,
        };
        let cache = main.search.as_ref().unwrap().eval_hash();
        for (request, key, material, fv_scale) in [
            (nnue("a", 16), "a", None, 16),
            (nnue("b", 24), "b", None, 24),
            (nnue("a", 16), "a", None, 16),
            (nnue("a", 24), "a", None, 24),
            (
                SearchEvaluator::Material { level: 3 },
                "a",
                Some(MaterialLevel::Lv3),
                0,
            ),
            (nnue("a", 16), "a", None, 16),
            (
                SearchEvaluator::Material { level: 3 },
                "a",
                Some(MaterialLevel::Lv3),
                0,
            ),
            (
                SearchEvaluator::Material { level: 1 },
                "a",
                Some(MaterialLevel::Lv1),
                0,
            ),
        ] {
            cache.store(123, 45);
            prepare_main_search(&mut main, &mut batch, &models, Some(request), mock_load).unwrap();
            assert_eq!(batch.loaded_nnue.as_deref(), Some(key));
            assert_eq!(Evaluator::current(), Evaluator { material, fv_scale });
            assert_eq!(cache.probe(123), None);
        }
        prepare_main_search(
            &mut main,
            &mut batch,
            &models,
            Some(nnue("a", 16)),
            |_, _| panic!("同じ鍵を読み直した"),
        )
        .unwrap();
        cache.store(123, 45);
        prepare_main_search(
            &mut main,
            &mut batch,
            &models,
            Some(nnue("a", 16)),
            |_, _| panic!("同じ鍵を読み直した"),
        )
        .unwrap();
        assert_eq!(cache.probe(123), Some(45));
        let error = prepare_main_search(
            &mut main,
            &mut batch,
            &models,
            Some(nnue("missing", 16)),
            mock_load,
        )
        .unwrap_err();
        assert_eq!(error.code(), Some(ErrorCode::EvaluatorNotRegistered));
        previous.apply();
    }

    #[test]
    fn registering_the_same_key_only_checks_the_file_exists() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("a.nnue");
        std::fs::write(&path, []).unwrap();
        let candidate = || NnueModel {
            dir: dir.clone(),
            ..model("a")
        };
        let models = NnueRegistry::default();
        models
            .register(candidate(), |_, mode| {
                assert_eq!(mode, LoadMode::Validate);
                Ok(None)
            })
            .unwrap();
        models
            .register(candidate(), |_, _| panic!("登録したモデルを再検証した"))
            .unwrap();
        std::fs::remove_file(path).unwrap();
        assert!(
            models
                .register(candidate(), |_, _| panic!("削除済みのモデルを読んだ"))
                .is_err()
        );
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn invalid_model_fails_format_validation_without_stopping_search() {
        let mut main = EngineStateInner::new();
        let models = NnueRegistry::default();
        let release = hold_search(&mut main);
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("broken.nnue");
        let bytes = [0; 256];
        std::fs::write(&path, bytes).unwrap();
        let expected = detect_format(&bytes, bytes.len() as u64)
            .unwrap_err()
            .to_string();
        let broken = || NnueModel {
            dir: dir.clone(),
            ..model("broken")
        };
        assert_eq!(
            models.register(broken(), NnueModel::load).map(drop),
            Err(expected)
        );
        std::fs::remove_file(path).unwrap();
        assert_eq!(
            models.register(broken(), NnueModel::load).map(drop),
            Err("NNUE not found: broken".into())
        );
        std::fs::remove_dir(dir).unwrap();
        assert!(
            !main
                .active_search
                .as_ref()
                .unwrap()
                .stop_flag
                .load(Ordering::SeqCst)
        );
        release.send(()).unwrap();
        main.stop_and_reclaim();
    }

    #[test]
    fn conflicting_selections_preserve_the_running_search() {
        let mut main = EngineStateInner::new();
        let mut batch = BatchEngines::default();
        for id in ["a", "b"] {
            batch.workers.insert(id.into(), BatchWorker::new(None));
            batch.select_nnue(id, Arc::new(model(id))).unwrap();
        }
        batch.loaded_nnue = Some("b".into());
        let release = hold_search(&mut batch.worker("b").unwrap().inner);
        batch.worker("a").unwrap().inner.position = parse_position("startpos", None, None).unwrap();
        let error = batch
            .start(
                &mut main,
                "a",
                "search-a".into(),
                &shallow_search(),
                mock_load,
                |_| {},
            )
            .unwrap_err();
        assert_eq!(error.code(), Some(ErrorCode::EvaluatorInUse));
        assert_eq!(
            prepare_main_search(
                &mut main,
                &mut batch,
                &NnueRegistry::default(),
                None,
                mock_load
            )
            .unwrap_err()
            .code(),
            Some(ErrorCode::BatchAnalysisRunning)
        );
        let active = batch
            .worker("b")
            .unwrap()
            .inner
            .active_search
            .as_ref()
            .unwrap();
        assert!(!active.stop_flag.load(Ordering::SeqCst));
        release.send(()).unwrap();
        batch.stop("b", None);

        let release = hold_search(&mut main);
        batch.select_nnue("b", Arc::new(model("a"))).unwrap();
        assert_eq!(batch.loaded_nnue.as_deref(), Some("b"));
        assert_eq!(
            batch
                .worker("b")
                .unwrap()
                .selected_nnue
                .as_ref()
                .unwrap()
                .id,
            "a"
        );
        assert!(
            !main
                .active_search
                .as_ref()
                .unwrap()
                .stop_flag
                .load(Ordering::SeqCst)
        );
        release.send(()).unwrap();
        main.stop_and_reclaim();
    }

    #[test]
    fn concurrent_workers_keep_positions_and_ignore_stale_stops() {
        let _guard = EVALUATOR_LOCK.lock().unwrap();
        let previous = Evaluator::current();
        let mut main = EngineStateInner::new();
        let mut batch = BatchEngines::default();
        for (id, moves) in [("black", vec![]), ("white", vec!["7g7f".to_string()])] {
            let mut worker = BatchWorker::new(None);
            worker.inner.position = parse_position("startpos", Some(moves), None).unwrap();
            batch.workers.insert(id.to_string(), worker);
        }
        let params = shallow_search();
        let (black_tx, black_rx) = mpsc::channel();
        let (white_tx, white_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let wait = Duration::from_secs(10);
        let held = Cell::new(false);
        batch
            .start(
                &mut main,
                "black",
                "black-job".into(),
                &params,
                NnueModel::load,
                move |event| {
                    let info = matches!(event, EngineEvent::Info { .. });
                    black_tx.send(event).unwrap();
                    if info && !held.replace(true) {
                        let _ = release_rx.recv_timeout(wait * 2);
                    }
                },
            )
            .unwrap();
        assert!(matches!(
            black_rx.recv_timeout(wait),
            Ok(EngineEvent::Info { .. })
        ));
        assert!(batch.require_idle().is_err());

        let live_flag = Arc::clone(
            &batch
                .worker("black")
                .unwrap()
                .inner
                .active_search
                .as_ref()
                .unwrap()
                .stop_flag,
        );
        batch.stop("black", Some("previous-job"));
        assert!(!live_flag.load(Ordering::SeqCst));

        let concurrent = available_logical_cpus() >= 2;
        if concurrent {
            let worker = batch.worker("white").unwrap();
            let evaluator = worker.evaluator;
            worker.evaluator.fv_scale = 10;
            assert!(
                batch
                    .start(
                        &mut main,
                        "white",
                        "incompatible".into(),
                        &params,
                        NnueModel::load,
                        |_| {}
                    )
                    .is_err()
            );
            batch.worker("white").unwrap().evaluator = evaluator;
            batch
                .start(
                    &mut main,
                    "white",
                    "white-job".into(),
                    &params,
                    NnueModel::load,
                    move |event| {
                        white_tx.send(event).unwrap();
                    },
                )
                .unwrap();
            assert_legal_result(&white_rx, &batch.worker("white").unwrap().inner.position);
        }
        release_tx.send(()).unwrap();
        assert_legal_result(&black_rx, &batch.worker("black").unwrap().inner.position);
        batch.require_idle().unwrap();
        assert_eq!(Evaluator::current(), previous);
        batch.dispose();
    }

    fn assert_legal_result(events: &mpsc::Receiver<EngineEvent>, position: &Position) {
        while let Ok(event) = events.recv_timeout(Duration::from_secs(10)) {
            match event {
                EngineEvent::Info { .. } => {}
                EngineEvent::BestMove { mv, .. } => {
                    let mut legal = MoveList::new();
                    generate_legal_with_pass(position, &mut legal);
                    assert!(legal.iter().any(|candidate| candidate.to_usi() == mv));
                    return;
                }
                EngineEvent::Error { message } => panic!("{message}"),
            }
        }
        panic!(
            "Search did not produce a bestmove for {}",
            position.to_sfen()
        );
    }
}
