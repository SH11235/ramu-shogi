import { kifuEvalAdvantage } from "./kifFormat";

/**
 * 評価値のスタイルクラスを決定する。
 *
 * 通常の棋譜では、色は評価値の符号ではなく「その手を指した側」で決める (先手 = 朱、後手 = 藍)。評価値グラフの
 * 線と同じ対応にして、どちらが出した評価値かを色で読めるようにする。観戦の棋譜では先手視点の値が有利な側で色を付ける。
 */
export function getEvalClassName(
    row: { ply: number; mover?: "sente" | "gote"; evalCp?: number; evalMate?: number },
    colorByAdvantage = false,
): string {
    const baseClass = "text-xs text-right min-w-12 font-mono tabular-nums";
    const hasEval =
        (row.evalMate !== undefined && row.evalMate !== null) ||
        (row.evalCp !== undefined && row.evalCp !== null);
    if (!hasEval) return `${baseClass} text-wafuu-sumi-light`;
    const side = colorByAdvantage
        ? kifuEvalAdvantage(row.evalCp, row.evalMate)
        : (row.mover ?? (row.ply % 2 === 1 ? "sente" : "gote"));
    return `${baseClass} ${side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi-light"}`;
}
