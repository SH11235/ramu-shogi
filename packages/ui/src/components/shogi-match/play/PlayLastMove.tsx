/**
 * 対局中の直前の手（「2 ☖3四歩」）。スマホは手番の行に押せる札として置き、押すと棋譜を下から開く。
 * PC は棋譜の欄が横にあるので、手番の表示の中に文字だけで出す。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useState } from "react";
import { BottomSheet } from "../components/BottomSheet";
import { useNavigation } from "../contexts/NavigationContext";
import type { KifMove } from "../utils/kifFormat";
import { pvMoveText } from "./PlayEngineReading";
import { PlayMoveList } from "./PlayMoveList";

/** 盤に出している局面までで最後の手。 */
export function useShownLastMove(): KifMove | null {
    const { kifMoves, navigationState } = useNavigation();
    const ply = navigationState.currentPly;
    if (ply <= 0) return null;
    return kifMoves.find((move) => move.ply === ply) ?? null;
}

function LastMoveText({
    move,
    quiet,
    plyClassName,
}: {
    move: KifMove;
    quiet: boolean;
    plyClassName?: string;
}): ReactElement {
    return (
        <>
            <span
                className={cn("font-mono text-xs tabular-nums text-wafuu-sumi-light", plyClassName)}
            >
                {move.ply}
            </span>
            <span className={quiet ? "text-wafuu-sumi-light" : "font-medium text-wafuu-sumi"}>
                {pvMoveText(move.displayText)}
            </span>
        </>
    );
}

/** PC の手番の表示に添える直前の手。同じ手を横の棋譜の欄でも強めているので、補足の強さに留める。 */
export function PlayLastMoveText({
    move,
    className,
}: {
    move: KifMove;
    className?: string;
}): ReactElement {
    return (
        <span
            className={cn(
                "flex items-baseline gap-1.5 whitespace-nowrap text-sm font-normal",
                className,
            )}
        >
            <LastMoveText move={move} quiet />
        </span>
    );
}

/**
 * スマホの手番の行の直前の手。押すと対局中の棋譜を下から開く。対局中の一覧は読むだけで、押しても
 * 局面は動かない（PC の棋譜の欄と同じ）。押せる部品なので手の文字は切らず、行の幅が足りないときは
 * 手数を落とし、それでも足りなければ手番の文の側を切る。押せる範囲は、行（32px）の上下の隙間までに留めて広げる。
 */
export function PlayLastMoveButton({
    showSearch,
    className,
}: {
    /** AI の手に、読んだ深さと局面数の列を出すか（AI の指す対局） */
    showSearch: boolean;
    className?: string;
}): ReactElement | null {
    const move = useShownLastMove();
    const [open, setOpen] = useState(false);
    if (!move) return null;
    return (
        <BottomSheet
            open={open}
            onOpenChange={setOpen}
            title={t("match.engineReading.recordButton")}
            trigger={
                <button
                    type="button"
                    aria-label={t("match.playControls.lastMoveButton", {
                        ply: move.ply,
                        move: pvMoveText(move.displayText),
                    })}
                    className={cn(
                        "relative flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-wafuu-washi-warm px-2 text-sm before:absolute before:inset-x-0 before:-inset-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        className,
                    )}
                >
                    {/* 行が狭いときは手数を先に落とし、手番の文を残す（手数は棋譜で分かる）。 */}
                    <LastMoveText move={move} quiet={false} plyClassName="@max-[16rem]:hidden" />
                    <span aria-hidden className="shrink-0 text-wafuu-sumi-light">
                        ›
                    </span>
                </button>
            }
        >
            <PlayMoveList
                selectable={false}
                upToCurrent
                showSearch={showSearch}
                className="max-h-[60svh]"
            />
        </BottomSheet>
    );
}
