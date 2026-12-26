/**
 * `/book` の配置。窓の幅と高さだけから決め、画面の状態や中身を式に入れない (盤を動かさないため)。
 * 長さの単位は rem の 1/16。文字を大きくしたブラウザでは、文字も行も盤も同じ割合で大きくなる。
 */

export type BookLayoutKind = "phone" | "wide" | "tall" | "middle";

export interface BookLayout {
    kind: BookLayoutKind;
    /** 中身の幅と、バーが出ているときの窓の高さ。 */
    w: number;
    h: number;
    /** マスの大きさ。 */
    cell: number;
    /** ページの外枠の高さ。`h` より大きい低い窓でだけ、ページを縦に送る。 */
    pageHeight: number;
    /** 盤の塊・手送り・評価値の線の幅。 */
    boardWidth: number;
    graphHeight: number;
    /** 表題の行も含めた、中央に寄せる全体の幅 (左右の余白を除く)。 */
    contentWidth: number;
    /** 候補手の欄と手順の欄の幅。スマホと中間は 1 列なので同じ。 */
    movesWidth: number;
    lineWidth: number;
    /** 手順の欄に出す順位の列の数。 */
    columns: 3 | 4 | 5;
    /** 盤の塊の外で、欄に使える高さ。中間は 2 つの欄の合計、スマホは評価値の線より下。 */
    panelHeight: number;
    /** 候補手の欄の高さ。中間だけ `panelHeight` より小さい。 */
    movesHeight: number;
    /** 欠けずに見える候補手と手順の行の数。 */
    moveRows: number;
    lineRows: number;
}

export const BOOK_ROW_HEIGHT = 40;
export const BOOK_HEADER_HEIGHT = 36;
export const BOOK_PHONE_HEADER_HEIGHT = 28;
const BOOK_TITLE_HEIGHT = 52;
export const BOOK_GAP = 20;
const BOOK_MARGIN = 16;
export const BOOK_STACK_GAP = 8;

/** 上の帯。下の罫線も含む。 */
export const APP_HEADER_HEIGHT = 41;
const BOTTOM_MARGIN = 12;
/** 幅 768px 以上の、手送りまでの高さ (間 6、手送り 44、間 8)。 */
const NAVIGATION_HEIGHT = 58;
const PHONE_NAVIGATION_HEIGHT = 46;
const PHONE_GRAPH_HEIGHT = 40;
const TALL_GRAPH_HEIGHT = 72;
const MIN_ROWS = 5;
const MAX_MOVES_WIDTH = 480;

/** 配置の長さを style に渡す形。 */
export const rem = (length: number) => `${length / 16}rem`;

/** 配置の長さ 1 の px。測った px を、配置の単位に直すのに使う。 */
export const unitPx = () =>
    Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;

const clamp = (min: number, x: number, max: number) => Math.max(min, Math.min(x, max));

function layoutKind(w: number, h: number): BookLayoutKind {
    if (w < 768) return "phone";
    if (w >= 1160) return "wide";
    return h > w ? "tall" : "middle";
}

/** 盤の右に空ける幅。 */
const sideWidth = (w: number) =>
    w >= 1160
        ? clamp(540, Math.round(540 + (w - 1180) * 0.72), 760)
        : clamp(300, Math.round(300 + (w - 795) * 0.32), 380);

function bookCell(w: number, h: number): number {
    const kind = layoutKind(w, h);
    if (kind === "phone") {
        const below = 314 + clamp(0, h - 664, 40);
        return Math.min(
            Math.floor((w - 38) / 10.6),
            Math.max(28, Math.floor((h - 61 - below) / 9)),
        );
    }
    if (kind === "tall") {
        const rest = clamp(470, 500 + (h - 950) * 0.7, 600);
        return Math.floor(Math.min((w - 86) / 10.6, (h - rest) / 9, 60));
    }
    return clamp(28, Math.floor(Math.min((w - 106 - sideWidth(w)) / 10.6, (h - 263) / 9)), 71);
}

function bookPageHeight(w: number, h: number): number {
    return Math.max(h, 9 * bookCell(w, h) + (w < 768 ? 297 : 263));
}

