import type { PieceType, Player } from "@shogi/app-core";

/**
 * 駒の種類ごとの上限枚数
 */
export const PIECE_CAP: Record<PieceType, number> = {
    P: 18,
    L: 4,
    N: 4,
    S: 4,
    G: 4,
    B: 2,
    R: 2,
    K: 1,
};

/**
 * 駒の種類ごとの日本語ラベル
 */
export const PIECE_LABELS: Record<PieceType, string> = {
    K: "玉",
    R: "飛",
    B: "角",
    G: "金",
    S: "銀",
    N: "桂",
    L: "香",
    P: "歩",
};

/**
 * 駒の種類から画像ファイル名のベース部分を取得
 */
const PIECE_IMAGE_NAMES: Record<PieceType, { normal: string; promoted?: string }> = {
    K: { normal: "king" },
    R: { normal: "rook", promoted: "dragon" },
    B: { normal: "bishop", promoted: "horse" },
    G: { normal: "gold" },
    S: { normal: "silver", promoted: "prom_silver" },
    N: { normal: "knight", promoted: "prom_knight" },
    L: { normal: "lance", promoted: "prom_lance" },
    P: { normal: "pawn", promoted: "prom_pawn" },
};

/**
 * 駒の画像パスを取得
 *
 * 逆さに見せる駒は、回さずに white_* を使う。white_* は逆さの向きで描かれていて、影の落ちる向きが
 * black_* とそろう（black_* を回すと影だけ反対側に落ちる）。
 *
 * 王将の区別: 先手は「王」(king)、後手は「玉」(king2) を使用。
 *
 * @param owner 駒の所有者 ("sente" | "gote")
 * @param type 駒の種類 ("K" | "R" | "B" | ...)
 * @param promoted 成り駒かどうか
 * @param upsideDown 逆さに見せるか（画面の向こう側の駒。盤を反転すると先手の駒が逆さになる）
 * @returns 画像パス（例: "/pieces/black_pawn.webp"）
 */
export function getPieceImagePath(
    owner: Player,
    type: PieceType,
    promoted?: boolean,
    upsideDown = false,
): string {
    const imageInfo = PIECE_IMAGE_NAMES[type];
    const direction = upsideDown ? "white" : "black";
    if (type === "K") {
        const kingImage = owner === "sente" ? "king" : "king2";
        return `/pieces/${direction}_${kingImage}.webp`;
    }
    const pieceName = promoted && imageInfo.promoted ? imageInfo.promoted : imageInfo.normal;
    return `/pieces/${direction}_${pieceName}.webp`;
}

/**
 * 駒が成れるかどうかを判定する
 *
 * @param type - 駒の種類
 * @returns 成れる場合は true
 */
export function isPromotable(type: PieceType): boolean {
    return type !== "K" && type !== "G";
}
