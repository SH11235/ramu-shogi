//! `SessionEventSink` の Tauri 側実装。
//!
//! `rshogi_csa_client` の対局ループから発火される [`SessionProgress`] を
//! [`CsaSessionEvent`] に変換し、tokio mpsc 経由で UI 中継タスクに渡す。
//!
//! UI receiver (mpsc 受信側) が閉じた場合、即時 abort せず graceful shutdown
//! 経路へ流すために `should_continue` で `false` を返し、対局ループ側で
//! best-effort closure (CHUDAN → LOGOUT → close) を経由させる。

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use rshogi_core::types::Value;
use rshogi_csa_client::events::{SessionError, SessionEventSink, SessionProgress, SinkError};
use tokio::sync::mpsc::UnboundedSender;

use crate::csa_types::{CsaSearchInfo, CsaSessionEvent};

/// `tx` が閉じた時の inner error。
#[derive(Debug, thiserror::Error)]
#[error("UI receiver closed")]
pub struct ReceiverClosed;

/// Tauri UI へ `CsaSessionEvent` を流す sink。
pub struct TauriEventSink {
    tx: UnboundedSender<CsaSessionEvent>,
    receiver_closed: Arc<AtomicBool>,
    builtin_engine: bool,
    pub(crate) continue_after_game: bool,
}

impl TauriEventSink {
    /// 新しい sink を作成する。
    pub fn new(tx: UnboundedSender<CsaSessionEvent>) -> Self {
        Self {
            tx,
            receiver_closed: Arc::new(AtomicBool::new(false)),
            builtin_engine: false,
            continue_after_game: false,
        }
    }

    pub(crate) fn with_builtin_scores(mut self) -> Self {
        self.builtin_engine = true;
        self
    }
}

fn show_builtin_mate(search: &mut CsaSearchInfo) {
    if let Some(plies) = search
        .score_cp
        .and_then(|score| crate::mate_score(Value::new(score)))
    {
        search.score_cp = None;
        search.score_mate = Some(plies);
    }
}

impl SessionEventSink for TauriEventSink {
    fn on_event(&mut self, event: SessionProgress) -> Result<(), SinkError> {
        let mut csa_event = match event {
            SessionProgress::GameEnded(ref end) if self.continue_after_game => {
                use rshogi_csa_client::protocol::GameResult;
                self.continue_after_game = matches!(
                    end.result,
                    GameResult::Win | GameResult::Lose | GameResult::Draw
                );
                CsaSessionEvent::from_session_progress(event)
            }
            SessionProgress::Disconnected {
                reason: rshogi_csa_client::events::DisconnectReason::GameOver,
            } if self.continue_after_game => CsaSessionEvent::Connected,
            _ => CsaSessionEvent::from_session_progress(event),
        };
        if self.builtin_engine {
            match &mut csa_event {
                CsaSessionEvent::SearchInfo { info }
                | CsaSessionEvent::Move {
                    search: Some(info), ..
                } => show_builtin_mate(info),
                _ => {}
            }
        }
        match self.tx.send(csa_event) {
            Ok(()) => Ok(()),
            Err(_) => {
                // UI receiver が閉じた場合、対局ループは即 abort せず graceful shutdown
                // 経路へ流す。NonFatal を返すと対局継続するため、receiver_closed フラグを
                // 立てて should_continue から false を返すことで CHUDAN → LOGOUT → close の
                // best-effort closure に到達させる。
                self.receiver_closed.store(true, Ordering::SeqCst);
                Err(SinkError::NonFatal(Box::new(ReceiverClosed)))
            }
        }
    }

    fn on_error(&mut self, error: &SessionError) -> Result<(), SinkError> {
        if !matches!(error, SessionError::Shutdown) {
            let _ = self.tx.send(CsaSessionEvent::from_session_error(error));
        }
        Ok(())
    }

