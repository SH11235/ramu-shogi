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

/** 盤に出している局面までで最後の手。待ったで取り消した手は数えない。 */
export function useShownLastMove(): KifMove | null {
    const { kifMoves, navigationState } = useNavigation();
    const ply = navigationState.currentPly;
    if (ply <= 0) return null;
    return kifMoves.find((move) => move.ply === ply) ?? null;
}

function LastMoveText({ move }: { move: KifMove }): ReactElement {
    return (
        <>
            <span className="shrink-0 font-mono text-xs tabular-nums text-wafuu-sumi-light">
                {move.ply}
            </span>
            {/* 幅が足りないときは、手番の文ではなく手の後ろ（相対表記・不成）を切る。 */}
            <span className="min-w-0 truncate font-medium text-wafuu-sumi">
                {pvMoveText(move.displayText)}
            </span>
        </>
    );
}

/** PC の手番の表示に添える直前の手。 */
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
                "flex min-w-0 items-baseline gap-1.5 whitespace-nowrap text-sm font-normal",
                className,
            )}
        >
            <LastMoveText move={move} />
        </span>
    );
}

/**
 * スマホの手番の行の直前の手。押すと対局中の棋譜を下から開く。対局中の一覧は読むだけで、押しても
 * 局面は動かない（PC の棋譜の欄と同じ）。札の見た目の高さは 28px のまま、押せる範囲を上下に広げる。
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
                        "relative flex h-7 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-wafuu-washi-warm px-2 text-sm before:absolute before:inset-x-0 before:-inset-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        className,
                    )}
                >
                    <LastMoveText move={move} />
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
