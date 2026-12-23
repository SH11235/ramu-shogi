/**
 * 終局の「分かれ目」の行。対局中に AI が読んだ評価値がいちばん大きく動いた手を 1 つ出し、押すとその局面を開く。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { pvMoveText } from "../../../notation/moveDisplay";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { formatEval } from "../utils/kifFormat";
import { evalTextColor } from "../utils/kifuEvalClassName";
import { findTurningPoint, type TurningPoint } from "../utils/turningPoint";

/** 分かれ目の手。AI の読みを出さない設定の対局と、評価値の記録が足りない対局では null。 */
export function useTurningPoint(): TurningPoint | null {
    const { play } = useShogiMatchConfig();
    const { displaySettings } = useMatchState();
    const { kifMoves } = useNavigation();
    if (!play?.gameResult || !displaySettings.showEngineReading) return null;
    return findTurningPoint(kifMoves, play.gameResult.winner, play.startPly);
}

export function PlayTurningPoint({ className }: { className?: string }): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { handlePlySelect } = useNavigation();
    const turningPoint = useTurningPoint();
    if (!play || !turningPoint) return null;
    return (
        <TurningPointButton
            turningPoint={turningPoint}
            onSelect={(ply) => {
                play.closeResultDialog();
                handlePlySelect(ply);
            }}
            className={className}
            data-usage-action="play.turning_point"
        />
    );
}

export function TurningPointButton({
    turningPoint: { move, before, after },
    onSelect,
    className,
    "data-usage-action": usageAction,
}: {
    turningPoint: TurningPoint;
    onSelect: (ply: number) => void;
    className?: string;
    /** 押した回数を数えるときの項目名。省くと数えない */
    "data-usage-action"?: string;
}): ReactElement {
    const moveText = pvMoveText(move.displayText);
    const beforeText = formatEval(before.scoreCp, before.scoreMate);
    const afterText = formatEval(after.scoreCp, after.scoreMate);
    return (
        <button
            data-usage-action={usageAction}
            type="button"
            aria-label={t("match.result.openTurningPointButton", {
                ply: move.ply,
                move: moveText,
                before: beforeText,
                after: afterText,
            })}
            className={cn(
                "flex min-h-11 w-full items-center gap-3 border-y border-border text-left text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                className,
            )}
            onClick={() => onSelect(move.ply)}
        >
            <span className="shrink-0 text-xs text-wafuu-sumi-light">
                {t("match.result.turningPointLabel")}
            </span>
            {/* 文字を大きくした狭い画面では、指し手を切らずに評価値を次の行へ送る。 */}
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 py-1">
                <span className="font-semibold">
                    <span className="mr-1.5 font-mono text-xs font-normal tabular-nums text-wafuu-sumi-light">
                        {move.ply}
                    </span>
                    {moveText}
                </span>
                <span className="text-xs tabular-nums text-wafuu-sumi-light">
                    <span className={evalTextColor(before.scoreCp, before.scoreMate)}>
                        {beforeText}
                    </span>{" "}
                    →{" "}
                    <span
                        className={cn(
                            "font-semibold",
                            evalTextColor(after.scoreCp, after.scoreMate),
                        )}
                    >
                        {afterText}
                    </span>
                </span>
            </span>
            <span aria-hidden className="shrink-0 text-wafuu-sumi-light">
                ›
            </span>
        </button>
    );
}
