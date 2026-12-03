use rshogi_core::search::{AnalysisBudget, AnalysisEndReason, AnalysisRunHandle, AnalysisSession};

use super::*;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Budget {
    Unlimited,
    Time { milliseconds: u64 },
    Nodes { nodes: u64 },
}

impl From<Budget> for AnalysisBudget {
    fn from(value: Budget) -> Self {
        match value {
            Budget::Unlimited => Self::Unlimited,
            Budget::Time { milliseconds } => Self::Time(milliseconds),
            Budget::Nodes { nodes } => Self::Nodes(nodes),
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub(crate) enum Message {
    Info(EngineEvent),
    Finished(serde_json::Value),
    Error(String),
}

pub(crate) struct Analysis {
    pub(crate) session_id: String,
    handle: AnalysisRunHandle,
    thread: thread::JoinHandle<AnalysisSession>,
    finished: Arc<AtomicBool>,
}

impl Analysis {
    pub(crate) fn running(&self) -> bool {
        !self.finished.load(Ordering::Acquire) && !self.thread.is_finished()
    }

    pub(crate) fn pause(&self, session_id: &str, run_id: u32) {
        if self.session_id == session_id && self.handle.run_id() == run_id {
            self.handle.pause();
        }
    }

    pub(crate) fn reclaim(self) -> Result<AnalysisSession, String> {
        self.handle.pause();
        self.thread
            .join()
            .map_err(|_| "Analysis worker panicked".to_string())
    }

    pub(crate) fn spawn(
        session_id: String,
        mut session: AnalysisSession,
        budget: Budget,
        emit: impl Fn(Message) + Send + Sync + 'static,
    ) -> Result<Self, String> {
        let handle = session.prepare(budget.into()).map_err(|e| e.to_string())?;
        let control = handle.clone();
        let result_id = session_id.clone();
        let finished = Arc::new(AtomicBool::new(false));
        let worker_finished = Arc::clone(&finished);
        let emit = Arc::new(emit);
        let worker = thread::Builder::new()
            .name("book-analysis".into())
            .stack_size(SEARCH_STACK_SIZE)
            .spawn(move || {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let updates_channel = Arc::clone(&emit);
                    let mut updates = UpdateThrottle::default();
                    session.run_with_updates(
                        &control,
                        Some(|info: &SearchInfo| { emit(Message::Info(info_event(info))); }),
                        SearchUpdateOptions { min_nodes: SEARCH_UPDATE_MIN_NODES, ..Default::default() },
                        move |update: &SearchUpdate<'_>| {
                            for event in updates.accept(update, Instant::now()) {
                                updates_channel(Message::Info(event));
                            }
                        },
                    )
                }));
                worker_finished.store(true, Ordering::Release);
                let message = match result {
                    Ok(Ok(finished)) => {
                        let reason = match finished.reason {
                            AnalysisEndReason::Paused => "paused",
                            AnalysisEndReason::BudgetReached => "budgetReached",
                            AnalysisEndReason::DepthReached => "depthReached",
                            AnalysisEndReason::Terminal => "terminal",
                        };
                        Message::Finished(serde_json::json!({
                            "sessionId": result_id, "runId": finished.run_id, "reason": reason,
                            "resumable": finished.resumable, "completedDepth": finished.result.depth,
                            "bestmove": (!finished.result.best_move.is_none()).then(|| finished.result.best_move.to_usi()),
                            "nodes": finished.result.nodes, "timeMs": finished.time_ms,
                            "totalTimeMs": finished.total_time_ms, "totalNodes": finished.total_nodes,
                            "workerDepths": finished.worker_depths,
                        }))
                    }
                    Ok(Err(error)) => Message::Error(error.to_string()),
                    Err(panic) => {
                        emit(Message::Error("Analysis worker panicked".into()));
                        std::panic::resume_unwind(panic)
                    }
                };
                emit(message);
                session
            }).map_err(|e| e.to_string())?;
        Ok(Self {
            session_id,
            handle,
            thread: worker,
            finished,
        })
    }

    pub(crate) fn run_id(&self) -> u32 {
        self.handle.run_id()
    }
}
