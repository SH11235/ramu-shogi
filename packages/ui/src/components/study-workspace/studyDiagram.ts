import type { PieceType, Player, PositionState, Square } from "@shogi/app-core";

/** 局面図に載せる内容。 */
export interface StudyDiagram {
    /** 「70手目 ☖7二歩まで」。 */
    heading: string;
    /** 「先手番」。 */
    turnLabel: string;
    position: Pick<PositionState, "board" | "hands">;
    /** 地に色を敷く、最後に指した手の行き先。 */
    lastMoveTo: Square | null;
    /** 後手を手前にする。 */
    flip: boolean;
    /** 段と持ち駒の数を漢数字で書くか（書かなければ算用数字）。 */
    kanjiNumerals: boolean;
    /** 持ち駒の列の頭に縦書きする文字。出さなければ null。 */
    handLabel: string | null;
    /** 持ち駒が無いときの文字。 */
    emptyHandLabel: string;
    /** 図の下に添える 1 行（評価値と最善手）。出さなければ null。 */
    caption: string | null;
}

export interface StudyDiagramText {
    text: string;
    x: number;
    y: number;
    size: number;
    align: "left" | "center" | "right";
    bold?: boolean;
    /** これより長ければ、字の幅を詰めて収める。 */
    maxWidth?: number;
    /** 上下を逆に描く（向こう側の駒）。 */
    upsideDown?: boolean;
}

interface StudyDiagramLayout {
    width: number;
    height: number;
    board: { x: number; y: number; cell: number };
    texts: StudyDiagramText[];
    /** 持ち駒の列の頭に描く、先手（塗り）・後手（白抜き）の駒の形の印。 */
    sideMarks: Array<{ x: number; y: number; size: number; side: Player }>;
    /** 地に色を敷くマスの左上。 */
    highlight: { x: number; y: number } | null;
}

const CELL = 44;
const BOARD = CELL * 9;
const MARGIN = 28;
const HAND_WIDTH = 34;
/** 盤と持ち駒の列の間。右は段の数字が入る。 */
const HAND_GAP = 14;
const RANK_WIDTH = 24;
const HEADING_HEIGHT = 40;
const FILE_HEIGHT = 24;
const CAPTION_HEIGHT = 36;

const FILES = "987654321";
const RANKS = "abcdefghi";
const KANJI_DIGITS = "〇一二三四五六七八九";

const PIECE: Record<PieceType, { base: string; promoted: string }> = {
    K: { base: "玉", promoted: "玉" },
    R: { base: "飛", promoted: "龍" },
    B: { base: "角", promoted: "馬" },
    G: { base: "金", promoted: "金" },
    S: { base: "銀", promoted: "全" },
    N: { base: "桂", promoted: "圭" },
    L: { base: "香", promoted: "杏" },
    P: { base: "歩", promoted: "と" },
};
const HAND_ORDER = ["R", "B", "G", "S", "N", "L", "P"] as const;

const kanjiNumber = (value: number): string =>
    value < 10 ? KANJI_DIGITS[value] : `十${value % 10 === 0 ? "" : KANJI_DIGITS[value % 10]}`;

/** 持ち駒の列に上から並べる文字。1 つの要素が 1 段になる。 */
function handCells(diagram: StudyDiagram, side: Player): string[] {
    const hand = diagram.position.hands[side];
    const pieces = HAND_ORDER.flatMap((type) => {
        const count = hand[type] ?? 0;
        if (count === 0) return [];
        const label = PIECE[type].base;
        if (count === 1) return [label];
        return diagram.kanjiNumerals ? [label, ...kanjiNumber(count)] : [label, String(count)];
    });
    return [...(diagram.handLabel ?? ""), ...(pieces.length > 0 ? pieces : diagram.emptyHandLabel)];
}

