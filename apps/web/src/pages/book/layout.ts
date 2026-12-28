import { BOOK_COLUMNS_HEIGHT } from "@shogi/ui/components/book/BookCandidate";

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
    /** 盤の塊と手送りの幅。 */
    boardWidth: number;
    /** 表題の行も含めた、中央に寄せる全体の幅 (左右の余白を除く)。 */
    contentWidth: number;
    /** 次の手の欄と棋譜の欄の幅。スマホと中間は 1 列なので同じ。 */
    movesWidth: number;
    lineWidth: number;
    /** 盤の塊の外で、欄に使える高さ。 */
    panelHeight: number;
    /** 次の手の欄と棋譜の欄の高さの上限。中身が少なければ、欄はこれより低くなる。 */
    movesHeight: number;
    lineHeight: number;
    /** 欄の見出しの高さと、次の手・棋譜の 1 行の高さ。 */
    headHeight: number;
    moveRow: number;
    lineRow: number;
}

/** 盤・次の手・棋譜の間。 */
export const BOOK_GAP = 16;
/** 盤の下に欄を置くときの、手送りとの間。 */
export const BOOK_STACK_GAP = 12;
/** 欄の外枠の線、上下 1 本ずつ。 */
export const CARD_BORDER = 2;
/** 枠の中の、左右の余白。 */
export const CARD_PAD = 12;

/** 上の帯。下の罫線も含む。 */
export const APP_HEADER_HEIGHT = 41;
const TITLE_HEIGHT = 52;
const MARGIN = 16;
const BOTTOM_MARGIN = 12;
/** 盤の塊のうち、升のほか。 */
const BOARD_EDGE = 20;
/** 手送り 40 と、盤との間 12。スマホは上下 4 ずつ。 */
const NAVIGATION_HEIGHT = 52;
const PHONE_NAVIGATION_HEIGHT = 48;

/** 右下に出る 1 行の知らせと、窓の端との間。棋譜の行に重ねない。 */
const NOTICE = 56;

const HEAD = 52;
const ROW = 44;
const PHONE_HEAD = 44;
/** 次の手の欄に、送らずに出す手の数。残りは「ほか n」の 1 行にまとめる。 */
export const SHOWN_MOVES = 8;
const PHONE_ROWS = 5;
/** 押せる高さを保って、行を詰める限り。 */
const LOWEST_ROW = 40;

const LINE_ROW = 32;
/** 次の手の見出しと列の名前の下に、2 行と、次の行の途中が見える高さ。 */
const LOWEST_MOVES = HEAD + BOOK_COLUMNS_HEIGHT + 2.5 * ROW + CARD_BORDER;
/** 棋譜の見出しの下に、3 行が見える高さ。 */
const LOWEST_LINE = HEAD + 3 * LINE_ROW + 10;

const MIN_CELL = 28;
const MAX_CELL = 85;
/** 背が高く、行を広げても 8 手と「ほか n」が入る窓。 */
const ROOMY_HEIGHT = 900;

/** 見出しと 8 手と「ほか n」の高さ。列の名前の分だけ、最後の行が途中で切れて、続きがあると分かる。 */
const fullMoves = (row: number) => HEAD + (SHOWN_MOVES + 1) * row + CARD_BORDER;

/** 次の手の欄が、見出しの字や似た局面の盤を一段小さくしないと、中身が並ばない幅か。 */
export const isNarrow = ({ movesWidth }: Pick<BookLayout, "movesWidth">) => movesWidth < 400;

/** 配置の長さを style に渡す形。 */
export const rem = (length: number) => `${length / 16}rem`;

/** 描かずに見積もる字の幅。漢字は字の大きさのまま、英数字はその 6 割の幅で数える。 */
export const textWidth = (text: string, size = 14) =>
    [...text].reduce((sum, letter) => sum + (letter > "\u00ff" ? size : size * 0.65), 0);

/** 配置の長さ 1 の px。測った px を、配置の単位に直すのに使う。 */
export const unitPx = () =>
    Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;

const clamp = (min: number, x: number, max: number) => Math.max(min, Math.min(x, max));

function layoutKind(w: number, h: number): BookLayoutKind {
    if (w < 768) return "phone";
    if (w >= 1160) return "wide";
    return h > w ? "tall" : "middle";
}

const boardWidthOf = (cell: number) => 10.6 * cell + 54;
const boardHeightOf = (cell: number) => 9 * cell + BOARD_EDGE;

/** 幅 `width` と高さ `height` に入る、いちばん大きいマス。 */
const cellIn = (width: number, height: number) =>
    clamp(MIN_CELL, Math.floor(Math.min((width - 54) / 10.6, (height - BOARD_EDGE) / 9)), MAX_CELL);

