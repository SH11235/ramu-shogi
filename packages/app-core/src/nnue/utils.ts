/**
 * NNUE ファイル管理のユーティリティ関数
 */

/**
 * NNUE ファイル用の一意な ID を生成する
 *
 * UUID v4 形式で生成される。
 * 将来的に ID 生成戦略を変更する際の影響範囲を最小化するため、
 * 直接 crypto.randomUUID() を呼び出さず、この関数を使用すること。
 */
export function generateNnueId(): string {
    return crypto.randomUUID();
}

const KIB = 1024;
const MIB = 1024 * KIB;
const GIB = 1024 * MIB;

/**
 * 評価関数のファイルの大きさを、どの画面でも同じ書き方（「112 MB」「350 KB」「1.2 GB」）にする。
 * 1000 と 1024 の換算や小数の桁が画面ごとに違うと、同じ AI が別の大きさに見えるので、ここだけで丸める。
 */
export function formatFileSize(bytes: number): string {
    if (bytes <= 0) return "0 B";
    // 丸めた結果で単位を決める（「1024 KB」「1024 MB」と出さない）。
    const kib = Math.max(1, Math.round(bytes / KIB));
    if (kib < 1024) return `${kib} KB`;
    const mib = Math.round(bytes / MIB);
    if (mib < 1024) return `${mib} MB`;
    return `${(bytes / GIB).toFixed(1)} GB`;
}
