// スマートフォンの盤の寸法（マスを c px とする）。盤は幅 9c + 33px・高さ 9c + 44px（枠と筋・段のラベル）。
// 持ち駒の置き方は 2 通りあり、盤の下に同じ高さを残したときにマスが大きくなる方を選ぶ（同じなら、盤の
// 下が広く残る左右）。
// - 上下: 対局画面と同じく、盤の上下に横長の駒台（1 段 0.8c + 16px で下限 34px、盤との間 4px）。盤を
//   横幅いっぱいに描ける。下の駒台が盤のすぐ下に来るので、盤の下の筋のラベルぶんの余白は空けない
//   （盤は 9c + 24px。全体の高さはマスが 23px 以上で 10.6c + 64px）。
// - 左右: 盤の左右に縦長の駒台（幅 0.8c + 20px、間 8px。全体の幅 10.6c + 89px）。縦長の駒台は 7 種類の駒
//   （1 つ 0.8c + 8px、間 4px）と先後の印・余白（70px）で 5.6c + 126px あり、小さいマスでは盤より高い。
//   盤の上下が詰まるので、低い画面ではこちらの方がマスを大きくできる。
// どちらの駒台も、持ち駒が増えても移動の行が動かないよう、高さを常に確保する。
const MOBILE_MAX_CELL_SIZE = 52;
const MOBILE_MIN_CELL_SIZE = 20;
// 盤の下に残す高さ。解析中に盤と候補手を送らずに同じ画面で見られるよう、局面の帯と読み方の 1 行
// （42px）・間・候補手の欄の上端から 1 行目まで（35px）と、候補手 MOBILE_CANDIDATE_ROWS 行（読み筋 2 段で
// 1 行 59px）の下端までを残してから盤の大きさを決める（欄の下の余白は送って見せてよい）。
const MOBILE_CANDIDATE_ROWS = 3;
const MOBILE_LOWER_HEIGHT = 42 + 6 + 35 + 59 * MOBILE_CANDIDATE_ROWS;
// 低い画面で残す下限は、局面の帯と読み方の 1 行と間の分。候補手は表示の場所を縦に送って見せる。
const MOBILE_LOWER_SHORT_HEIGHT = 48;
// コメント欄の高さの下限（入力欄と、別の画面の変更との突き合わせの操作が収まる高さ）。
const MOBILE_COMMENT_MIN_HEIGHT = 200;
// 局面の移動の行の高さと、行どうしの間。
const MOBILE_NAV_HEIGHT = 40;
const MOBILE_ROW_GAP = 6;
// 下の欄を残したまま下限のマスを少しだけ縮めれば入るなら、下の欄を削るより先にそうする縮小率の下限
// （数 px 足りないだけでグラフを丸ごと押し出さない）。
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
        widthCell: (width) => Math.floor((width - 89) / 10.6),
        blockHeight: (cell) => Math.max(cell * 9 + 44, Math.ceil(cell * 5.6 + 126)),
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
    const sidesMinWidth = MOBILE_MIN_CELL_SIZE * 10.6 + 89;
    // 低い画面では、盤を縮める前に下の欄を局面の帯 1 行ぶんまで削る。
    for (const lower of [MOBILE_LOWER_HEIGHT, MOBILE_LOWER_SHORT_HEIGHT]) {
        const space = height - MOBILE_NAV_HEIGHT - 2 * MOBILE_ROW_GAP - lower;
        const rows = largestCell("rows", width, space);
        const sides = largestCell("sides", width, space);
        if (rows !== null && (sides === null || rows.cellSize > sides.cellSize)) return rows;
        if (sides !== null) return sides;
        const slightScale = Math.min(1, space / sidesMinHeight, width / sidesMinWidth);
        if (lower === MOBILE_LOWER_HEIGHT && slightScale >= MOBILE_SLIGHT_MIN_SCALE) {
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

/**
 * 移動の行の下に重ねるコメント欄の高さの上限。盤の下の場所の高さまでにするが、低すぎるときは
 * 下限の高さで出す（表示の場所ごと縦に送る）。
 */
export const mobileCommentMaxHeight = (panelHeight: number, boardHeight: number): number =>
    Math.max(
        MOBILE_COMMENT_MIN_HEIGHT,
        panelHeight - boardHeight - MOBILE_NAV_HEIGHT - 2 * MOBILE_ROW_GAP,
    );
