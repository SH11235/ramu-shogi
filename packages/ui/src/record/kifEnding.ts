/**
 * 終局の書き方。specialMove は最終手の次の手数に書く終局語（投了・詰み等）で、終局語が局面と
 * 合わないときは省く。summary は「まで N手で」に続く文（例: 「先手の勝ち」「千日手」）。
 * comment は「まで」の行の後に書くコメント
 */
export interface KifEnding {
    specialMove?: string;
    summary?: string;
    comment?: string;
}

/** 終局の結果。保存された棋譜の reason はサーバーが書いた文字列のまま届く */
export interface KifGameResult {
    winner: "b" | "w" | null;
    reason: string;
}

/** 開始局面の手番から、パスも 1 手として数えて最後の手の後の手番を求める */
function sideToMoveAfter(startSfen: string, moveCount: number): "b" | "w" {
    const startTurn = startSfen.trim().split(/\s+/)[1] === "w" ? "w" : "b";
    return moveCount % 2 === 0 ? startTurn : startTurn === "b" ? "w" : "b";
}

/**
 * 終局語と「まで」の行は Kifu for Windows が書く形に合わせる。投了・詰み・切れ負けは手番の側が
 * 負けたことを表すので、手番でない側が負けた（手番外の投了など）ときは終局語を書かない。
 * 切断に当たる語は無いので、他のソフトが勝敗を読める標準の形にして理由はコメントに残す
 */
export function formatKifEnding(
    result: KifGameResult,
    startSfen: string,
    moveCount: number,
): KifEnding {
    const sideToMove = sideToMoveAfter(startSfen, moveCount);
    const { winner, reason } = result;
    if (winner === null) {
        return reason === "sennichite"
            ? { specialMove: "千日手", summary: "千日手" }
            : { specialMove: "中断", summary: "中断" };
    }
    const winnerLabel = winner === "b" ? "先手" : "後手";
    const loserLabel = winner === "b" ? "後手" : "先手";
    const loserToMove = winner !== sideToMove;
    const onLoserTurn = (specialMove: string) => (loserToMove ? { specialMove } : {});
    switch (reason) {
        case "resign":
            return { ...onLoserTurn("投了"), summary: `${winnerLabel}の勝ち` };
        case "win_declaration":
            return {
                ...(!loserToMove ? { specialMove: "入玉勝ち" } : {}),
                summary: `${winnerLabel}の勝ち`,
            };
        case "checkmate":
            return { ...onLoserTurn("詰み"), summary: `${winnerLabel}の勝ち` };
        case "timeout":
            return { ...onLoserTurn("切れ負け"), summary: `時間切れにより${winnerLabel}の勝ち` };
        case "illegal_move":
            return {
                specialMove: loserToMove ? "反則負け" : "反則勝ち",
                summary: `${loserLabel}の反則負け`,
            };
        case "oute_sennichite":
            return {
                specialMove: loserToMove ? "反則負け" : "反則勝ち",
                summary: `連続王手の千日手により${loserLabel}の反則負け`,
            };
        case "disconnect":
            return { summary: `${winnerLabel}の勝ち`, comment: "切断" };
        default:
            return { summary: `${winnerLabel}の勝ち` };
    }
}