    fn should_continue(&self) -> bool {
        !self.receiver_closed.load(Ordering::SeqCst)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc::unbounded_channel;

    #[test]
    fn user_shutdown_reports_a_disconnect_without_an_error() {
        use rshogi_csa_client::events::DisconnectReason;
        let (tx, mut rx) = unbounded_channel();
        let mut sink = TauriEventSink::new(tx);
        sink.on_error(&SessionError::Shutdown).unwrap();
        sink.on_event(SessionProgress::Disconnected {
            reason: DisconnectReason::Shutdown,
        })
        .unwrap();
        assert!(
            matches!(rx.try_recv(), Ok(CsaSessionEvent::Disconnected { reason }) if reason == "shutdown")
        );
        assert!(rx.try_recv().is_err());
    }

    #[test]
    fn session_errors_carry_a_code_for_the_display_language() {
        let (tx, mut rx) = unbounded_channel();
        let mut sink = TauriEventSink::new(tx);
        sink.on_error(&SessionError::Protocol("bad line".to_owned()))
            .unwrap();
        let event = serde_json::to_value(rx.try_recv().unwrap()).unwrap();
        assert_eq!(event["code"], "csaSessionFailed");
        assert_eq!(event["kind"], "protocol");
        assert!(event["detail"].as_str().unwrap().contains("bad line"));
    }

    #[test]
    fn series_keeps_connecting_only_after_an_intermediate_completed_game() {
        use rshogi_csa_client::events::{DisconnectReason, GameEndEvent, GameEndReason};
        use rshogi_csa_client::protocol::GameResult;

        for (remaining, result, continuing) in [
            (true, GameResult::Win, true),
            (true, GameResult::Draw, true),
            (true, GameResult::Lose, true),
            (true, GameResult::Interrupted, false),
            (true, GameResult::Censored, false),
            (false, GameResult::Win, false),
        ] {
            let (tx, mut rx) = unbounded_channel();
            let mut sink = TauriEventSink::new(tx);
            sink.continue_after_game = remaining;
            sink.on_event(SessionProgress::GameEnded(GameEndEvent {
                result,
                reason: GameEndReason::Resign,
                winner: None,
                raw_result_line: None,
                raw_reason_line: None,
            }))
            .unwrap();
            sink.on_event(SessionProgress::Disconnected {
                reason: DisconnectReason::GameOver,
            })
            .unwrap();
            assert_eq!(sink.continue_after_game, continuing);
            assert!(matches!(
                rx.try_recv(),
                Ok(CsaSessionEvent::GameEnded { .. })
            ));
            if continuing {
                assert!(matches!(rx.try_recv(), Ok(CsaSessionEvent::Connected)));
            } else {
                assert!(matches!(
                    rx.try_recv(),
                    Ok(CsaSessionEvent::Disconnected { .. })
                ));
            }
            assert!(rx.try_recv().is_err());
        }
    }

    #[test]
    fn forwards_event_to_channel() {
        let (tx, mut rx) = unbounded_channel();
        let mut sink = TauriEventSink::new(tx);
        sink.on_event(SessionProgress::Connected).unwrap();
        let event = rx.try_recv().expect("event should be queued");
        assert!(matches!(event, CsaSessionEvent::Connected));
    }

    #[test]
    fn marks_receiver_closed_on_send_error() {
        let (tx, rx) = unbounded_channel();
        drop(rx);
        let mut sink = TauriEventSink::new(tx);
        let result = sink.on_event(SessionProgress::Connected);
        assert!(matches!(result, Err(SinkError::NonFatal(_))));
        assert!(!sink.should_continue());
    }

    #[test]
    fn only_builtin_scores_are_decoded_to_mate() {
        use rshogi_csa_client::events::SearchInfoSnapshot;

        for (builtin, score_cp, expected_mate) in [
            (true, Value::mate_in(3).raw(), Some(3)),
            (true, Value::mated_in(2).raw(), Some(-2)),
            (true, Value::INFINITE.raw(), None),
            (true, 123, None),
            (false, Value::mate_in(3).raw(), None),
        ] {
            let (tx, mut rx) = unbounded_channel();
            let mut sink = TauriEventSink::new(tx);
            if builtin {
                sink = sink.with_builtin_scores();
            }
            sink.on_event(SessionProgress::SearchInfo(SearchInfoSnapshot {
                score_cp: Some(score_cp),
                ..SearchInfoSnapshot::default()
            }))
            .unwrap();
            let CsaSessionEvent::SearchInfo { info } = rx.try_recv().unwrap() else {
                panic!("expected a search info event");
            };
            assert_eq!(info.score_mate, expected_mate);
            assert_eq!(info.score_cp, expected_mate.is_none().then_some(score_cp));
        }
    }
}
