/**
 * 対局画面の棋譜の一覧。指し手を並べるだけ（解析・分岐の操作は持たない）。
 *
 * 対局中は最新の手へ自動で送り、押しても動かない。終局後は押した手の局面を盤に出せる。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigation } from "../contexts/NavigationContext";
import { formatEval } from "../utils/kifFormat";
import { formatNodeCount } from "../utils/searchLimits";
import { formatElapsedTime } from "../utils/timeFormat";

/** 列の幅: 手・指し手・消費、評価値、AI の読み（深さ・局面数）。 */
const ROW_GRIDS = {
    plain: "grid grid-cols-[1.75rem_minmax(0,1fr)_4rem] items-baseline gap-x-1.5",
    eval: "grid grid-cols-[1.75rem_minmax(0,1fr)_4rem_3.25rem] items-baseline gap-x-1.5",
    search: "grid grid-cols-[1.75rem_minmax(0,1fr)_4rem_2rem_3.25rem] items-baseline gap-x-1.5",
    evalSearch:
        "grid grid-cols-[1.75rem_minmax(0,1fr)_4rem_3.25rem_2rem_3.25rem] items-baseline gap-x-1.5",
};

interface PlayMoveListProps {
    /** 指し手を押して、その局面へ移れるか（終局後） */
    selectable: boolean;
    /** いま見ている手までだけ出す（対局中。待ったで取り消した手を並べない） */
    upToCurrent?: boolean;
    /** 評価値の列を出すか（評価値を見せる対局） */
    showEval?: boolean;
    /** AI の手に、読んだ深さと局面数の列を出すか（AI の指す対局） */
    showSearch?: boolean;
    /** 指し手の一覧（見出しの行を除く）に付ける。高さの上限はここで決める */
    className?: string;
}

export function PlayMoveList({
    selectable,
    upToCurrent = false,
    showEval = false,
    showSearch = false,
    className,
}: PlayMoveListProps): ReactElement {
    const { kifMoves: allMoves, navigationState, handlePlySelect } = useNavigation();
    const { currentPly } = navigationState;
    const kifMoves = upToCurrent ? allMoves.filter((move) => move.ply <= currentPly) : allMoves;
    const listRef = useRef<HTMLDivElement>(null);

    const visibleMoveCount = kifMoves.length;

    // 見ている手（対局中は最新の手）が見える位置へ送る。
    const revealCurrentMove = useEffectEvent((ply: number, moveCount: number) => {
        const list = listRef.current;
        if (!list || moveCount === 0) return;
        const current = kifMoves.some((move) => move.ply === ply)
            ? list.querySelector<HTMLElement>('[aria-current="true"]')
            : null;
        if (current) {
            current.scrollIntoView({ block: "nearest" });
        } else {
            list.scrollTop = 0;
        }
    });
    useEffect(() => {
        revealCurrentMove(currentPly, visibleMoveCount);
    }, [currentPly, visibleMoveCount]);

    if (visibleMoveCount === 0) {
        return (
            <p className={cn("px-1 py-2 text-sm text-wafuu-sumi-light", className)}>
                {t("match.playMoveList.emptyMessage")}
            </p>
        );
    }

    const rowGrid =
        ROW_GRIDS[
            showEval ? (showSearch ? "evalSearch" : "eval") : showSearch ? "search" : "plain"
        ];
    return (
        // 見出しも指し手と同じスクロールの中に置く。外に出すと、指し手の側だけスクロールバーの幅だけ
        // 狭くなり、見出しと値の列がずれる。上の余白は、前の手へ送ったときに見出しの下へ隠さないため。
        <div
            ref={listRef}
            className={cn(
                "flex min-h-0 scroll-pt-7 flex-col overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
                className,
            )}
        >
            <div
                className={cn(
                    rowGrid,
                    "sticky top-0 z-10 border-b border-border bg-wafuu-washi-warm px-1 pb-1 text-xs text-wafuu-sumi-light",
                )}
                aria-hidden="true"
            >
                <span className="text-right">{t("match.playMoveList.numberColumn")}</span>
                <span>{t("match.playMoveList.moveColumn")}</span>
                <span className="text-right">{t("match.playMoveList.elapsedColumn")}</span>
                {showEval && (
                    <span className="text-right">{t("match.playMoveList.evaluationColumn")}</span>
                )}
                {showSearch && (
                    <>
                        <span className="text-right">{t("match.playMoveList.depthColumn")}</span>
                        <span className="text-right">{t("match.playMoveList.nodesColumn")}</span>
                    </>
                )}
            </div>
            <ol aria-label={t("match.playMoveList.tableLabel")} className="flex flex-col pt-1">
                {kifMoves.map((move) => {
                    const isCurrent = move.ply === currentPly;
                    const mover = move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote");
                    const evalText = showEval ? formatEval(move.evalCp, move.evalMate) : "";
                    const search = showSearch ? move.engineSearch : undefined;
                    const content = (
                        <>
                            <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                {move.ply}
                            </span>
                            <span className="truncate">{move.displayText}</span>
                            <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                {move.elapsedMs !== undefined ? (
                                    formatElapsedTime(move.elapsedMs)
                                ) : (
                                    <span className="opacity-60">—</span>
                                )}
                            </span>
                            {showEval && (
                                // 評価値の色は符号ではなく、その手を指した側で決める（評価値グラフの線と同じ対応）。
                                <span
                                    className={cn(
                                        "text-right font-mono text-xs tabular-nums",
                                        mover === "sente" ? "text-wafuu-shu" : "text-wafuu-ai",
                                    )}
                                >
                                    {evalText || (
                                        <span className="text-wafuu-sumi-light/60">—</span>
                                    )}
                                </span>
                            )}
                            {showSearch && (
                                <>
                                    <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                        {search?.depth ?? ""}
                                    </span>
                                    <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                        {search?.nodes !== undefined
                                            ? formatNodeCount(search.nodes)
                                            : ""}
                                    </span>
                                </>
                            )}
                        </>
                    );
                    const rowClass = cn(
                        rowGrid,
                        "min-h-7 w-full content-center rounded px-1 text-left text-sm",
                        isCurrent
                            ? "bg-wafuu-kin/25 font-semibold text-wafuu-sumi"
                            : "text-wafuu-sumi",
                    );
                    return (
                        <li key={move.ply} className="min-w-0">
                            {selectable ? (
                                <button
                                    type="button"
                                    aria-current={isCurrent ? "true" : undefined}
                                    onClick={() => handlePlySelect(move.ply)}
                                    className={cn(
                                        rowClass,
                                        "hover:bg-background focus-visible:focus-ring-inset",
                                    )}
                                >
                                    {content}
                                </button>
                            ) : (
                                <span
                                    aria-current={isCurrent ? "true" : undefined}
                                    className={rowClass}
                                >
                                    {content}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
