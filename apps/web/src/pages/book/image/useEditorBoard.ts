import { parseStudySfen, type Square } from "@shogi/app-core";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useBookViewer } from "../viewer/context";
import { squares } from "./reading";

export function useEditorBoard(
    key: string,
    queue: number[],
    select: ((square: Square) => void) | null,
    busy = false,
    overlay?: ReactNode,
) {
    const { setBoardOverride } = useBookViewer();
    const handler = useRef(select);
    useLayoutEffect(() => {
        handler.current = select;
    });
    const enabled = !!select && !busy;
    useLayoutEffect(() => {
        setBoardOverride({
            position: parseStudySfen(key),
            squares: queue.map((i) => squares[i]),
            selectedSquare: squares[queue[0]] ?? null,
            dimmed: busy,
            overlay,
            onSquare: enabled ? (square) => handler.current?.(square as Square) : undefined,
        });
        return () => setBoardOverride(null);
    }, [key, queue, setBoardOverride, enabled, busy, overlay]);
}
