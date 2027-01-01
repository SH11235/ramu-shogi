import {
    applyMoveWithState,
    getAllSquares,
    type PieceType,
    type PositionState,
    parseMove,
} from "./board";
import {
    canMoveOnBoard,
    canReach,
    fileOf,
    hasUnpromotedPawnOnFile,
    inPromotionZone,
    isCheckmate,
    isDeadEnd,
    isKingAttacked,
    PROMOTABLE,
    pawnDropChecksKing,
} from "./csa-move";

const HAND_TYPES: readonly PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];

/**
 * 手番側の合法手 (USI、不成を含み、パスを除く)。エンジンを読み込まずに指せる画面で使う。
 *
 * 玉の無い側がある局面 (詰将棋の攻め方) も扱う。局面ごとに全部の手を試すので、探索には使わない。
 */
export function listLegalMoves(position: PositionState): string[] {
    const { board, hands, turn } = position;
    const squares = getAllSquares();
    // 候補ごとに盤を複製せず、判定用の盤だけを動かして戻す。
    const trial = { ...board };
    const moves: string[] = [];
    const pawnFiles = new Set<number>();
    for (const from of squares) {
        const piece = board[from];
        if (!piece || piece.owner !== turn) continue;
        if (piece.type === "P" && !piece.promoted) pawnFiles.add(fileOf(from));
        trial[from] = null;
        for (const to of squares) {
            const target = board[to];
            if (target && (target.owner === turn || target.type === "K")) continue;
            if (!canReach(board, from, to, piece)) continue;
            // 成りの有無で自玉への利きは変わらない。
            trial[to] = piece;
            const attacked = isKingAttacked(trial, turn);
            trial[to] = target;
            if (attacked) continue;
            if (
                !piece.promoted &&
                PROMOTABLE.has(piece.type) &&
                (inPromotionZone(from, turn) || inPromotionZone(to, turn))
            ) {
                moves.push(`${from}${to}+`);
            }
            if (piece.promoted || !isDeadEnd(piece.type, to, turn)) moves.push(`${from}${to}`);
        }
        trial[from] = piece;
    }

    const available = HAND_TYPES.filter((type) => (hands[turn][type] ?? 0) > 0);
    if (available.length === 0) return moves;

    // 駒を打って自玉への利きが新たに通ることはない。王手中の合駒は駒種によらず同じマスで利く。
    const checked = isKingAttacked(board, turn);
    const destinations = squares.filter((to) => {
        if (board[to]) return false;
        if (!checked) return true;
        trial[to] = { owner: turn, type: "G" };
        const safe = !isKingAttacked(trial, turn);
        trial[to] = null;
        return safe;
    });
    const opponent = turn === "sente" ? "gote" : "sente";
    const alreadyChecking = available.includes("P") && isKingAttacked(board, opponent);
    for (const type of available) {
        for (const to of destinations) {
            if (isDeadEnd(type, to, turn)) continue;
            if (type === "P") {
                if (pawnFiles.has(fileOf(to))) continue;
                // 歩が王手になるのは相手玉の直前だけ。既に王手の編集局面では従来どおり全て調べる。
                if (
                    (alreadyChecking || pawnDropChecksKing(board, to, turn)) &&
                    isCheckmate(applyMoveWithState(position, `P*${to}`).next)
                ) {
                    continue;
                }
            }
            moves.push(`${type}*${to}`);
        }
    }
    return moves;
}

/**
 * `move` (USI) がその局面で指せるか。`listLegalMoves` と同じ決まり (パスは指せない) を、その 1 手だけで
 * 調べる。読み筋を 1 手ずつ確かめるときに、局面ごとに全部の手を試さずに済む。
 */
export function isLegalMove(position: PositionState, move: string): boolean {
    const { board, hands, turn } = position;
    const parsed = parseMove(move);
    if (!parsed || parsed.kind === "pass") return false;
    const { to } = parsed;
    if (parsed.kind === "move") {
        const piece = board[parsed.from];
        if (piece?.owner !== turn || !canMoveOnBoard(board, parsed.from, to)) return false;
        if (!parsed.promote) return Boolean(piece.promoted) || !isDeadEnd(piece.type, to, turn);
        return (
            !piece.promoted &&
            PROMOTABLE.has(piece.type) &&
            (inPromotionZone(parsed.from, turn) || inPromotionZone(to, turn))
        );
    }
    const type = parsed.piece;
    if ((hands[turn][type] ?? 0) <= 0 || board[to] || isDeadEnd(type, to, turn)) return false;
    if (isKingAttacked({ ...board, [to]: { owner: turn, type } }, turn)) return false;
    if (type !== "P") return true;
    if (hasUnpromotedPawnOnFile(board, fileOf(to), turn)) return false;
    const opponent = turn === "sente" ? "gote" : "sente";
    return !(
        (pawnDropChecksKing(board, to, turn) || isKingAttacked(board, opponent)) &&
        isCheckmate(applyMoveWithState(position, move).next)
    );
}