const TURN_SIZE = 17;
/** 描く前に見積もる文字列の幅。欧文の字は、広い書体でも収まる幅で数える。 */
const estimateWidth = (text: string, size: number): number =>
    [...text].reduce((width, char) => width + (char < "\u0100" ? size * 0.6 : size), 0);

/** 局面図の部品の位置を決める（長さは画像の 1 倍の画素）。 */
export function layoutStudyDiagram(diagram: StudyDiagram): StudyDiagramLayout {
    const { flip } = diagram;
    const board = {
        x: MARGIN + HAND_WIDTH + HAND_GAP,
        y: MARGIN + HEADING_HEIGHT + FILE_HEIGHT,
        cell: CELL,
    };
    const right = board.x + BOARD;
    const width = right + RANK_WIDTH + HAND_GAP + HAND_WIDTH + MARGIN;
    const height = board.y + BOARD + MARGIN + (diagram.caption === null ? 0 : CAPTION_HEIGHT);
    /** マスの左上。 */
    const originOf = (column: number, row: number) => ({
        x: board.x + (flip ? 8 - column : column) * CELL,
        y: board.y + (flip ? 8 - row : row) * CELL,
    });
    const texts: StudyDiagramText[] = [
        {
            text: diagram.heading,
            x: board.x,
            y: MARGIN + 12,
            size: 23,
            align: "left",
            bold: true,
            maxWidth: BOARD - estimateWidth(diagram.turnLabel, TURN_SIZE) - 12,
        },
        { text: diagram.turnLabel, x: right, y: MARGIN + 13, size: TURN_SIZE, align: "right" },
    ];
    for (let index = 0; index < 9; index++) {
        const { x, y } = originOf(index, index);
        texts.push(
            { text: FILES[index], x: x + CELL / 2, y: board.y - 13, size: 16, align: "center" },
            {
                text: diagram.kanjiNumerals ? KANJI_DIGITS[index + 1] : String(index + 1),
                x: right + 14,
                y: y + CELL / 2,
                size: 16,
                align: "center",
            },
        );
    }
    let highlight: StudyDiagramLayout["highlight"] = null;
    for (let row = 0; row < 9; row++) {
        for (let column = 0; column < 9; column++) {
            const square = `${FILES[column]}${RANKS[row]}` as Square;
            const origin = originOf(column, row);
            if (square === diagram.lastMoveTo) highlight = origin;
            const piece = diagram.position.board[square];
            if (!piece) continue;
            texts.push({
                text: PIECE[piece.type][piece.promoted ? "promoted" : "base"],
                x: origin.x + CELL / 2,
                y: origin.y + CELL / 2,
                size: 34,
                align: "center",
                bold: square === diagram.lastMoveTo,
                upsideDown: (piece.owner === "gote") !== flip,
            });
        }
    }
    const sideMarks: StudyDiagramLayout["sideMarks"] = [];
    for (const { side, x } of [
        { side: flip ? "sente" : "gote", x: MARGIN + HAND_WIDTH / 2 },
        { side: flip ? "gote" : "sente", x: width - MARGIN - HAND_WIDTH / 2 },
    ] as const) {
        const cells = handCells(diagram, side);
        sideMarks.push({ x, y: board.y + 12, size: 22, side });
        const gap = diagram.handLabel === null ? 0 : 6;
        // 多くの駒を持っていても、盤の高さに収める。
        const step = Math.min(27, (BOARD - 32 - gap) / cells.length);
        cells.forEach((text, index) => {
            const isLabel = index < (diagram.handLabel?.length ?? 0);
            texts.push({
                text,
                x,
                y: board.y + 32 + step * (index + 0.5) + (isLabel ? 0 : gap),
                size: Math.min(isLabel ? 17 : 24, step - 1),
                align: "center",
            });
        });
    }
    if (diagram.caption !== null) {
        texts.push({
            text: diagram.caption,
            x: board.x + BOARD / 2,
            y: board.y + BOARD + 30,
            size: 18,
            align: "center",
            maxWidth: width - MARGIN * 2,
        });
    }
    return { width, height, board, texts, sideMarks, highlight };
}

