import { parseStudySfen, type Square } from "@shogi/app-core";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useBookViewer } from "../viewer/context";
import { squares } from "./reading";

interface EditorBoard {
    /** 盤に出す局面。 */
    sfen: string;
    /** 確かめる升。先頭を選んだ升にする。 */
    queue?: readonly number[];
    /** 駒の並びに誤りのある升。 */
    trouble?: readonly number[];
    /** 省くと、升を押せない。 */
    onSquare?: (square: Square) => void;
    busy?: boolean;
    overlay?: ReactNode;
}

/** 盤を、直している途中の盤に替える。 */
export function useEditorBoard({
    sfen,
    queue = [],
    trouble = [],
    onSquare,
    busy = false,
    overlay,
}: EditorBoard) {
    const { setBoardOverride } = useBookViewer();
    const handler = useRef(onSquare);
    useLayoutEffect(() => {
        handler.current = onSquare;
    });
    const enabled = !!onSquare && !busy;
    const selected = queue.length > 0 ? squares[queue[0]] : null;
    const marked = [...queue, ...trouble].map((i) => squares[i]).join(" ");
    useLayoutEffect(() => {
        setBoardOverride({
            position: parseStudySfen(sfen),
            squares: marked ? marked.split(" ") : [],
            selectedSquare: selected,
            dimmed: busy,
            overlay,
            onSquare: enabled ? (square) => handler.current?.(square as Square) : undefined,
        });
        return () => setBoardOverride(null);
    }, [sfen, marked, selected, setBoardOverride, enabled, busy, overlay]);
}
