import type { ReactElement } from "react";

/**
 * 終わった対局で、勝った側の名前の隣に付ける印。枠や地を付けず、短い文字だけにする。
 * どの表示言語でも同じ「Win」にする (盤の上の「LIVE」と同じく、言語によらない印として読ませる)。
 */
export function WinnerMark(): ReactElement {
    return <span className="flex-none text-xs font-bold text-status-success">Win</span>;
}