const rowsIn = (height: number) => Math.floor(height / BOOK_ROW_HEIGHT);

export function bookLayout(w: number, h: number): BookLayout {
    const kind = layoutKind(w, h);
    const cell = bookCell(w, h);
    const pageHeight = bookPageHeight(w, h);
    const boardHeight = 9 * cell + 20;
    const common = { kind, w, h, cell, pageHeight };

    if (kind === "phone") {
        const above =
            APP_HEADER_HEIGHT + boardHeight + PHONE_NAVIGATION_HEIGHT + PHONE_GRAPH_HEIGHT;
        const panelHeight = pageHeight - above;
        return {
            ...common,
            boardWidth: w,
            graphHeight: PHONE_GRAPH_HEIGHT,
            contentWidth: w,
            movesWidth: w,
            lineWidth: w,
            columns: w < 480 ? 4 : 5,
            panelHeight,
            movesHeight: panelHeight,
            moveRows: rowsIn(panelHeight - BOOK_ROW_HEIGHT - BOOK_PHONE_HEADER_HEIGHT),
            lineRows: 1,
        };
    }

    const inner = w - 2 * BOOK_MARGIN;
    const boardWidth = 10.6 * cell + 54;
    const top = APP_HEADER_HEIGHT + BOOK_TITLE_HEIGHT;

    if (kind === "tall") {
        // 候補手 5 行が残らない高さでは、評価値の線を縮めて行に回す。
        const minPanel = BOOK_HEADER_HEIGHT + MIN_ROWS * BOOK_ROW_HEIGHT;
        const rest =
            pageHeight - top - boardHeight - NAVIGATION_HEIGHT - BOOK_STACK_GAP - BOTTOM_MARGIN;
        const graphHeight = clamp(40, rest - minPanel, TALL_GRAPH_HEIGHT);
        const panelHeight = rest - graphHeight;
        const movesWidth = Math.min(MAX_MOVES_WIDTH, Math.round(((inner - BOOK_GAP) * 8) / 15));
        const rows = rowsIn(panelHeight - BOOK_HEADER_HEIGHT);
        return {
            ...common,
            boardWidth,
            graphHeight,
            contentWidth: inner,
            movesWidth,
            lineWidth: inner - BOOK_GAP - movesWidth,
            columns: 4,
            panelHeight,
            movesHeight: panelHeight,
            moveRows: rows,
            lineRows: rows,
        };
    }

    const panelHeight = pageHeight - top - BOTTOM_MARGIN;
    const graphHeight = panelHeight - boardHeight - NAVIGATION_HEIGHT;
    const right = inner - boardWidth - BOOK_GAP;

    if (kind === "wide") {
        const lineWidth = right < 590 ? 212 : right < 750 ? 262 : 312;
        const movesWidth = Math.min(MAX_MOVES_WIDTH, right - BOOK_GAP - lineWidth);
        const rows = rowsIn(panelHeight - BOOK_HEADER_HEIGHT);
        return {
            ...common,
            boardWidth,
            graphHeight,
            contentWidth: boardWidth + movesWidth + lineWidth + 2 * BOOK_GAP,
            movesWidth,
            lineWidth,
            columns: lineWidth === 212 ? 3 : lineWidth === 262 ? 4 : 5,
            panelHeight,
            movesHeight: panelHeight,
            moveRows: rows,
            lineRows: rows,
        };
    }

    const width = Math.min(MAX_MOVES_WIDTH, right);
    const moveRows = Math.max(
        MIN_ROWS,
        Math.round((panelHeight * 0.6 - BOOK_HEADER_HEIGHT) / BOOK_ROW_HEIGHT),
    );
    const movesHeight = BOOK_HEADER_HEIGHT + moveRows * BOOK_ROW_HEIGHT;
    return {
        ...common,
        boardWidth,
        graphHeight,
        contentWidth: boardWidth + BOOK_GAP + width,
        movesWidth: width,
        lineWidth: width,
        columns: 4,
        panelHeight,
        movesHeight,
        moveRows,
        lineRows: rowsIn(panelHeight - movesHeight - BOOK_STACK_GAP - BOOK_HEADER_HEIGHT),
    };
}