function phoneLayout(w: number, h: number): BookLayout {
    const rows = PHONE_HEAD + PHONE_ROWS * ROW;
    const around = APP_HEADER_HEIGHT + PHONE_NAVIGATION_HEIGHT + rows;
    // 左右の余白が無いので、盤の塊の枠は幅に入れない。
    const cell = cellIn(w + 16, h - around);
    const pageHeight = Math.max(h, boardHeightOf(cell) + around);
    const panelHeight =
        pageHeight - APP_HEADER_HEIGHT - boardHeightOf(cell) - PHONE_NAVIGATION_HEIGHT;
    const room = panelHeight - PHONE_HEAD - BOOK_COLUMNS_HEIGHT;
    // 全部が入る高さまで詰める。入らない窓では、下の端に行の途中が見えて、続きがあると分かるようにする。
    const heights = Array.from({ length: ROW - LOWEST_ROW + 1 }, (_, i) => LOWEST_ROW + i);
    const moveRow =
        heights.filter((row) => row * (SHOWN_MOVES + 1) <= room).at(-1) ??
        heights.find((row) => Math.abs(((room / row) % 1) - 0.5) < 0.2) ??
        LOWEST_ROW;
    return {
        kind: "phone",
        w,
        h,
        cell,
        pageHeight,
        boardWidth: w,
        contentWidth: w,
        movesWidth: w,
        lineWidth: w,
        panelHeight,
        movesHeight: panelHeight,
        lineHeight: panelHeight,
        headHeight: PHONE_HEAD,
        moveRow,
        lineRow: 40,
    };
}

/** 盤の下に、次の手と棋譜を並べる。 */
function tallLayout(w: number, h: number): BookLayout {
    const inner = w - 2 * MARGIN;
    const around =
        APP_HEADER_HEIGHT + TITLE_HEIGHT + NAVIGATION_HEIGHT + BOOK_STACK_GAP + BOTTOM_MARGIN;
    // 低い窓では、8 手のうち 5 手までが送らずに見えるところまで、盤に高さを回す。
    const lowest = fullMoves(ROW) - 3 * ROW;
    const rows = clamp(lowest, lowest + (h - 1024) * 0.85, fullMoves(ROW));
    const cell = cellIn(inner, h - around - rows);
    const pageHeight = Math.max(h, boardHeightOf(cell) + around + lowest);
    const panelHeight = pageHeight - around - boardHeightOf(cell);
    const movesWidth = Math.min(560, Math.round((inner - BOOK_GAP) * 0.59));
    return {
        kind: "tall",
        w,
        h,
        cell,
        pageHeight,
        boardWidth: boardWidthOf(cell),
        contentWidth: inner,
        movesWidth,
        lineWidth: inner - BOOK_GAP - movesWidth,
        panelHeight,
        movesHeight: panelHeight,
        lineHeight: panelHeight,
        headHeight: HEAD,
        moveRow: ROW,
        lineRow: 32,
    };
}

export function bookLayout(w: number, h: number): BookLayout {
    const kind = layoutKind(w, h);
    if (kind === "phone") return phoneLayout(w, h);
    if (kind === "tall") return tallLayout(w, h);

    const wide = kind === "wide";
    const inner = w - 2 * MARGIN;
    const top = APP_HEADER_HEIGHT + TITLE_HEIGHT;
    /** 盤の右に空ける幅。盤との間を除く。 */
    const side = wide
        ? BOOK_GAP + clamp(556, 556 + (w - 1180) * 0.54, 780)
        : clamp(330, 352 + (w - 1024) * 0.25, 380);
    const around = top + NAVIGATION_HEIGHT + BOTTOM_MARGIN;
    const cell = cellIn(inner - BOOK_GAP - side, h - around);
    // ページを縦に送る低い窓では、縦に積む 2 つの欄の、次の手に 2 行を残す。
    const lowest = wide ? 0 : top + BOTTOM_MARGIN + LOWEST_MOVES + BOOK_STACK_GAP + LOWEST_LINE;
    const pageHeight = Math.max(h, boardHeightOf(cell) + around, lowest);
    const panelHeight = pageHeight - top - BOTTOM_MARGIN;
    const boardWidth = boardWidthOf(cell);
    const right = inner - boardWidth - BOOK_GAP;
    const common = { kind, w, h, cell, pageHeight, boardWidth, panelHeight, headHeight: HEAD };

    if (wide) {
        const roomy = h >= ROOMY_HEIGHT;
        const movesWidth = Math.min(480, Math.round((right - BOOK_GAP) * 0.6));
        const lineWidth = Math.min(300, right - BOOK_GAP - movesWidth);
        return {
            ...common,
            contentWidth: boardWidth + movesWidth + lineWidth + 2 * BOOK_GAP,
            movesWidth,
            lineWidth,
            movesHeight: panelHeight,
            lineHeight: Math.max(boardHeightOf(cell) + NAVIGATION_HEIGHT, panelHeight - NOTICE),
            moveRow: roomy ? 52 : ROW,
            lineRow: roomy ? 36 : 32,
        };
    }

    const movesHeight = Math.min(fullMoves(ROW), panelHeight - BOOK_STACK_GAP - LOWEST_LINE);
    const width = Math.min(480, right);
    return {
        ...common,
        contentWidth: boardWidth + BOOK_GAP + width,
        movesWidth: width,
        lineWidth: width,
        movesHeight,
        lineHeight: panelHeight - BOOK_STACK_GAP - movesHeight,
        moveRow: ROW,
        lineRow: LINE_ROW,
    };
}
