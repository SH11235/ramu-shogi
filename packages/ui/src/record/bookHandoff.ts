/** 定跡の画面へ渡す棋譜と、いま見ている局面。 */
export interface BookHandoff {
    /** 開始局面。平手は `startpos`。 */
    sfen: string;
    /** 見ている手順の、最後までの手。 */
    moves: string[];
    /** 見ている局面までの手の数。 */
    ply: number;
    /** 先手・後手の名前。どちらも無ければ null。 */
    names: [string, string] | null;
}
