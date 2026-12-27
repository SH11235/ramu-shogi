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
    let foreground = &events["foreground"];
    assert_eq!(super::FOREGROUND_EVENT, foreground["name"]);
    assert_eq!(
        serde_json::to_value(super::ForegroundPacket {
            request_id: "00000000-0000-4000-8000-000000000001",
            epoch: "7",
            sequence: 0,
            frame: super::ForegroundFrame::Replaced,
        })
        .unwrap(),
        foreground["control"],
    );
    let startup = serde_json::to_value(super::ForegroundPacket {
        request_id: "00000000-0000-4000-8000-000000000001",
        epoch: "7",
        sequence: 1,
        frame: super::ForegroundFrame::Started {
            event: super::EngineEvent::Info {
                depth: Some(0),
                seldepth: None,
                nodes: Some(0),
                nps: None,
                time_ms: None,
                score_cp: None,
                score_mate: None,
                multipv: Some(1),
                pv: None,
                hashfull: None,
                curr_move: None,
                curr_move_number: None,
            },
        },
    })
    .unwrap();
    assert_eq!(startup["type"], foreground["startupTag"]);
    assert_eq!(startup["event"]["type"], "info");
    assert_eq!(startup["event"]["depth"], 0);
    assert_eq!(
        serde_json::to_value(super::ForegroundRejection::AfterReplacement {
            epoch: "7".to_string(),
            error: "could not start".into(),
        })
        .unwrap(),
        foreground["rejection"],
    );
    assert_eq!(
        serde_json::to_value(super::ForegroundPacket {
            request_id: "00000000-0000-4000-8000-000000000001",
            epoch: "7",
            sequence: 2,
            frame: super::ForegroundFrame::Event {
                event: super::EngineEvent::BestMove {
                    mv: "7g7f".into(),
                    ponder: None
                },
            },
        })
        .unwrap(),
        foreground["event"],
    );
    assert_eq!(
        serde_json::to_value(super::ForegroundRejection::PreAdmission {
            error: super::CommandError::coded(super::ErrorCode::CsaGameRunning, "CSA owns engine"),
        })
        .unwrap(),
        foreground["denied"],
    );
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

#[tokio::test]
async fn layer_stacks_with_embedded_routing_needs_no_manual_settings() {
    use super::{
        DetectNnueFormatArgs, detect_nnue_format_cmd, is_nnue_compatible_cmd, nnue_settings,
        read_nnue_format,
    };
    use base64::{Engine, engine::general_purpose::STANDARD};
    use rshogi_core::nnue::NNUE_VERSION_LAYERSTACK_NUM_BUCKETS;

    let path = unique_temp_dir("embedded-routing");
    for dense in [false, true] {
        let head = if dense { ",Head=DenseConcat" } else { "" };
        let arch = format!(
            "Features=HalfKaHmMerged(Friend)[73305->1536x2],LayerStacks,l2=16,l3=64,padding={},ls_bucket=ownking:2{head}",
            "x".repeat(1200)
        );
        let mut bytes = Vec::new();
        for word in [NNUE_VERSION_LAYERSTACK_NUM_BUCKETS, 0, arch.len() as u32] {
            bytes.extend(word.to_le_bytes());
        }
        bytes.extend(arch.as_bytes());
        bytes.extend(2u32.to_le_bytes());
        let args = || DetectNnueFormatArgs {
            header: STANDARD.encode(&bytes),
            file_size: bytes.len() as u64,
        };
        let info = detect_nnue_format_cmd(args()).unwrap();
        assert_eq!(serde_json::to_value(info).unwrap()["embeddedRouting"], true);
        assert_eq!(is_nnue_compatible_cmd(args()).unwrap(), !dense);
        std::fs::write(&path, &bytes).unwrap();
        let result = read_nnue_format(&path).await;
        std::fs::remove_file(&path).unwrap();
        if dense {
            assert_eq!(result.err().as_deref(), Some("NNUE_INCOMPATIBLE"));
            continue;
        }
        assert!(result.unwrap().embedded_routing);
        let mut reader = std::io::Cursor::new(bytes);
        assert!(
            nnue_settings::prepare_routing(&mut reader, None)
                .unwrap()
                .is_none()
        );
        let manual = nnue_settings::LayerStacksOptions {
            bucket_mode: "kingrank9".into(),
            progress_buckets: None,
            progress_coeff_base64: None,
        };
        let err = nnue_settings::prepare_routing(&mut reader, Some(&manual))
            .err()
            .unwrap();
        assert_eq!(
            super::CommandError::from(err).code(),
            Some(super::ErrorCode::EmbeddedRoutingConflict)
        );
    }
}

#[test]
fn nnue_preflight_rejects_classic_halfkp_only_in_the_fixed_edition() {
    use super::{DetectNnueFormatArgs, is_nnue_compatible_cmd};
    use base64::{Engine, engine::general_purpose::STANDARD};
    use rshogi_core::nnue::{
        NNUE_VERSION, NNUE_VERSION_HALFKA, NNUE_VERSION_LAYERSTACK_NUM_BUCKETS,
    };

    let compatible = |version: u32, architecture: &str, buckets: Option<u32>| {
        let mut header = Vec::new();
        for word in [version, 0, architecture.len() as u32] {
            header.extend(word.to_le_bytes());
        }
        header.extend(architecture.as_bytes());
        if let Some(count) = buckets {
            header.extend(count.to_le_bytes());
        }
        is_nnue_compatible_cmd(DetectNnueFormatArgs {
            header: STANDARD.encode(&header),
            file_size: header.len() as u64,
        })
        .unwrap()
    };

    for version in [NNUE_VERSION, NNUE_VERSION_HALFKA] {
        assert_eq!(
            compatible(
                version,
                "Features=HalfKP(Friend)[125388->256x2],Network=AffineTransform[1<-32](AffineTransform[32<-32](AffineTransform[32<-512]))",
                None,
            ),
            !cfg!(all(
                feature = "edition-layerstacks-halfka_hm_merged-1536x15x64-none",
                not(feature = "edition-universal")
            )),
            "NNUE version {version:#x}"
        );
    }
    assert!(compatible(
        NNUE_VERSION_LAYERSTACK_NUM_BUCKETS,
        "Features=HalfKaHmMerged(Friend)[73305->1536x2],LayerStacks,l2=16,l3=64,FV_SCALE=28",
        Some(8),
    ));
}
