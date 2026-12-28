/** 折り返してよい所に置く、幅の無い字。 */
const BREAK = "\u200b";
/** 英数字のうち、幅の狭い字と広い字。等幅の数字に付く「-」と「.」は、狭い字に入れない。 */
const THIN = new Set(" ,:;'|!()[]/fijlrtI");
const WIDE = new Set("MWmw");
/** 字の大きさを 1 とした幅。書体で違うので、広めに数える。 */
function emOf(letter: string): number {
    if (letter > "ÿ" && letter !== "–") return 1;
    if (THIN.has(letter)) return 0.35;
    return WIDE.has(letter) ? 0.9 : 0.62;
}
/** 描かずに見積もる字の幅。 */
export const textWidth = (text: string, size = 14) =>
    [...text.replaceAll(BREAK, "")].reduce((sum, letter) => sum + emOf(letter) * size, 0);
