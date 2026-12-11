import type { RefObject } from "react";
import { useLayoutEffect, useState } from "react";

// 盤の欄 (上下の持ち駒の段を含む) の高さは、マスを c px とするとおよそ 10.6c + 82px、幅は 9c + 33px。
const SECTION_HEIGHT_PER_CELL = 10.6;
const SECTION_HEIGHT_EXTRA = 82;
const BOARD_CELLS = 9;
const BOARD_DECORATION_WIDTH = 33;
// 棋譜を見るだけの画面のもとの上限 (85svh - 222px)。盤の上の行がアプリの帯と手番の行だけの画面は、
// この上限で盤の下の行まで収まる。
const BASE_HEIGHT_RATIO = 0.85;
const BASE_HEIGHT_OFFSET = 222;

/** 画面の高さ (H)・盤の欄の上端・盤の欄の下に要る高さから、盤の欄の幅の上限を決める。 */
export function fitBoardWidth({
    screenHeight,
    boardTop,
    belowBoard,
}: {
    screenHeight: number;
    boardTop: number;
    belowBoard: number;
}): number {
    const base = BASE_HEIGHT_RATIO * screenHeight - BASE_HEIGHT_OFFSET;
    const available = screenHeight - boardTop - belowBoard;
    const cell = Math.floor((available - SECTION_HEIGHT_EXTRA) / SECTION_HEIGHT_PER_CELL);
    return Math.floor(Math.min(base, cell * BOARD_CELLS + BOARD_DECORATION_WIDTH));
}

/**
 * 棋譜を見るだけの画面で、盤の下の行 (評価値・操作・手送り) までが最初の画面に入るよう、盤の欄の
 * 幅の上限を返す。盤の上に案内や対局者の行が足される画面 (観戦の中継など) でも、実際の上端と
 * 下の行の高さを測って決める。画面の高さはブラウザの操作の帯が出ているときの高さ (svh) で測り、
 * 帯が縮むたびに盤の大きさが変わらないようにする。測るまでは null。
 */
export function useFitBoardWidth(
    enabled: boolean,
    boardRef: RefObject<HTMLElement | null>,
): number | null {
    const [width, setWidth] = useState<number | null>(null);

    useLayoutEffect(() => {
        const board = boardRef.current;
        const layout = board?.parentElement;
        if (!enabled || !board || !layout) return;

        const probe = document.createElement("div");
        probe.setAttribute("aria-hidden", "true");
        probe.style.cssText =
            "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
        document.body.appendChild(probe);

        const update = () => {
            const boardRect = board.getBoundingClientRect();
            const next = fitBoardWidth({
                screenHeight: probe.getBoundingClientRect().height,
                boardTop: boardRect.top + window.scrollY,
                belowBoard: layout.getBoundingClientRect().bottom - boardRect.bottom,
            });
            setWidth((prev) => (prev === next ? prev : next));
        };
        update();
        // 盤の上の行 (案内・対局者) や下の行の高さが変わったら測り直す。盤の欄の幅を変えても
        // 上端と下の行の高さは変わらないので、測り直しが続くことは無い。
        const observer = new ResizeObserver(update);
        observer.observe(probe);
        observer.observe(layout);
        observer.observe(document.body);
        return () => {
            observer.disconnect();
            probe.remove();
        };
    }, [enabled, boardRef]);

    return enabled ? width : null;
}
