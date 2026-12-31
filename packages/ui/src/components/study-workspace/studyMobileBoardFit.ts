// スマートフォンの盤の寸法（マスを c px とする）。盤は幅 9c + 33px・高さ 9c + 24px（枠と筋・段のラベル）。
// 盤の下に上のラベルと同じ余白は空けず、その分を下の欄に回す。
// 持ち駒の置き方は 2 通りあり、盤の下に同じ高さを残したときにマスが大きくなる方を選ぶ（同じなら、盤の
// 下が広く残る左右）。
// - 上下: 対局画面と同じく、盤の上下に横長の駒台（1 段 0.8c + 16px で下限 34px、盤との間 4px）。盤を
//   横幅いっぱいに描ける（全体の高さはマスが 23px 以上で 10.6c + 64px）。
// - 左右: 盤の左右に縦長の駒台（幅 0.8c + 17px、間 4px。全体の幅 10.6c + 75px）。縦長の駒台は 7 種類の駒
//   （1 つ 0.8c + 8px）と先後の印・余白で 5.6c + 98px あり、残りの高さを駒の間（4px まで）に分ける。
//   マスが 22px 未満では、間を詰めても盤より高い。
//   盤の上下が詰まるので、低い画面ではこちらの方がマスを大きくできる。
// どちらの駒台も、持ち駒が増えても移動の行が動かないよう、高さを常に確保する。
const MOBILE_MAX_CELL_SIZE = 52;
const MOBILE_MIN_CELL_SIZE = 20;
/** 隣のマスを押し間違えない大きさの下限。候補手 3 行を残すとこれを割る画面では、残す行を減らす。 */
const MOBILE_COMFORTABLE_CELL_SIZE = 24;
// 盤の下に残す高さ。局面の帯と読み方の 1 行（42px）・間・候補手の欄の上端から 1 行目まで（35px）と、
// 候補手（読み筋 2 段で 1 行 59px）の下端まで。
const lowerHeight = (candidateRows: number) => 42 + 6 + 35 + 59 * candidateRows;
const MOBILE_LOWER_HEIGHT = lowerHeight(3);
// 低い画面でも、候補手の 1 行と操作の行が送らずに見える高さは残す。
const MOBILE_LOWER_ONE_ROW_HEIGHT = lowerHeight(1);
// 行間と余白を詰めたコメント欄の、見出しの行と本文 5 行。残さなくても本文は 3 行見えるので、マスが
// 高さのために縮めるときの下限を割る画面では残さない。
const MOBILE_LOWER_COMMENT_HEIGHT = 174;
const MOBILE_COMMENT_CELL_SIZE = 26;
// 横向きなど、それも入らない高さで残す下限は、局面の帯と読み方の 1 行と間の分。
const MOBILE_LOWER_SHORT_HEIGHT = 48;
// コメント欄の高さの下限（行間と余白を詰めた欄の、見出しの行と本文 3 行）。
const MOBILE_COMMENT_MIN_HEIGHT = 130;
// 行間と余白を詰めないコメント欄の、見出しの行と本文 5 行。
const MOBILE_COMMENT_ROOMY_HEIGHT = 200;
// 局面の移動の行の高さと、行どうしの間。
const MOBILE_NAV_HEIGHT = 40;
const MOBILE_ROW_GAP = 6;
// 候補手の 1 行を残したまま下限のマスを少しだけ縮めれば入るなら、その行を削るより先にそうする縮小率の
// 下限（数 px 足りないだけで下の欄を丸ごと押し出さない）。
const MOBILE_SLIGHT_MIN_SCALE = 0.9;
// 下限のマスでも入らないときの縮小の下限。これより縮めると駒が読めないので、下の欄を削って盤を残す。
const MOBILE_MIN_SCALE = 0.6;

export type MobileHandPlacement = "rows" | "sides";

export type MobileBoardFit = {
    cellSize: number;
    scale: number;
    boardHeight: number;
    handPlacement: MobileHandPlacement;
};

const LAYOUTS: Record<
    MobileHandPlacement,
    { widthCell: (width: number) => number; blockHeight: (cell: number) => number }
> = {
    rows: {
        widthCell: (width) => Math.floor((width - 33) / 9),
        blockHeight: (cell) => cell * 9 + 32 + 2 * Math.max(34, Math.ceil(cell * 0.8 + 16)),
    },
    sides: {
        widthCell: (width) => Math.floor((width - 75) / 10.6),
        blockHeight: (cell) => Math.max(cell * 9 + 24, Math.ceil(cell * 5.6 + 98)),
    },
};

/** 幅 `width`・高さ `space` に収まるいちばん大きいマス。下限のマスでも入らなければ null。 */
const largestCell = (
    handPlacement: MobileHandPlacement,
    width: number,
    space: number,
): MobileBoardFit | null => {
    const { widthCell, blockHeight } = LAYOUTS[handPlacement];
    for (
        let cell = Math.min(MOBILE_MAX_CELL_SIZE, widthCell(width));
        cell >= MOBILE_MIN_CELL_SIZE;
        cell--
    ) {
        const boardHeight = blockHeight(cell);
        if (boardHeight <= space) return { cellSize: cell, scale: 1, boardHeight, handPlacement };
    }
    return null;
};

