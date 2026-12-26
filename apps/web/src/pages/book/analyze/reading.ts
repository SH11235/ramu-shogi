import type { StudyScore } from "@shogi/app-core";
import type { BookLine, BookMove } from "@shogi/book-client";

/** 検討が読んだ 1 手。 */
export interface ReadMove {
    usi: string;
    /** プラスが先手良し。 */
    score: StudyScore;
    depth: number;
    /** `usi` の後に続く読み筋。 */
    pv: string[];
}

/** ある局面を読んだ結果。 */
export interface Reading {
    /** 手数を含まない SFEN。 */
    sfen: string;
    depth: number;
    /** 良い順。 */
    moves: ReadMove[];
    /** まだ読み続けている。 */
    running: boolean;
}

/** 画面に出している並び。 */
export interface ReadList {
    source: Reading;
    /** 選んでいる行の手。 */
    picked: string | null;
    moves: ReadMove[];
}

/**
 * 届いた結果に、値と並びを一緒に替える。
 * 行を選んでいる間は、押すボタンが別の手を指さないように並びだけ残し、選んだ手は候補から落ちても消さない。
 */
export function settleList(
    list: ReadList | null,
    reading: Reading,
    picked: string | null,
): ReadList {
    if (list?.source === reading && list.picked === picked) return list;
    if (picked === null || list?.source.sfen !== reading.sfen) {
        return { source: reading, picked, moves: reading.moves };
    }
    const latest = new Map(reading.moves.map((move) => [move.usi, move]));
    const kept = list.moves.flatMap(
        (move) => latest.get(move.usi) ?? (move.usi === picked ? move : []),
    );
    for (const { usi } of kept) latest.delete(usi);
    return { source: reading, picked, moves: [...kept, ...latest.values()] };
}

export interface AnalysisRow {
    usi: string;
    read: ReadMove | null;
    book: BookMove | null;
}

/** 検討が読んだ手を先に、残りの候補手を定跡の順で続ける。 */
export function analysisRows(read: readonly ReadMove[], book: readonly BookMove[]): AnalysisRow[] {
    const usis = new Set([...read, ...book].map(({ usi }) => usi));
    return [...usis].map((usi) => ({
        usi,
        read: read.find((move) => move.usi === usi) ?? null,
        book: book.find((move) => move.usi === usi) ?? null,
    }));
}

/** 詰みを評価値にしたときの、詰まされる手数 0 の値。 */
const MATE_VALUE = 32000;

/** 定跡に入れる評価値。プラスが先手良し。 */
export function bookValueOf(score: StudyScore): number {
    if (score.kind === "cp") return Math.round(score.value);
    const value = MATE_VALUE - (score.plies ?? 0);
    return score.winner === "sente" ? value : -value;
}

interface Place {
    line: BookLine;
    ply: number;
}

/** 2 つの局面が 1 本の手順の上にあるか。手を進める・戻す・候補手を選ぶのどれかなら真。 */
export function onOnePath(from: Place, to: Place): boolean {
    const { start, startPly } = from.line;
    if (start !== to.line.start || startPly !== to.line.startPly) return false;
    const shared = Math.min(from.ply, to.ply) - startPly;
    return from.line.moves.slice(0, shared).every((move, i) => move === to.line.moves[i]);
}
