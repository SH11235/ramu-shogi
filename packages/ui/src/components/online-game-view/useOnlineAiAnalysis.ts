import { type NnueSelection, NONE_NNUE_SELECTION, type PositionState } from "@shogi/app-core";
import type { AiSupportSettings, RoomClient, Seat } from "@shogi/match-client";
import type { RefObject } from "react";
import { useEffect, useEffectEvent, useState } from "react";
import { useLazyNnueLoader } from "../../hooks/useLazyNnueLoader";
import type { AiHintMove } from "../shogi-match/components/AiHintPanel";
import type { OnlineAnalysis } from "./onlineAnalysis";

/** 解析を始めた局面。候補手の表記と読み筋の再生は、この局面から行う */
interface AnalyzedPosition {
    position: PositionState;
    turn: "b" | "w";
    ply: number;
    /** そこまでの指し手の列。待ったの後に別の手を指した局面とも、手数だけでなく列で見分ける */
    movesKey: string;
}

/** 盤に出している局面 */
interface ViewedPosition {
    position: PositionState | null;
    turn: "b" | "w";
    /** 戻して見ている手数。最新の局面なら null */
    rewoundPly: number | null;
    movesKey: string;
}

interface UseOnlineAiAnalysisOptions {
    analysis?: OnlineAnalysis;
    client: RoomClient;
    seat: Seat;
    myAiSettings: AiSupportSettings["b"] | null;
    isGameOver: boolean;
    canSend: boolean;
    viewed: ViewedPosition;
    startSfenRef: RefObject<string>;
    movesRef: RefObject<string[]>;
    appliedEventIdRef: RefObject<number>;
}

/** 対局画面の AI 解析。対局者が対局中に使うときは、サーバーへ使用を届け出る */
export function useOnlineAiAnalysis({
    analysis,
    client,
    seat,
    myAiSettings,
    isGameOver,
    canSend,
    viewed,
    startSfenRef,
    movesRef,
    appliedEventIdRef,
}: UseOnlineAiAnalysisOptions) {
    const [analyzedPosition, setAnalyzedPosition] = useState<AnalyzedPosition | null>(null);
    const [pvPreviewMove, setPvPreviewMove] = useState<AiHintMove | null>(null);

    const recordsUse = myAiSettings !== null && seat !== "s" && !isGameOver;
    // 回数を決めた席は、サーバーが使用を数えられないと解析させない
    const analysisNeedsServer = recordsUse && myAiSettings.mode === "limited";

    /** 解析を始める。使用を届け出たら true */
    const requestAnalysis = (): boolean => {
        const { position, turn, rewoundPly, movesKey } = viewed;
        if (!position || (analysisNeedsServer && !canSend)) return false;
        const moves =
            rewoundPly === null ? movesRef.current : movesRef.current.slice(0, rewoundPly);
        const records = recordsUse && canSend;
        if (records) {
            client.consumeAnalysis({ eventId: appliedEventIdRef.current, ply: moves.length });
        }
        if (analysis) {
            setAnalyzedPosition({
                position,
                turn,
                ply: moves.length,
                movesKey,
            });
            void analysis.startAnalysis(startSfenRef.current, moves);
        }
        return records;
    };

    const [nnueSelection, setNnueSelection] = useState<NnueSelection>(NONE_NNUE_SELECTION);
    const { resolveNnue } = useLazyNnueLoader();

    const loadNnueEvent = useEffectEvent((sel: NnueSelection) => {
        if (!analysis?.loadNnue) return;
        resolveNnue(sel)
            .then((resolved) =>
                analysis.loadNnue?.(
                    resolved?.nnueId ?? null,
                    resolved?.layerStacks,
                    resolved?.fvScale,
                ),
            )
            .catch(console.error);
    });
    useEffect(() => {
        loadNnueEvent(nnueSelection);
    }, [nnueSelection]);

    return {
        analysisNeedsServer,
        requestAnalysis,
        analyzedPosition,
        /** 候補が、いま盤に出している局面のものか */
        isAnalysisCurrent: analyzedPosition?.movesKey === viewed.movesKey,
        pvPreviewMove,
        setPvPreviewMove,
        nnueSelection,
        setNnueSelection,
    };
}
