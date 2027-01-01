import type { PositionState } from "@shogi/app-core";
import { useState } from "react";
import type { PassDisabledReason } from "../components/PassButton";
import type { PassRightsSettings } from "../types";
import { buildLegalCacheKey, type LegalMoveCache } from "../utils/legalMoveCache";
import { buildPassRightsOptionForLegalMoves } from "../utils/passRightsSettings";

/**
 * usePassRights の戻り値の型
 */
export interface UsePassRightsResult {
    // 状態
    canPassLegal: boolean;
    hasPassRights: boolean;
    passLegalKnown: boolean;
    canMakePassMove: boolean;
    shouldRenderPassButton: boolean;
    passButtonDisabledReason: PassDisabledReason | undefined;

    // アクション
    setCanPassLegal: (canPass: boolean) => void;
    getPassRightsOption: () => { passRights?: { sente: number; gote: number } };
}

/**
 * パスできるかどうかの判定と、パスのボタンの状態を管理するフック
 *
 * @param deps - 依存するプロパティとコールバック
 * @returns パス権の状態とアクション
 */
export function usePassRights(deps: {
    /** パス権設定 */
    passRightsSettings: PassRightsSettings | null;
    /** 現在の局面状態（ref経由で取得） */
    positionRef: React.RefObject<PositionState>;
    /** 対局中かどうか */
    isMatchRunning: boolean;
    /** 指し手履歴（合法手取得用） */
    moves: string[];
    /** 開始局面（合法手キャッシュのキー用） */
    startSfen: string;
    /** 合法手キャッシュ */
    legalCache: LegalMoveCache;
    /** 現在の手番のプレイヤー設定 */
    currentTurnRole: "human" | "engine";
}): UsePassRightsResult {
    const {
        passRightsSettings,
        positionRef,
        isMatchRunning,
        moves,
        startSfen,
        legalCache,
        currentTurnRole,
    } = deps;

    // パスが合法かどうかのキャッシュ状態
    const [canPassLegal, setCanPassLegal] = useState(false);

    /**
     * 合法手取得用のパス権オプションを返す
     * build_position（Rust側）はパス権を設定してからmovesを適用するため、
     * 現在のパス権ではなく初期パス権を渡す必要がある（二重消費を防ぐため）
     */
    const getPassRightsOption = (): {
        passRights?: { sente: number; gote: number };
    } => {
        if (!passRightsSettings) return {};
        return buildPassRightsOptionForLegalMoves(passRightsSettings, moves, startSfen);
    };

    // パス権の有無
    const position = positionRef.current;
    const hasPassRights = !!(position?.passRights && position.passRights[position.turn] > 0);

    // パス合法可否が計算済みか
    const passLegalKnown = legalCache.isCached(
        buildLegalCacheKey(startSfen, moves, getPassRightsOption()),
    );

    // パス可能かどうかの判定（合法手キャッシュに"pass"が含まれるかでのみ判定）
    // 判定前は楽観的に true とし、実際の適用時に再チェックする
    const canMakePassMove =
        isMatchRunning &&
        currentTurnRole === "human" &&
        !!hasPassRights &&
        (passLegalKnown ? canPassLegal : true);

    // ボタン表示可否（対局中でパス機能が有効な場合に表示）
    // パス権が0でも表示（レイアウトシフト防止）。非活性理由はdisabledReasonで管理。
    const shouldRenderPassButton = !!(
        isMatchRunning &&
        passRightsSettings?.enabled &&
        (passRightsSettings.senteInitialCount > 0 || passRightsSettings.goteInitialCount > 0) &&
        position?.passRights
    );

    // パスボタンの非活性理由
    const passButtonDisabledReason: PassDisabledReason | undefined = (() => {
        if (!isMatchRunning) return "match-not-running";
        if (currentTurnRole !== "human") return "not-your-turn";
        if (!hasPassRights) return "no-rights";
        if (passLegalKnown && !canPassLegal) return "in-check";
        return undefined;
    })();

    return {
        // 状態
        canPassLegal,
        hasPassRights,
        passLegalKnown,
        canMakePassMove,
        shouldRenderPassButton,
        passButtonDisabledReason,

        // アクション
        setCanPassLegal,
        getPassRightsOption,
    };
}
