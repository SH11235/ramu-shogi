import type { ReactElement } from "react";

/**
 * 終わった対局で、勝った側の名前の隣に付ける印。枠・地・色を持たせず、墨の太字にする
 * (勝ち負けは状態の色ではなく、DESIGN.md の色の表の「勝敗」の行に従う)。
 * どの表示言語でも同じ「WIN」にする (盤の上の「LIVE」と同じく、言語によらない印として読ませる)。
 */
export function WinnerMark(): ReactElement {
    // 名前も墨の太字なので、大文字・字間 (盤の上の「LIVE」と同じ形) と少しの間で名前と分ける。
    return (
        <span className="ml-1 flex-none text-xs font-bold uppercase tracking-wider text-wafuu-sumi">
            Win
        </span>
    );
}
