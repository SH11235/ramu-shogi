import type { PieceType, Player, PositionState, Square } from "@shogi/app-core";
import type { BoardPattern } from "../board-appearance";
import { getPieceImagePath } from "../shogi-match/utils/constants";

/** 局面図に載せる内容。 */
export interface StudyDiagram {
    /** 「70手目 ☖7二歩まで」。 */
    heading: string;
    /** 「先手番」。 */
    turnLabel: string;
    position: Pick<PositionState, "board" | "hands">;
    /** 地に色を敷く、最後に指した手の移動元と行き先。 */
    lastMove: { from?: Square | null; to?: Square | null } | null;
    /** 後手を手前にする。 */
    flip: boolean;
    /** 盤の上に左から並べる筋と、右に上から並べる段の文字。 */
    labels: { files: readonly string[]; ranks: readonly string[] };
    pattern: BoardPattern;
    /** 図の下に添える 1 行（評価値と最善手）。出さなければ null。 */
    caption: string | null;
}

interface StudyDiagramText {
    text: string;
    x: number;
    y: number;
    size: number;
    align: "left" | "center" | "right";
    bold?: boolean;
    /** これより長ければ、字の幅を詰めて収める。 */
    maxWidth?: number;
}

interface StudyDiagramPiece {
    image: string;
    /** 駒の中央。 */
    x: number;
    y: number;
    size: number;
    /** 上下を逆に描く（向こう側の駒）。 */
    upsideDown: boolean;
}

type CellTone = "light" | "dark" | "lastMoveFrom" | "lastMoveTo";

interface StudyDiagramLayout {
    width: number;
    height: number;
    board: { x: number; y: number; cell: number };
    cells: Array<{ x: number; y: number; tone: CellTone }>;
    pieces: StudyDiagramPiece[];
    /** 2 枚以上ある持ち駒の枚数の札。 */
    counts: Array<{ x: number; y: number; count: number }>;
    /** 持ち駒の列の端に描く、先手（塗り）・後手（白抜き）の駒の形の印。 */
    sideMarks: Array<{ x: number; y: number; size: number; side: Player }>;
    texts: StudyDiagramText[];
}

const CELL = 44;
const BOARD = CELL * 9;
const MARGIN = 20;
const HAND_WIDTH = 44;
/** 盤と持ち駒の列の間。右は段の数字が入る。 */
const HAND_GAP = 10;
const RANK_WIDTH = 20;
const HEADING_HEIGHT = 34;
const FILE_HEIGHT = 22;
const CAPTION_HEIGHT = 32;
const PIECE_SIZE = CELL * 0.9;
const HAND_PIECE_SIZE = 36;
const HAND_STEP = 46;
const MARK_SIZE = 20;
/** 持ち駒の列で、印が占める高さ。 */
const MARK_HEIGHT = 30;

const FILES = "987654321";
const RANKS = "abcdefghi";
const HAND_ORDER = ["R", "B", "G", "S", "N", "L", "P"] as const satisfies readonly PieceType[];

const TURN_SIZE = 16;
/** 描く前に見積もる文字列の幅。欧文の字は、広い書体でも収まる幅で数える。 */
const estimateWidth = (text: string, size: number): number =>
    [...text].reduce((width, char) => width + (char < "\u0100" ? size * 0.6 : size), 0);

