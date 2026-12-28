import { BOOK_COLUMNS_HEIGHT, type BookRowSize } from "@shogi/ui/components/book/BookCandidate";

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
/** 盤の横に置く欄の上端。 */
export const PANEL_TOP = APP_HEADER_HEIGHT + TITLE_HEIGHT;
const MARGIN = 16;
const BOTTOM_MARGIN = 12;
/** 盤の塊のうち、升のほか。 */
const BOARD_EDGE = 20;
/** 手送り 40 と、盤との間 12。スマホは上下 4 ずつ。 */
const NAVIGATION_HEIGHT = 52;
const PHONE_NAVIGATION_HEIGHT = 48;
/** スマホの欄の下端と、ブラウザの帯や端末のホームの線との間。 */
const PHONE_BOTTOM = 8;

/** 欄の高さに、行がちょうど入る高さまで広げた行。余りの分は、下端に行の途中を見せずに「ほか n」が埋める。 */
function fittingRow(row: number, height: number): number {
    const room = height - CARD_BORDER - HEAD - BOOK_COLUMNS_HEIGHT;
    return Math.max(row, Math.floor(room / Math.max(1, Math.floor(room / row))));
}

/** 右下に出る 1 行の知らせと、窓の端との間。欄の行に重ねない。 */
const NOTICE = 56;

const HEAD = 52;
const ROW = 44;
const PHONE_HEAD = 44;
/** スマホの低い欄に、初めに出す手の数の上限。 */
export const SHOWN_MOVES = 8;
const PHONE_ROWS = 5;
/** 押せる高さを保って、行を詰める限り。 */
const LOWEST_ROW = 40;

const LINE_ROW = 32;
/** 「ほか n」の行を、手の行より低くしてよい分。 */
const MORE_SQUEEZE = 4;

/** 「ほか n」の高さ。`left` は、手の行と同じ高さにしたときの余り。1 行に満たなければ足して、欄の下端にそろえる。 */
export const moreHeight = (row: number, left: number) =>
    left >= -MORE_SQUEEZE && left < row ? row + left : row;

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
        pageHeight -
        APP_HEADER_HEIGHT -
        boardHeightOf(cell) -
        PHONE_NAVIGATION_HEIGHT -
        PHONE_BOTTOM;
    const room = panelHeight - PHONE_HEAD - BOOK_COLUMNS_HEIGHT;
    // 全部が入る高さまで詰める。入らない窓では、下の端に行の途中が見えて、続きがあると分かるようにする。
    const heights = Array.from({ length: ROW - LOWEST_ROW + 1 }, (_, i) => LOWEST_ROW + i);
    const moveRow =
        heights.filter((row) => row * (SHOWN_MOVES + 1) <= room + MORE_SQUEEZE).at(-1) ??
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
    const around = PANEL_TOP + NAVIGATION_HEIGHT + BOOK_STACK_GAP + BOTTOM_MARGIN;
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
        moveRow: fittingRow(ROW, panelHeight),
        lineRow: 32,
    };
}

export function bookLayout(w: number, h: number): BookLayout {
    const kind = layoutKind(w, h);
    if (kind === "phone") return phoneLayout(w, h);
    if (kind === "tall") return tallLayout(w, h);

    const wide = kind === "wide";
    const inner = w - 2 * MARGIN;
    const top = PANEL_TOP;
    /** 盤の右に空ける幅。盤との間を除く。 */
    const side = wide
        ? BOOK_GAP + clamp(556, 556 + (w - 1180) * 0.54, 780)
        : clamp(330, 352 + (w - 1024) * 0.25, 380);
    const around = top + NAVIGATION_HEIGHT + BOTTOM_MARGIN;
    const cell = cellIn(inner - BOOK_GAP - side, h - around);
    // ページを縦に送る低い窓では、縦に積む 2 つの欄の、次の手に 2 行を残す。
    const lowest = wide ? 0 : top + BOTTOM_MARGIN + LOWEST_MOVES + BOOK_STACK_GAP + LOWEST_LINE;
    const pageHeight = Math.max(h, boardHeightOf(cell) + around, lowest);
    const block = boardHeightOf(cell) + NAVIGATION_HEIGHT;
    const room = pageHeight - top - BOTTOM_MARGIN;
    // 盤・次の手・棋譜の下端をそろえる。
    const panelHeight = wide ? Math.max(block, room - NOTICE) : room;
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
            lineHeight: panelHeight,
            moveRow: fittingRow(roomy ? 52 : ROW, panelHeight),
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

/** 「次の手」の欄の、枠を除いた幅。 */
export const tableWidth = ({ kind, movesWidth }: Pick<BookLayout, "kind" | "movesWidth">) =>
    movesWidth - (kind === "phone" ? 0 : CARD_BORDER);

export const rowSize = ({ kind, moveRow }: BookLayout, width: number): BookRowSize => ({
    width,
    row: moveRow,
    line: kind === "phone" || kind === "tall" ? 40 : 32,
});

export interface TreeColumns {
    /** いままでの手の列の数と、1 列の幅。 */
    count: number;
    width: number;
    /** 右端の、次の候補の列の幅。 */
    next: number;
}

/** 検討の値とボタンまで入る、次の候補の列の幅。 */
const SLIMMEST_TABLE = 248;
/** いままでの手の列の、手の名前だけなら入る幅、評価値も並べられる幅、順位も並べられる幅。 */
const NARROWEST_COLUMN = 72;
export const VALUED_COLUMN = 80;
export const RANKED_COLUMN = 108;

/** 棋譜を隣に置ける幅では、次の候補の列を表と同じ幅にし、棋譜の場所に、いままでの手を 2 列並べる。 */
export function treeColumns(layout: BookLayout): TreeColumns {
    const { kind, w, lineWidth } = layout;
    const inner = tableWidth(layout);
    if (kind === "wide" || kind === "tall") {
        return { count: 2, width: (BOOK_GAP + lineWidth) / 2, next: inner };
    }
    const count = w >= 560 && w < 768 ? 2 : 1;
    const width = clamp(NARROWEST_COLUMN, (inner - SLIMMEST_TABLE) / count, 120);
    return { count, width, next: inner - count * width };
}

/** 初めに出す候補の選び方。 */
export interface ShownRule {
    /** 欄の高さに入る手の数。 */
    fits: number;
    /** 最善に近い手は、欄に入らなくても、この数まで出す。 */
    near: number;
}

/** 高さ `room` に入る手の数。最後の 1 行は「ほか n」に使う。 */
export const fittingMoves = ({ kind, moveRow }: BookLayout, room: number): ShownRule => ({
    fits: Math.max(3, Math.floor((room + MORE_SQUEEZE) / moveRow) - 1),
    near: kind === "phone" ? SHOWN_MOVES : 0,
});

/** `above` は、見出しと列の名前のほかに上に出す物の高さ。 */
export function shownRule(layout: BookLayout, height: number, above = 0): ShownRule {
    const border = layout.kind === "phone" ? 0 : CARD_BORDER;
    return fittingMoves(layout, height - border - layout.headHeight - BOOK_COLUMNS_HEIGHT - above);
}
