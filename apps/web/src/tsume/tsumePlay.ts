import {
    applyMoveWithState,
    deriveLastMove,
    isCheckmate,
    isKingInCheck,
    type LastMove,
    type PositionState,
    parseStudySfen,
} from "@shogi/app-core";
import { chooseDefense } from "./tsumeDefense";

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
 * - defend: 受け方が応じる前
 * - solved: 正解手順で詰んだ
 * - strayMate: 正解手順を外れた後に詰んだ。受け方は最善の受けとは限らないので、正解にしない
 */
type TsumePhase = "attack" | "defend" | "solved" | "strayMate";

type TsumeSnapshot = Pick<TsumePlayState, "position" | "lastMove" | "ply" | "missed">;

export interface TsumePlayState {
    phase: TsumePhase;
    position: PositionState;
    /** 正解手順を何手進んだか */
    ply: number;
    lastMove: LastMove | undefined;
    /** 正解手順を外れたか。外れた後も、王手が続く限り指し続けられる */
    missed: boolean;
    /** 攻め方が指した手ごとの、指す前の局面 */
    past: readonly TsumeSnapshot[];
    /** 外れた王手に、問題のデータが決めている応手 */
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
        missed: false,
        past: [],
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

/** 攻め方の合法手 `move` が王手になるか */
export function givesCheck(position: PositionState, move: string): boolean {
    return isKingInCheck(advance(position, move).position);
}

/** 攻め方の王手 `move` を指す。攻め方の番でなければ何もしない */
export function attack(problem: TsumeProblem, state: TsumePlayState, move: string): TsumePlayState {
    if (state.phase !== "attack") return state;
    const { position, lastMove, ply: before, missed } = state;
    const moved = {
        ...state,
        ...advance(position, move),
        past: [...state.past, { position, lastMove, ply: before, missed }],
    };
    if (!missed && move === problem.line[before]) {
        const ply = before + 1;
        return { ...moved, ply, phase: ply === problem.line.length ? "solved" : "defend" };
    }
    return {
        ...moved,
        missed: true,
        reply: missed ? null : (problem.escapes[before / 2]?.get(move) ?? null),
        phase: isCheckmate(moved.position) ? "strayMate" : "defend",
    };
}

/** 受け方の番なら 1 手応じる */
export function respond(problem: TsumeProblem, state: TsumePlayState): TsumePlayState {
    if (state.phase !== "defend") return state;
    if (!state.missed) {
        return {
            ...state,
            ...advance(state.position, problem.line[state.ply]),
            ply: state.ply + 1,
            phase: "attack",
        };
    }
    const reply = state.reply ?? chooseDefense(state.position);
    if (!reply) return state;
    return { ...state, ...advance(state.position, reply), reply: null, phase: "attack" };
}

/** 指した手を、攻め方の 1 手分だけ戻す */
export function takeBack(state: TsumePlayState): TsumePlayState {
    const before = state.past[state.past.length - 1];
    if (!before) return state;
    return { ...state, ...before, past: state.past.slice(0, -1), reply: null, phase: "attack" };
}
