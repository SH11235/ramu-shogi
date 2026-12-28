/** 折り返してよい所に置く、幅の無い字。 */
const BREAK = "\u200b";
/** 描かずに見積もる字の幅。漢字は字の大きさのまま、英数字はその 0.65 倍で数える。 */
export const textWidth = (text: string, size = 14) =>
    [...text.replaceAll(BREAK, "")].reduce(
        (sum, letter) => sum + (letter > "ÿ" ? size : size * 0.65),
        0,
    );
