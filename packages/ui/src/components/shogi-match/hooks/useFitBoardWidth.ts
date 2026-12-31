import { useLayoutEffect, useState } from "react";
import { BOARD_CELLS, BOARD_DECORATION_WIDTH } from "./useMobileCellSize";

// 盤と持ち駒の間を詰めた盤の欄 (MobileBoardSection の compactVertical) の高さ。マスを c px とすると、
// 持ち駒の段 2 つ (各 0.8c + 10) + 9 マス + 上の筋の行・盤の外周で 22px。
const HAND_ROW_PER_CELL = 0.8;
const HAND_ROW_EXTRA = 10;
const SECTION_FIXED_HEIGHT = 22;

function sectionHeight(cell: number): number {
    const handRow = HAND_ROW_PER_CELL * cell + HAND_ROW_EXTRA;
    return 2 * handRow + BOARD_CELLS * cell + SECTION_FIXED_HEIGHT;
}
// 盤の上がアプリの帯と手番の行だけの画面で、盤の下の行まで収まる幅の上限 (85svh - 222px)。
// 測るまでは MobileLayout の class がこの式で盤を絞る。
const BASE_HEIGHT_RATIO = 0.85;
const BASE_HEIGHT_OFFSET = 222;

/**
 * 画面の高さ・盤の欄の上端・盤の欄の下に要る高さから、盤の欄の幅の上限を決める。
 * 85svh - 222px で収まる画面はその幅のまま返し (盤の位置を動かさない)、収まらない画面だけ
 * マスの刻みで絞る。低い画面では、入るかぎり `preferredCellSize` のマスまで広げる。
 * マスは `minCellSize` より小さくしない (それでも入らない画面は縦に送る)。
 * 高さを測れないとき (0 や NaN) は null。
 */
export function fitBoardWidth({
    screenHeight,
    boardTop,
    belowBoard,
    minCellSize,
    preferredCellSize,
}: {
    screenHeight: number;
    boardTop: number;
    belowBoard: number;
    minCellSize: number;
    preferredCellSize: number;
}): number | null {
    if (!(screenHeight > 0) || !Number.isFinite(boardTop) || !Number.isFinite(belowBoard)) {
        return null;
    }
    const base = BASE_HEIGHT_RATIO * screenHeight - BASE_HEIGHT_OFFSET;
    const baseCell = Math.floor((base - BOARD_DECORATION_WIDTH) / BOARD_CELLS);
    const available = screenHeight - boardTop - belowBoard;
    const minWidth = minCellSize * BOARD_CELLS + BOARD_DECORATION_WIDTH;
    let cell = Math.max(baseCell, preferredCellSize);
    if (cell === baseCell && sectionHeight(cell) <= available) return Math.max(base, minWidth);
    while (cell > minCellSize && sectionHeight(cell) > available) cell -= 1;
    return Math.max(cell * BOARD_CELLS + BOARD_DECORATION_WIDTH, minWidth);
}

/**
 * 棋譜を見るだけの画面で、盤の下の行 (評価値・操作・手送り) までが最初の画面に入るよう、盤の欄の
 * 幅の上限を返す。盤の上に案内や時計の行がある画面 (観戦の中継など) でも、実際の上端と下の行の
 * 高さを測って決める。測るまでは null。
 * - 画面の高さはブラウザの操作の帯が出ているときの高さ (svh) で測り、帯が縮むたびに盤の大きさが
 *   変わらないようにする。下の行は `bottom` の要素の下端までで測り、帯の出入りで変わる下端の
 *   余白 (safe-area-inset-bottom) は入れない。
 * - 要素は state (コールバック ref) で受ける。下の行は盤より後から現れることがあり (観戦の中継で
 *   局面が届くまで)、現れたときに測り始めるため。
 * - 盤の欄の幅を変えても上端と下の行の高さは変わらないので、測り直しは 1 回で止まる。これは
 *   盤と下の行を包む要素が、親から高さを引き伸ばされていないことを前提にする。
 */
export function useFitBoardWidth({
    enabled,
    board,
    bottom,
    minCellSize,
    preferredCellSize,
}: {
    enabled: boolean;
    board: HTMLElement | null;
    bottom: HTMLElement | null;
    minCellSize: number;
    preferredCellSize: number;
}): number | null {
    const [width, setWidth] = useState<number | null>(null);

    useLayoutEffect(() => {
        if (!enabled || !board || !bottom) return;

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
                belowBoard: bottom.getBoundingClientRect().bottom - boardRect.bottom,
                minCellSize,
                preferredCellSize,
            });
            setWidth((prev) => (prev === next ? prev : next));
        };
        update();
        // 盤の上の行 (案内・対局者) や下の行の高さが変わったら測り直す。
        const observer = new ResizeObserver(update);
        observer.observe(probe);
        observer.observe(bottom);
        observer.observe(document.body);
        return () => {
            observer.disconnect();
            probe.remove();
        };
    }, [enabled, board, bottom, minCellSize, preferredCellSize]);

    return enabled ? width : null;
}
