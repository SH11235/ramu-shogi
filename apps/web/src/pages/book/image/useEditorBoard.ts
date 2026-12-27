import { parseStudySfen, type Square } from "@shogi/app-core";
import { useLayoutEffect, useRef } from "react";
import { type BoardOverride, useBookViewer } from "../viewer/context";
import { squares } from "./reading";

interface EditorBoard
    extends Pick<BoardOverride, "flipped" | "overlay" | "onPiecePointerDown" | "onCancel"> {
    /** 盤に出す局面。 */
    sfen: string;
    /** 枠を付ける升。 */
    marked?: readonly number[];
    selected?: Square | null;
    /** 省くと、升を押せない。 */
    onSquare?: (square: Square) => void;
    busy?: boolean;
}

/** 盤を、直している途中の盤に替える。 */
export function useEditorBoard({
    sfen,
    flipped,
    marked = [],
    selected = null,
    busy = false,
    overlay,
    ...handlers
}: EditorBoard) {
    const { setBoardOverride } = useBookViewer();
    const latest = useRef(handlers);
    useLayoutEffect(() => {
        latest.current = handlers;
    });
    const pressable = !!handlers.onSquare && !busy;
    const draggable = !!handlers.onPiecePointerDown;
    const cancelable = !!handlers.onCancel;
    const names = marked.map((i) => squares[i]).join(" ");
    useLayoutEffect(() => {
        setBoardOverride({
            position: parseStudySfen(sfen),
            flipped,
            squares: names ? names.split(" ") : [],
            selectedSquare: selected,
            dimmed: busy,
            overlay,
            onSquare: pressable
                ? (square) => latest.current.onSquare?.(square as Square)
                : undefined,
            onPiecePointerDown: draggable
                ? (...args) => latest.current.onPiecePointerDown?.(...args)
                : undefined,
            onCancel: cancelable ? () => latest.current.onCancel?.() : undefined,
        });
        return () => setBoardOverride(null);
    }, [
        sfen,
        flipped,
        names,
        selected,
        setBoardOverride,
        pressable,
        draggable,
        cancelable,
        busy,
        overlay,
    ]);
}
