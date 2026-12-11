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
    moveClassName,
}: {
    move: KifMove;
    quiet: boolean;
    plyClassName?: string;
    moveClassName?: string;
}): ReactElement {
    return (
        <>
            <span
                className={cn("font-mono text-xs tabular-nums text-wafuu-sumi-light", plyClassName)}
            >
                {move.ply}
            </span>
            <span
                className={cn(
                    quiet ? "text-wafuu-sumi-light" : "font-medium text-wafuu-sumi",
                    moveClassName,
                )}
            >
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

/** 札の枠。手の長さで行の他の部品が動かないよう、幅を固定する。 */
const SLOT_CLASS =
    "flex h-7 w-30 shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md border px-2 text-sm";

/**
 * 決まった幅の札に手を切らずに収めるための出し方。札の中で文字に使える幅は約 90px で、
 * 手の文字 (印を含む) は 1 字 14px、手数は 1 桁 7px と間 6px。収まらなければ手数を省き、
 * それでも入らない長い手 (「☖同銀右上不成」など) は文字を一段小さくする。
 */
export function lastMoveFit(ply: number, moveText: string): { showPly: boolean; small: boolean } {
    const moveWidth = [...moveText].length * 14;
    const plyWidth = String(ply).length * 7 + 6;
    if (moveWidth + plyWidth <= 90) return { showPly: true, small: false };
    return { showPly: false, small: moveWidth > 90 };
}

/**
 * スマホの手番の行の直前の手。押すと対局中の棋譜を下から開く。対局中の一覧は読むだけで、押しても
 * 局面は動かない（PC の棋譜の欄と同じ）。押せる部品なので手の文字は切らない (lastMoveFit)。開始局面では同じ枠に
 * 「開始局面」を出す。押せる範囲は、行（32px）の上下の隙間までに留めて広げる。
 */
export function PlayLastMoveButton({
    showSearch,
    className,
}: {
    /** AI の手に、読んだ深さと局面数の列を出すか（AI の指す対局） */
    showSearch: boolean;
    className?: string;
}): ReactElement {
    const move = useShownLastMove();
    const [open, setOpen] = useState(false);
    const fit = move ? lastMoveFit(move.ply, pvMoveText(move.displayText)) : null;
    if (!move || !fit) {
        return (
            <span
                className={cn(
                    SLOT_CLASS,
                    "border-transparent text-xs text-wafuu-sumi-light",
                    className,
                )}
            >
                {t("match.playControls.initialPositionLabel")}
            </span>
        );
    }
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
                        SLOT_CLASS,
                        "relative border-border bg-wafuu-washi-warm before:absolute before:inset-x-0 before:-inset-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        className,
                    )}
                >
                    <LastMoveText
                        move={move}
                        quiet={false}
                        plyClassName={fit.showPly ? undefined : "hidden"}
                        moveClassName={fit.small ? "text-xs" : undefined}
                    />
                    <span aria-hidden className="ml-auto shrink-0 text-wafuu-sumi-light">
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