/**
 * 幅 `width`・高さ `height` の表示の場所に置く、盤のマスの大きさ・縮小率・盤の高さと持ち駒の置き方。
 * 下限のマスでも入らない低い画面では、持ち駒を左右に置き、下限のマスで描いて見た目だけ縮める（はみ出して
 * 切れるより、小さくても全体が見える方がよい）。縮小の下限でも入らないときは、表示の場所を縦に送って見せる。
 */
export const fitMobileBoard = (width: number, height: number): MobileBoardFit => {
    const sidesMinHeight = LAYOUTS.sides.blockHeight(MOBILE_MIN_CELL_SIZE);
    const sidesMinWidth = MOBILE_MIN_CELL_SIZE * 10.6 + 75;
    // 幅で決まる大きさがこれより小さい狭い画面では、行を減らしてもマスは大きくならない。
    const comfortable = Math.min(MOBILE_COMFORTABLE_CELL_SIZE, LAYOUTS.sides.widthCell(width));
    for (const lower of [
        MOBILE_LOWER_HEIGHT,
        MOBILE_LOWER_COMMENT_HEIGHT,
        MOBILE_LOWER_ONE_ROW_HEIGHT,
        MOBILE_LOWER_SHORT_HEIGHT,
    ]) {
        const space = height - MOBILE_NAV_HEIGHT - 2 * MOBILE_ROW_GAP - lower;
        const rows = largestCell("rows", width, space);
        const sides = largestCell("sides", width, space);
        const fit =
            rows !== null && (sides === null || rows.cellSize > sides.cellSize) ? rows : sides;
        if (lower >= MOBILE_LOWER_COMMENT_HEIGHT) {
            const minCell =
                lower === MOBILE_LOWER_COMMENT_HEIGHT ? MOBILE_COMMENT_CELL_SIZE : comfortable;
            if (fit !== null && fit.cellSize >= minCell) return fit;
            continue;
        }
        if (fit !== null) return fit;
        const slightScale = Math.min(1, space / sidesMinHeight, width / sidesMinWidth);
        if (lower === MOBILE_LOWER_ONE_ROW_HEIGHT && slightScale >= MOBILE_SLIGHT_MIN_SCALE) {
            return {
                cellSize: MOBILE_MIN_CELL_SIZE,
                scale: slightScale,
                boardHeight: sidesMinHeight * slightScale,
                handPlacement: "sides",
            };
        }
    }
    const boardSpace = height - MOBILE_NAV_HEIGHT - 2 * MOBILE_ROW_GAP - MOBILE_LOWER_SHORT_HEIGHT;
    const scale = Math.max(
        MOBILE_MIN_SCALE,
        Math.min(1, boardSpace / sidesMinHeight, width / sidesMinWidth),
    );
    return {
        cellSize: MOBILE_MIN_CELL_SIZE,
        scale,
        boardHeight: sidesMinHeight * scale,
        handPlacement: "sides",
    };
};

// 横に倒した画面で、盤の右に置く操作と欄の列の幅。盤がこれ以上小さくならない画面では、列の方を狭める。
const LANDSCAPE_SIDE_WIDTH = 280;
/** 横に倒した画面の、盤と右の列の間。 */
export const LANDSCAPE_COLUMN_GAP = 8;

/**
 * 横に倒した画面で、幅 `width`・高さ `height` の表示の場所の左に置く盤の寸法。盤の下には何も置かないので、
 * 高さをいっぱいに使う。
 */
export const fitLandscapeBoard = (
    width: number,
    height: number,
): MobileBoardFit & { boardWidth: number } => {
    const minWidth = MOBILE_MIN_CELL_SIZE * 10.6 + 75;
    const boardSpace = Math.max(minWidth, width - LANDSCAPE_COLUMN_GAP - LANDSCAPE_SIDE_WIDTH);
    const minHeight = LAYOUTS.sides.blockHeight(MOBILE_MIN_CELL_SIZE);
    const scale = Math.max(MOBILE_MIN_SCALE, Math.min(1, height / minHeight));
    const fit = largestCell("sides", boardSpace, height) ?? {
        cellSize: MOBILE_MIN_CELL_SIZE,
        scale,
        boardHeight: minHeight * scale,
        handPlacement: "sides" as const,
    };
    return { ...fit, boardWidth: Math.ceil((fit.cellSize * 10.6 + 75) * fit.scale) };
};

/**
 * 移動の行の下に重ねるコメント欄の高さの上限。移動の行の上にあるもの（縦の画面では盤、横に倒した画面では
 * 表示の切り替え）の高さを引いた残りまでにするが、低すぎるときは下限の高さで出す（表示の場所ごと縦に送る）。
 */
export const mobileCommentMaxHeight = (panelHeight: number, aboveNavHeight: number): number =>
    Math.max(
        MOBILE_COMMENT_MIN_HEIGHT,
        panelHeight - aboveNavHeight - MOBILE_NAV_HEIGHT - 2 * MOBILE_ROW_GAP,
    );

/** 上限の高さ `maxHeight` のコメント欄で、本文を見せるために行間と余白を詰めるか。 */
export const isDenseMobileComment = (maxHeight: number): boolean =>
    maxHeight < MOBILE_COMMENT_ROOMY_HEIGHT;
