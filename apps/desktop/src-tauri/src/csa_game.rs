//! CSA 対局マネージャと Tauri コマンド。
//!
//! - `csa_start`: 設定を受け取り CSA 対局セッションを開始する
//! - `csa_stop`: shutdown フラグを立て対局を中断する
//! - `csa_save_config` / `csa_load_config`: tauri-plugin-store への永続化
//!
//! セッション本体は [`crate::csa_session::run_csa_session`] が `tokio::task::spawn_blocking`
//! 経由で `rshogi_csa_client` の同期 API を駆動する (External / Builtin engine の
//! いずれも対応)。`SessionEventSink` から流れる `CsaSessionEvent` は mpsc を介して
//! `csa://session` チャネルに emit される。

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};

use tauri::{AppHandle, Emitter, State};
use tauri_plugin_store::StoreExt;
use tokio::sync::mpsc;

use crate::EngineState;
use crate::command_error::{CommandError, ErrorCode};
use crate::csa_engine::resolve_engine_path;
use crate::csa_session::run_csa_session;
use crate::csa_sink::TauriEventSink;
use crate::csa_types::{CsaConfig, CsaEngineType, CsaSessionEvent};
use crate::engine_lock::{EngineLock, EngineLockGuard};

/// CSA セッションイベントの Tauri チャネル名
const CSA_SESSION_EVENT: &str = "csa://session";

// ─── CsaGameManager ───

/// CSA 対局セッションを管理する。同時に 1 セッションのみ実行可能。
pub struct CsaGameManager {
    session_handle: StdMutex<Option<tokio::task::JoinHandle<()>>>,
    shutdown: Arc<AtomicBool>,
}

impl Default for CsaGameManager {
    fn default() -> Self {
        Self {
            session_handle: StdMutex::new(None),
            shutdown: Arc::new(AtomicBool::new(false)),
        }
    }
}

// ─── Session task ───

async fn run_csa_session_task(
    config: CsaConfig,
    engine_path: PathBuf,
    app: AppHandle,
    lock_guard: EngineLockGuard,
    engine_state: Arc<EngineState>,
    shutdown: Arc<AtomicBool>,
) {
    let (tx, mut rx) = mpsc::unbounded_channel::<CsaSessionEvent>();

    let app_clone = app.clone();
    let relay_handle = tokio::spawn(async move {
        while let Some(event) = rx.recv().await {
            let _ = app_clone.emit(CSA_SESSION_EVENT, &event);
        }
    });

    let sink = TauriEventSink::new(tx.clone());
    let sink = if config.engine.engine_type == CsaEngineType::Builtin {
        sink.with_builtin_scores()
    } else {
        sink
    };
    let result = run_csa_session(
        config,
        engine_path,
        engine_state,
        Arc::clone(&shutdown),
        sink,
    )
    .await;

    if let Err(err) = result {
        let (code, detail) = err.issue();
        let _ = tx.send(CsaSessionEvent::Error {
            kind: "session",
            message: err.to_string(),
            code: Some(code),
            detail,
        });
    }

    drop(tx);
    let _ = relay_handle.await;
    drop(lock_guard);
}

fn builtin_match_evaluator(mut evaluator: crate::Evaluator, nnue_loaded: bool) -> crate::Evaluator {
    if evaluator.material.is_none() && !nnue_loaded {
        evaluator.material = Some(rshogi_core::eval::MaterialLevel::Lv9);
    }
    evaluator
}

// ─── Tauri commands ───