/** 書籍の図面に合わせ、画面の配色によらず白い紙に黒で刷る。 */
const PAPER = "white";
const INK = "black";
const HIGHLIGHT = "gainsboro";

/** 画像の細かさ（1 倍の画素に対する倍率）。印刷や拡大でも字がぼけない大きさにする。 */
const SCALE = 3;

function traceSideMark(context: CanvasRenderingContext2D, x: number, y: number, size: number) {
    const points = [
        [0, -0.5],
        [0.34, -0.32],
        [0.42, 0.5],
        [-0.42, 0.5],
        [-0.34, -0.32],
    ];
    context.beginPath();
    for (const [dx, dy] of points) context.lineTo(x + dx * size, y + dy * size);
    context.closePath();
}

function fontOf({ size, bold }: Pick<StudyDiagramText, "size" | "bold">, family: string): string {
    return `${bold ? 700 : 500} ${size}px ${family}`;
}

/** 局面図を canvas に描く。描けなければ false。 */
export function drawStudyDiagram(canvas: HTMLCanvasElement, diagram: StudyDiagram): boolean {
    const context = canvas.getContext("2d");
    if (!context) return false;
    const layout = layoutStudyDiagram(diagram);
    const display = getComputedStyle(document.documentElement).getPropertyValue("--font-display");
    // Linux と Android の明朝は、画面の書体の並びに無い名前で入っている。
    const family = [display.trim().replace(/,?\s*serif$/, ""), '"Noto Serif CJK JP"', "serif"]
        .filter(Boolean)
        .join(", ");
    canvas.width = layout.width * SCALE;
    canvas.height = layout.height * SCALE;
    context.scale(SCALE, SCALE);
    context.fillStyle = PAPER;
    context.fillRect(0, 0, layout.width, layout.height);

    const { board } = layout;
    if (layout.highlight) {
        context.fillStyle = HIGHLIGHT;
        context.fillRect(layout.highlight.x, layout.highlight.y, board.cell, board.cell);
    }
    context.strokeStyle = INK;
    context.fillStyle = INK;
    context.lineWidth = 1;
    context.beginPath();
    for (let index = 1; index < 9; index++) {
        const offset = index * board.cell;
        context.moveTo(board.x + offset, board.y);
        context.lineTo(board.x + offset, board.y + BOARD);
        context.moveTo(board.x, board.y + offset);
        context.lineTo(board.x + BOARD, board.y + offset);
    }
    context.stroke();
    context.lineWidth = 2.5;
    context.strokeRect(board.x, board.y, BOARD, BOARD);
    for (const column of [3, 6]) {
        for (const row of [3, 6]) {
            context.beginPath();
            context.arc(
                board.x + column * board.cell,
                board.y + row * board.cell,
                2.8,
                0,
                Math.PI * 2,
            );
            context.fill();
        }
    }
    context.lineWidth = 1.5;
    context.lineJoin = "round";
    for (const mark of layout.sideMarks) {
        traceSideMark(context, mark.x, mark.y, mark.size);
        if (mark.side === "sente") context.fill();
        context.stroke();
    }
    context.textBaseline = "alphabetic";
    for (const text of layout.texts) {
        context.save();
        context.translate(text.x, text.y);
        if (text.upsideDown) context.rotate(Math.PI);
        context.font = fontOf(text, family);
        context.textAlign = text.align;
        // 全角の字の枠の中央を y に合わせる（書体ごとの中央の決め方の差を避ける）。
        context.fillText(text.text, 0, text.size * 0.36, text.maxWidth);
        context.restore();
    }
    return true;
}

export const studyDiagramBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
    new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error("局面図を PNG にできない"))),
            "image/png",
        );
    });

/** 画像をクリップボードに写せる環境か。 */
export const canCopyStudyDiagram = (): boolean =>
    typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";