/** 局面図の部品の位置を決める（長さは画像の 1 倍の画素）。 */
export function layoutStudyDiagram(diagram: StudyDiagram): StudyDiagramLayout {
    const { flip, labels, lastMove, pattern, position } = diagram;
    const board = {
        x: MARGIN + HAND_WIDTH + HAND_GAP,
        y: MARGIN + HEADING_HEIGHT + FILE_HEIGHT,
        cell: CELL,
    };
    const right = board.x + BOARD;
    const bottom = board.y + BOARD;
    const width = right + RANK_WIDTH + HAND_GAP + HAND_WIDTH + MARGIN;
    const height = bottom + MARGIN + (diagram.caption === null ? 0 : CAPTION_HEIGHT);
    const texts: StudyDiagramText[] = [
        {
            text: diagram.heading,
            x: board.x,
            y: MARGIN + 11,
            size: 20,
            align: "left",
            bold: true,
            maxWidth: BOARD - estimateWidth(diagram.turnLabel, TURN_SIZE) - 12,
        },
        { text: diagram.turnLabel, x: right, y: MARGIN + 11, size: TURN_SIZE, align: "right" },
    ];
    const cells: StudyDiagramLayout["cells"] = [];
    const pieces: StudyDiagramPiece[] = [];
    for (let index = 0; index < 9; index++) {
        const center = (index + 0.5) * CELL;
        texts.push(
            {
                text: labels.files[index],
                x: board.x + center,
                y: board.y - 12,
                size: 14,
                align: "center",
                bold: true,
            },
            {
                text: labels.ranks[index],
                x: right + 12,
                y: board.y + center,
                size: 14,
                align: "center",
                bold: true,
            },
        );
    }
    for (let row = 0; row < 9; row++) {
        for (let column = 0; column < 9; column++) {
            const square = (
                flip ? `${FILES[8 - column]}${RANKS[8 - row]}` : `${FILES[column]}${RANKS[row]}`
            ) as Square;
            const x = board.x + column * CELL;
            const y = board.y + row * CELL;
            const isLight = pattern === "plain" || (row + column) % 2 === 0;
            cells.push({
                x,
                y,
                tone:
                    square === lastMove?.to
                        ? "lastMoveTo"
                        : square === lastMove?.from
                          ? "lastMoveFrom"
                          : isLight
                            ? "light"
                            : "dark",
            });
            const piece = position.board[square];
            if (!piece) continue;
            pieces.push({
                image: getPieceImagePath(piece.owner, piece.type, piece.promoted),
                x: x + CELL / 2,
                y: y + CELL / 2,
                size: PIECE_SIZE,
                upsideDown: (piece.owner === "gote") !== flip,
            });
        }
    }
    const sideMarks: StudyDiagramLayout["sideMarks"] = [];
    const counts: StudyDiagramLayout["counts"] = [];
    // 画面の盤と同じく、向こう側は左上から下へ、手前は右下から上へ並べる。
    for (const { side, far, x } of [
        { side: flip ? "sente" : "gote", far: true, x: MARGIN + HAND_WIDTH / 2 },
        { side: flip ? "gote" : "sente", far: false, x: width - MARGIN - HAND_WIDTH / 2 },
    ] as const) {
        sideMarks.push({
            x,
            y: far ? board.y + MARK_SIZE / 2 : bottom - MARK_SIZE / 2,
            size: MARK_SIZE,
            side,
        });
        const held = HAND_ORDER.filter((type) => (position.hands[side][type] ?? 0) > 0);
        held.forEach((type, index) => {
            const fromTop = far ? index : held.length - 1 - index;
            const offset = MARK_HEIGHT + (fromTop + 0.5) * HAND_STEP;
            const y = far ? board.y + offset : bottom - offset;
            pieces.push({
                image: getPieceImagePath(side, type),
                x,
                y,
                size: HAND_PIECE_SIZE,
                upsideDown: far,
            });
            const count = position.hands[side][type] ?? 0;
            if (count > 1) {
                // 駒の先の細い側に置き、字を隠さない。
                counts.push({ x: x + 14, y: y + (far ? 14 : -14), count });
            }
        });
    }
    if (diagram.caption !== null) {
        texts.push({
            text: diagram.caption,
            x: board.x + BOARD / 2,
            y: bottom + 28,
            size: 17,
            align: "center",
            maxWidth: width - MARGIN * 2,
        });
    }
    return { width, height, board, cells, pieces, counts, sideMarks, texts };
}

