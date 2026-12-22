/**
 * 終局の判子。盤の中央に押し、終局の理由を示す。
 * 終局のダイアログを閉じるまで残す（ダイアログの後ろで、何で終わったかを見せ続ける）。開き直したダイアログでは押さない。
 */

import type { GameResult, Player } from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { PawStamp } from "../../paw-stamp";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";

const STAMP_LABEL: Record<GameResult["reason"]["kind"], SimpleMessageId> = {
    resignation: "match.result.resignationStamp",
    checkmate: "match.result.mateStamp",
    time_expired: "match.result.timeoutStamp",
    win_declaration: "match.result.declarationStamp",
    repetition: "match.result.repetitionStamp",
    perpetual_check: "match.result.illegalMoveStamp",
};

/** 人が投了ボタンで終えた対局か（自分で終えたので、判子での知らせは要らない） */
export function isSelfResignation(
    result: GameResult,
    sides: Record<Player, { role: string }>,
): boolean {
    return result.reason.kind === "resignation" && sides[result.reason.loser].role === "human";
}

export function PlayEndStamp(): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { sides } = useMatchState();
    const result = play?.gameResult;
    if (
        !play ||
        !result ||
        !play.resultDialogOpen ||
        play.resultReopened ||
        isSelfResignation(result, sides)
    )
        return null;
    return <PawStamp label={t(STAMP_LABEL[result.reason.kind])} />;
}
