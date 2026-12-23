import {
    applyMoveAllowingStudyPass,
    type KifuTree,
    type PositionState,
    type StudyScore,
} from "@shogi/app-core";
import {
    formatRecordMove,
    type MoveDisplayNotation,
    parseToSquare,
} from "../../notation/moveDisplay";
import type { StudyPvRequest } from "./StudyCandidatesPanel";
import { studyPathTo } from "./studyView";

/** 主の盤でたどっている読み筋。ノートの木には何も足さない。 */
export interface StudyPvSession {
    /** 読み筋を開いたときに見ていた局面。別の局面へ移ったら、この読み筋は終わる。 */
    fromNodeId: string;
    request: StudyPvRequest;
    /** 盤で指せる手だけにした読み筋と、その各手の後の局面（先頭は読み筋の始まりの局面）。 */
    moves: readonly string[];
    positions: readonly PositionState[];
    /** 何手進めたか。0 は読み筋の始まりの局面。 */
    index: number;
    /** 自動で先へ進めているか。 */
    playing: boolean;
}

export interface StudyPvWalk extends StudyPvSession {
    score: StudyScore | null;
    position: PositionState;
    /** いまの局面の手数。 */
    ply: number;
    /** 最後に指した手と、その表記。読み筋の始まりにいる間は、表記は null。 */
    lastUsi: string | null;
    lastLabel: string | null;
    /** 開始局面からいまの局面までの手順。 */
    movesFromRoot: string[];
}

/** 読み筋を 1 手進めた所から再生する。盤で指せる手が無ければ null。 */
export function startStudyPvSession(
    tree: KifuTree,
    fromNodeId: string,
    request: StudyPvRequest,
): StudyPvSession | null {
    const base = tree.nodes.get(request.nodeId);
    if (!base) return null;
    const moves: string[] = [];
    const positions = [base.positionAfter];
    for (const move of request.pv) {
        const applied = applyMoveAllowingStudyPass(positions[moves.length], move, {
            validateTurn: false,
        });
        if (!applied.ok) break;
        moves.push(move);
        positions.push(applied.next);
    }
    return moves.length > 0
        ? { fromNodeId, request, moves, positions, index: 1, playing: moves.length > 1 }
        : null;
}

/** 手で進める・戻す。自動の再生は止める。 */
export function stepStudyPvSession(session: StudyPvSession, delta: number): StudyPvSession {
    const index = Math.min(Math.max(session.index + delta, 0), session.moves.length);
    return { ...session, index, playing: false };
}

/** 自動の再生で 1 手進める。最後の手で止まる。 */
export function advanceStudyPvSession(session: StudyPvSession): StudyPvSession {
    const index = Math.min(session.index + 1, session.moves.length);
    return { ...session, index, playing: index < session.moves.length };
}

/** 再生と一時停止を切り替える。最後まで進んでいれば、始まりの局面から再生し直す。 */
export function toggleStudyPvSession(session: StudyPvSession): StudyPvSession {
    if (session.playing) return { ...session, playing: false };
    const index = session.index >= session.moves.length ? 0 : session.index;
    return { ...session, index, playing: true };
}

/** 盤に出している読み筋と同じものか。 */
export const isSameStudyPv = (
    a: { nodeId: string; pv: readonly string[] },
    b: { nodeId: string; pv: readonly string[] },
): boolean => a.nodeId === b.nodeId && a.pv.join(" ") === b.pv.join(" ");

/** 読み筋の中の局面を盤に出す形にする。開いた局面から移っていれば null。 */
export function resolveStudyPvWalk(
    session: StudyPvSession | null,
    tree: KifuTree,
    currentNodeId: string,
    notation: MoveDisplayNotation,
): StudyPvWalk | null {
    if (!session || session.fromNodeId !== currentNodeId) return null;
    const { request, moves, positions, index } = session;
    const base = tree.nodes.get(request.nodeId);
    if (!base) return null;
    const played = index > 0 ? moves[index - 1] : null;
    const before = index > 1 ? moves[index - 2] : base.usiMove;
    const from = positions[Math.max(0, index - 1)];
    const pathMoves = studyPathTo(tree, base.id).flatMap((id) => tree.nodes.get(id)?.usiMove ?? []);
    return {
        ...session,
        score: request.score,
        position: positions[index],
        ply: base.ply + index,
        lastUsi: played ?? base.usiMove,
        lastLabel:
            played &&
            formatRecordMove(
                notation,
                played,
                from.turn,
                from.board,
                (before && parseToSquare(before)) || undefined,
            ),
        movesFromRoot: [...pathMoves, ...moves.slice(0, index)],
    };
}