#[tauri::command]
pub async fn csa_start(
    config: CsaConfig,
    app: AppHandle,
    manager: State<'_, Arc<CsaGameManager>>,
    engine_lock: State<'_, Arc<EngineLock>>,
    engine_state: State<'_, Arc<EngineState>>,
) -> Result<(), CommandError> {
    // 入力バリデーション
    if config.server.host.trim().is_empty() {
        return Err(CommandError::coded(
            ErrorCode::CsaHostEmpty,
            "Host is empty",
        ));
    }
    if config.server.port == 0 {
        return Err(CommandError::coded(
            ErrorCode::CsaPortInvalid,
            "Port is invalid",
        ));
    }
    if config.server.user_id.trim().is_empty() {
        return Err(CommandError::coded(
            ErrorCode::CsaUserIdEmpty,
            "User ID is empty",
        ));
    }

    // engine_path: External は registration から解決、Builtin は使用しない sentinel
    let engine_path_buf = match config.engine.engine_type {
        CsaEngineType::External => {
            let registration_id = config
                .engine
                .registration_id
                .as_deref()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    CommandError::coded(
                        ErrorCode::CsaEngineNotSelected,
                        "External engine is not selected",
                    )
                })?;
            let engine_path = resolve_engine_path(&app, registration_id)?;
            PathBuf::from(engine_path)
        }
        CsaEngineType::Builtin => PathBuf::from("<builtin>"),
    };

    let mut handle_guard = manager.session_handle.lock().map_err(|e| {
        CommandError::coded_with(
            ErrorCode::CsaInternalError,
            "CSA session handle is poisoned",
            e.to_string(),
        )
    })?;
    if handle_guard.is_some() {
        return Err(CommandError::coded(
            ErrorCode::CsaSessionAlreadyRunning,
            "CSA session is already running",
        ));
    }

    let lock_guard = engine_lock.acquire()?;
    crate::lock_engine(&engine_state.batch)?.require_idle()?;
    if config.engine.engine_type == CsaEngineType::Builtin {
        let mut inner = crate::lock_engine(&engine_state.inner)?;
        inner.stop_and_reclaim();
        let evaluator = builtin_match_evaluator(
            crate::Evaluator::current(),
            rshogi_core::nnue::is_nnue_initialized(),
        );
        evaluator.apply();
        inner.prepare_evaluator_cache(evaluator);
    }

    // shutdown フラグを reset (前回 run の残留値を消す)
    manager.shutdown.store(false, Ordering::SeqCst);
    let shutdown = Arc::clone(&manager.shutdown);

    let engine_state_clone = Arc::clone(&engine_state);
    let manager_clone = Arc::clone(&manager);

    let handle = tokio::spawn(async move {
        run_csa_session_task(
            config,
            engine_path_buf,
            app,
            lock_guard,
            engine_state_clone,
            shutdown,
        )
        .await;
        if let Ok(mut guard) = manager_clone.session_handle.lock() {
            *guard = None;
        }
    });

    *handle_guard = Some(handle);

    Ok(())
}

#[tauri::command]
pub async fn csa_stop(manager: State<'_, Arc<CsaGameManager>>) -> Result<(), String> {
    manager.shutdown.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn csa_save_config(app: AppHandle, config: CsaConfig) -> Result<(), CommandError> {
    let store = app.store("csa-store.json").map_err(config_store_failed)?;
    let value = serde_json::to_value(&config).map_err(config_store_failed)?;
    store.set("csa-config", value);
    store.save().map_err(config_store_failed)?;
    Ok(())
}

fn config_store_failed(error: impl std::fmt::Display) -> CommandError {
    CommandError::coded_with(
        ErrorCode::CsaConfigStoreFailed,
        "Failed to store CSA config",
        error.to_string(),
    )
}

#[tauri::command]
pub async fn csa_load_config(app: AppHandle) -> Result<Option<serde_json::Value>, CommandError> {
    let store = app.store("csa-store.json").map_err(config_store_failed)?;
    Ok(store.get("csa-config"))
}

#[cfg(test)]
mod evaluator_tests {
    use super::builtin_match_evaluator;
    use crate::Evaluator;
    use rshogi_core::eval::MaterialLevel;

    #[test]
    fn builtin_match_uses_material_only_when_no_evaluator_is_available() {
        let nnue = Evaluator {
            material: None,
            fv_scale: 14,
        };
        let material = Evaluator {
            material: Some(MaterialLevel::Lv3),
            ..nnue
        };
        assert_eq!(
            builtin_match_evaluator(nnue, false),
            Evaluator {
                material: Some(MaterialLevel::Lv9),
                ..nnue
            }
        );
        assert_eq!(builtin_match_evaluator(nnue, true), nnue);
        assert_eq!(builtin_match_evaluator(material, false), material);
        assert_eq!(builtin_match_evaluator(material, true), material);
    }
}
