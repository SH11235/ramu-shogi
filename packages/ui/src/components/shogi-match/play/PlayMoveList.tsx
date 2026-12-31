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
import { formatEval, type KifMove } from "../utils/kifFormat";
import { evalTextColor } from "../utils/kifuEvalClassName";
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

interface MoveListProps {
    kifMoves: readonly KifMove[];
    currentPly: number;
    /** 指し手を押したとき。省くと押せない */
    onPlySelect?: (ply: number) => void;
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
    ...props
}: Pick<MoveListProps, "showEval" | "showSearch" | "className"> & {
    /** 指し手を押して、その局面へ移れるか（終局後） */
    selectable: boolean;
    /** いま見ている手までだけ出す（対局中。待ったで取り消した手を並べない） */
    upToCurrent?: boolean;
}): ReactElement {
    const { kifMoves, navigationState, handlePlySelect } = useNavigation();
    const { currentPly } = navigationState;
    return (
        <MoveList
            {...props}
            kifMoves={upToCurrent ? kifMoves.filter((move) => move.ply <= currentPly) : kifMoves}
            currentPly={currentPly}
            onPlySelect={selectable ? handlePlySelect : undefined}
        />
    );
}

/** 一覧の上に留める見出しに隠れる高さ。 */
const HEADER_HEIGHT_PX = 28;

/** 指し手の一覧。いま見ている手が見える位置へ、自動で送る。 */
export function MoveList({
    kifMoves,
    currentPly,
    onPlySelect,
    showEval = false,
    showSearch = false,
    className,
}: MoveListProps): ReactElement {
    const listRef = useRef<HTMLDivElement>(null);

    const visibleMoveCount = kifMoves.length;

    // 見ている手が見える位置へ送る。開始局面には指し手の行がないので、先頭に戻す。
    const showCurrent = () => {
        const list = listRef.current;
        if (!list || visibleMoveCount === 0) return;
        const current =
            currentPly === 0 ? null : list.querySelector<HTMLElement>('[aria-current="true"]');
        if (current) {
            // scrollIntoView は、一覧が画面の下にはみ出しているとページごと送って盤を隠す。
            const { top, bottom } = list.getBoundingClientRect();
            const row = current.getBoundingClientRect();
            const above = row.top - (top + HEADER_HEIGHT_PX);
            const below = row.bottom - bottom;
            if (above < 0) list.scrollTop += above;
            else if (below > 0) list.scrollTop += below;
        } else {
            list.scrollTop = 0;
        }
    };
    useEffect(showCurrent, [currentPly, visibleMoveCount]);
    // 終局で上の欄が替わると一覧の高さも変わる。手が進まなくても、見ている手を外に出したままにしない。
    const onResize = useEffectEvent(showCurrent);
    const isEmpty = visibleMoveCount === 0;
    useEffect(() => {
        const list = listRef.current;
        if (!list || isEmpty || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => onResize());
        observer.observe(list);
        return () => observer.disconnect();
    }, [isEmpty]);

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
        // 狭くなり、見出しと値の列がずれる。
        <div
            ref={listRef}
            className={cn(
                "flex min-h-0 flex-col overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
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
                                <span
                                    className={cn(
                                        "text-right font-mono text-xs tabular-nums",
                                        evalTextColor(move.evalCp, move.evalMate),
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
                            {onPlySelect ? (
                                <button
                                    type="button"
                                    aria-current={isCurrent ? "true" : undefined}
                                    onClick={() => onPlySelect(move.ply)}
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
