import { parseStudySfen, type Square } from "@shogi/app-core";
import { useLayoutEffect, useRef } from "react";
import { type BoardOverride, useBookViewer } from "../viewer/context";
import { squares } from "./reading";

interface EditorBoard extends Pick<BoardOverride, "overlay" | "onPiecePointerDown" | "onCancel"> {
    /** 盤に出す局面。 */
    sfen: string;
    /** 確かめる升。 */
    queue?: readonly number[];
    /** 選んだ升。省くと、確かめる升の先頭。 */
    selected?: Square | null;
    /** 直す駒のある升。 */
    trouble?: readonly number[];
    /** 省くと、升を押せない。 */
    onSquare?: (square: Square) => void;
    busy?: boolean;
}

/** 盤を、直している途中の盤に替える。 */
export function useEditorBoard({
    sfen,
    queue = [],
    selected = queue.length > 0 ? squares[queue[0]] : null,
    trouble = [],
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
    const marked = [...queue, ...trouble].map((i) => squares[i]).join(" ");
    useLayoutEffect(() => {
        setBoardOverride({
            position: parseStudySfen(sfen),
            squares: marked ? marked.split(" ") : [],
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
    }, [sfen, marked, selected, setBoardOverride, pressable, draggable, cancelable, busy, overlay]);
}