export type StudyDiagramImages = ReadonlyMap<string, HTMLImageElement>;

/** 図に使う駒の画像を、描ける状態にして返す。 */
export async function loadStudyDiagramImages(diagram: StudyDiagram): Promise<StudyDiagramImages> {
    const paths = new Set(layoutStudyDiagram(diagram).pieces.map(({ image }) => image));
    return new Map(
        await Promise.all(
            [...paths].map(async (path) => {
                const image = new Image();
                image.src = path;
                await image.decode();
                return [path, image] as const;
            }),
        ),
    );
}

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

/** 局面図を、画面の盤と同じ配色と駒で canvas に描く。描けなければ false。 */
export function drawStudyDiagram(
    canvas: HTMLCanvasElement,
    diagram: StudyDiagram,
    images: StudyDiagramImages,
): boolean {
    const context = canvas.getContext("2d");
    if (!context) return false;
    const layout = layoutStudyDiagram(diagram);
    const theme = getComputedStyle(document.documentElement);
    const color = (token: string): string => `hsl(${theme.getPropertyValue(token).trim()})`;
    const family = theme.getPropertyValue("--font-sans").trim() || "sans-serif";
    const paper = color("--wafuu-washi");
    const ink = color("--wafuu-sumi");
    const tones: Record<CellTone, string> = {
        light: color("--shogi-cell-light"),
        dark: color("--shogi-cell-dark"),
        lastMoveFrom: color("--shogi-last-move-from"),
        lastMoveTo: color("--shogi-last-move-to"),
    };
    canvas.width = layout.width * SCALE;
    canvas.height = layout.height * SCALE;
    context.scale(SCALE, SCALE);
    context.imageSmoothingQuality = "high";
    context.fillStyle = paper;
    context.fillRect(0, 0, layout.width, layout.height);

    const { board } = layout;
    for (const cell of layout.cells) {
        context.fillStyle = tones[cell.tone];
        context.fillRect(cell.x, cell.y, board.cell, board.cell);
    }
    context.strokeStyle = color("--shogi-border");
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
    context.lineWidth = 2;
    context.strokeRect(board.x, board.y, BOARD, BOARD);

    for (const piece of layout.pieces) {
        const image = images.get(piece.image);
        if (!image) return false;
        const ratio = piece.size / Math.max(image.naturalWidth, image.naturalHeight);
        const width = image.naturalWidth * ratio;
        const height = image.naturalHeight * ratio;
        context.save();
        context.translate(piece.x, piece.y);
        if (piece.upsideDown) context.rotate(Math.PI);
        context.drawImage(image, -width / 2, -height / 2, width, height);
        context.restore();
    }

    context.lineWidth = 1.5;
    context.lineJoin = "round";
    for (const mark of layout.sideMarks) {
        const sideColor = color(mark.side === "sente" ? "--wafuu-shu" : "--wafuu-ai");
        context.fillStyle = sideColor;
        context.strokeStyle = sideColor;
        traceSideMark(context, mark.x, mark.y, mark.size);
        if (mark.side === "sente") context.fill();
        context.stroke();
    }

    context.textBaseline = "alphabetic";
    const write = (text: StudyDiagramText, fill: string): void => {
        context.fillStyle = fill;
        context.font = `${text.bold ? 700 : 500} ${text.size}px ${family}`;
        context.textAlign = text.align;
        // 全角の字の枠の中央を y に合わせる（書体ごとの中央の決め方の差を避ける）。
        context.fillText(text.text, text.x, text.y + text.size * 0.36, text.maxWidth);
    };
    for (const text of layout.texts) write(text, ink);
    for (const { x, y, count } of layout.counts) {
        context.fillStyle = ink;
        context.beginPath();
        context.arc(x, y, 9, 0, Math.PI * 2);
        context.fill();
        write({ text: String(count), x, y, size: 12, align: "center", bold: true }, paper);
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
