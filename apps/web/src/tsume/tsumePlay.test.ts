import {
    applyMoveWithState,
    isCheckmate,
    isKingInCheck,
    listLegalMoves,
    type PositionState,
} from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import {
    attack,
    mirrorTsumeProblem,
    parseTsumeProblem,
    respond,
    startTsume,
    type TsumeProblem,
    takeBack,
} from "./tsumePlay";

const files = import.meta.glob<string[][]>("./problems/*.json", {
    eager: true,
    import: "default",
});
const days = Object.values(files).flat();
const [sample] = days[0];

describe("解く流れ", () => {
    const problem = parseTsumeProblem(sample);

    it("正解の手には受け方が応じ、最後の手で詰みになる", () => {
        let state = startTsume(problem);
        for (let ply = 0; ply < problem.line.length; ply += 2) {
            expect(state.phase).toBe("attack");
            state = attack(problem, state, problem.line[ply]);
            if (state.phase === "defend") state = respond(problem, state);
        }
        expect(state.phase).toBe("solved");
    });

    it("詰まない王手には受け方が逃れ、そのまま指し続けても、1 手ずつ戻せる", () => {
        const start = startTsume(problem);
        const [wrong, evasion] = [...problem.escapes[0]][0];
        const checked = attack(problem, start, wrong);
        expect(checked).toMatchObject({ phase: "defend", missed: "noMate" });
        const escaped = respond(problem, checked);
        expect(escaped.phase).toBe("attack");
        expect(escaped.lastMove?.to).toBe(evasion.slice(2, 4));

        const [move] = listLegalMoves(escaped.position);
        const continued = respond(problem, attack(problem, escaped, move));
        expect(continued).toMatchObject({ phase: "attack", ply: 0 });
        expect(continued.position.turn).toBe("sente");
        expect(takeBack(continued)).toEqual(escaped);
        expect(takeBack(takeBack(continued))).toEqual(start);
    });

    it("王手でない手にも受け方が応じ、戻すと指す前の局面になる", () => {
        const start = startTsume(problem);
        const quiet = listLegalMoves(start.position).find(
            (move) => move !== problem.line[0] && !problem.escapes[0].has(move),
        );
        const state = attack(problem, start, quiet ?? "");
        expect(state).toMatchObject({ phase: "defend", missed: "notCheck" });
        const replied = respond(problem, state);
        expect(replied.phase).toBe("attack");
        expect(replied.position.turn).toBe("sente");
        expect(takeBack(replied)).toEqual(start);
    });

    it("外れた後は、正解手順と同じ手を指しても解いたことにしない", () => {
        const start = startTsume(problem);
        const [wrong] = problem.escapes[0].keys();
        let state = respond(problem, attack(problem, start, wrong));
        for (let i = 0; i < 4 && state.phase === "attack"; i++) {
            const moves = listLegalMoves(state.position);
            const move = problem.line.find((next) => moves.includes(next)) ?? moves[0];
            state = respond(problem, attack(problem, state, move));
            expect(state.phase).not.toBe("solved");
            expect(state.missed).not.toBeNull();
        }
    });
});

/** 王手を受けた側が `move` を指して王手を外せるか */
function evades(position: PositionState, move: string): boolean {
    const { ok, next } = applyMoveWithState(position, move);
    return ok && !isKingInCheck({ ...next, turn: position.turn });
}

/** 問題が画面の前提 (王手の連続・最後は詰み・王手はすべて応手を持つ) を満たさない点 */
function faults(problem: TsumeProblem): string[] {
    const found: string[] = [];
    let state = startTsume(problem);
    for (const [ply, move] of problem.line.entries()) {
        const legal = listLegalMoves(state.position);
        if (!legal.includes(move)) return [...found, `${move} は指せない`];
        if (ply % 2 === 1) {
            state = respond(problem, state);
            continue;
        }
        for (const other of legal.filter((candidate) => candidate !== move)) {
            const tried = attack(problem, state, other);
            const isCheck = isKingInCheck(tried.position);
            const reply = problem.escapes[ply / 2].get(other);
            if (isCheck !== (reply !== undefined)) found.push(`${other} の応手が合わない`);
            if (reply && !evades(tried.position, reply)) {
                found.push(`${other} への ${reply} は指せない`);
            }
        }
        state = attack(problem, state, move);
        if (!isKingInCheck(state.position)) found.push(`${move} は王手でない`);
    }
    if (!isCheckmate(state.position)) found.push("詰んでいない");
    if (Object.keys(state.position.hands.sente).length > 0) found.push("駒が余る");
    return found;
}

describe("出題データ", () => {
    it("どの日も 3・5・7 手詰を 1 問ずつ持つ", () => {
        for (const day of days) {
            expect(day.map((text) => parseTsumeProblem(text).line.length)).toEqual([3, 5, 7]);
        }
        expect(new Set(days.flat()).size).toBe(days.length * 3);
    });

    // 1 つにまとめると、混んだ機械で時間切れになる
    const starts = Array.from({ length: Math.ceil(days.length / 30) }, (_, i) => i * 30);
    it.each(starts)(
        "%i 日目からの 30 日分が画面の前提を満たす",
        (start) => {
            const broken = days
                .slice(start, start + 30)
                .flat()
                .map((text) => ({ text, faults: faults(parseTsumeProblem(text)) }))
                .filter((result) => result.faults.length > 0);
            expect(broken).toEqual([]);
        },
        60_000,
    );

    it("左右を入れ替えた問題も、間違えた王手への応手まで揃う", () => {
        const broken = days
            .filter((_, day) => day % 29 === 0)
            .flat()
            .map((text) => ({ text, faults: faults(parseTsumeProblem(mirrorTsumeProblem(text))) }))
            .filter((result) => result.faults.length > 0);
        expect(broken).toEqual([]);
    }, 60_000);
});
