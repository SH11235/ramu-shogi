import {
    applyMoveWithState,
    deriveLastMove,
    isKingInCheck,
    type LastMove,
    type PositionState,
    parseStudySfen,
} from "@shogi/app-core";

/** 詰将棋 1 問。`line` は攻め方と受け方が交互に並ぶ正解手順 (USI) */
export interface TsumeProblem {
    sfen: string;
    line: readonly string[];
    /** 攻め方の手番ごとの、詰まない王手とその逃れ方 */
    escapes: readonly ReadonlyMap<string, string>[];
}

/**
 * 手番と進み具合。
 * - attack: 攻め方が指す番
 * - defend: 正解の手に受け方が応じる前
 * - wrong: 詰まない王手を指した直後。このあと受け方が逃れる
 * - escaped: 受け方が逃れた。1 手戻して続ける
 * - noCheck: 王手でない手を指した。1 手戻して続ける
 * - solved: 詰んだ
 */
type TsumePhase = "attack" | "defend" | "wrong" | "escaped" | "noCheck" | "solved";

export interface TsumePlayState {
    phase: TsumePhase;
    position: PositionState;
    /** 正解手順を何手進んだか */
    ply: number;
    lastMove: LastMove | undefined;
    /** 誤った手の前の局面へ戻すための控え */
    before: Pick<TsumePlayState, "position" | "lastMove"> | null;
    /** 誤った王手への応手 */
    reply: string | null;
}

/** `正解手順|攻め方の手番ごとの逃れ方` を含む、1 問 1 行の書式を読む */
export function parseTsumeProblem(text: string): TsumeProblem {
    const [sfen, line, escapes] = text.split("|");
    return {
        sfen,
        line: line.split(" "),
        escapes: escapes.split("/").map(
            (node) =>
                new Map(
                    node
                        .split(" ")
                        .filter(Boolean)
                        .map((pair) => pair.split(":") as [string, string]),
                ),
        ),
    };
}

/** `parseTsumeProblem` の書式のまま、盤の左右を入れ替える */
export function mirrorTsumeProblem(text: string): string {
    const [sfen, line, escapes] = text.split("|");
    const [board, ...rest] = sfen.split(" ");
    const mirroredBoard = board
        .split("/")
        .map((rank) => (rank.match(/\+?[A-Za-z]|\d/g) ?? []).reverse().join(""))
        .join("/");
    const mirrorMoves = (moves: string) =>
        moves.replace(/[1-9](?=[a-i])/g, (file) => String(10 - Number(file)));
    return [[mirroredBoard, ...rest].join(" "), mirrorMoves(line), mirrorMoves(escapes)].join("|");
}

export function startTsume(problem: TsumeProblem): TsumePlayState {
    return {
        phase: "attack",
        position: parseStudySfen(problem.sfen),
        ply: 0,
        lastMove: undefined,
        before: null,
        reply: null,
    };
}

function advance(position: PositionState, move: string) {
    const applied = applyMoveWithState(position, move);
    if (!applied.ok) throw new Error(`詰将棋の手を指せません: ${move} (${applied.error})`);
    return { position: applied.next, lastMove: deriveLastMove(move) };
}

/** 正解手順を順に進めた局面。0 番目は問題図で、n 番目は n 手目を指したところ */
export function solutionStates(
    problem: TsumeProblem,
): readonly Pick<TsumePlayState, "position" | "lastMove">[] {
    const states: Pick<TsumePlayState, "position" | "lastMove">[] = [startTsume(problem)];
    for (const move of problem.line) states.push(advance(states[states.length - 1].position, move));
    return states;
}

/** 攻め方の合法手 `move` を指す。攻め方の番でなければ何もしない */
export function attack(problem: TsumeProblem, state: TsumePlayState, move: string): TsumePlayState {
    if (state.phase !== "attack") return state;
    const moved = { ...state, ...advance(state.position, move) };
    if (move === problem.line[state.ply]) {
        const ply = state.ply + 1;
        return { ...moved, ply, phase: ply === problem.line.length ? "solved" : "defend" };
    }
    const before = { position: state.position, lastMove: state.lastMove };
    if (!isKingInCheck(moved.position)) return { ...moved, before, phase: "noCheck" };
    const reply = problem.escapes[state.ply / 2]?.get(move) ?? null;
    return { ...moved, before, reply, phase: reply ? "wrong" : "escaped" };
}

/** 受け方の番なら 1 手応じる */
export function respond(problem: TsumeProblem, state: TsumePlayState): TsumePlayState {
    if (state.phase === "defend") {
        return {
            ...state,
            ...advance(state.position, problem.line[state.ply]),
            ply: state.ply + 1,
            phase: "attack",
        };
    }
    if (state.phase === "wrong" && state.reply) {
        return { ...state, ...advance(state.position, state.reply), phase: "escaped" };
    }
    return state;
}

/** 誤った手を指す前に戻す */
export function takeBack(state: TsumePlayState): TsumePlayState {
    if (!state.before) return state;
    return { ...state, ...state.before, before: null, reply: null, phase: "attack" };
}
