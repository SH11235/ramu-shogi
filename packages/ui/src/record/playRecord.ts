/**
 * 対局画面（`screen="play"`）の 1 局の記録。指しかけの対局を続きから指すためと、終わった対局を一覧に
 * 残すために、画面の外（端末の保存領域）へ渡す形。保存の仕方は受け取る側が決める。
 */

import {
    addMoves,
    applyMoveAllowingStudyPass,
    createKifuTree,
    type GameResult,
    getPositionService,
    type KifuTree,
    type MoveSearchStats,
    type NnueSelection,
    type Player,
    validatePositionLine,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ClockSettings } from "../components/shogi-match/hooks/useClockManager";
import type {
    EngineSearchLimits,
    EngineThreadSettings,
    SideSetting,
} from "../components/shogi-match/types";
import { buildPassRightsOptionForLegalMoves } from "../components/shogi-match/utils/passRightsSettings";

export interface PlayRecordMove {
    usi: string;
    elapsedMs?: number;
    /** AI がこの手を決めたときの読み */
    search?: MoveSearchStats;
}

export interface PlayRecord {
    id: string;
    /** 対局を始めた時刻（Unix ミリ秒） */
    startedAt: number;
    startSfen: string;
    moves: PlayRecordMove[];
    /** この対局が何手目から始まったか（引き継いだ棋譜の途中から始めた対局は 0 でない） */
    startPly: number;
    sides: Record<Player, SideSetting>;
    /** 棋譜に書く対局者の名前 */
    players: Record<Player, string>;
    nnue: Record<Player, NnueSelection>;
    timeSettings: ClockSettings;
    searchLimits: EngineSearchLimits;
    engineThreads: EngineThreadSettings;
    /** 残り時間 */
    clocks: Record<Player, { mainMs: number; byoyomiMs: number }>;
    hintCount: number;
    /** 終局の結果。指しかけなら null */
    result: GameResult | null;
}

const PLAYERS: readonly Player[] = ["sente", "gote"];

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
    typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;
const isPlayer = (value: unknown): value is Player => value === "sente" || value === "gote";
const forBoth = (value: unknown, check: (side: unknown) => boolean): boolean =>
    isFields(value) && PLAYERS.every((side) => check(value[side]));

const isResult = (value: unknown): boolean => {
    if (value === null) return true;
    if (!isFields(value) || !isFields(value.reason) || !isCount(value.totalMoves)) return false;
    if (value.winner !== null && !isPlayer(value.winner)) return false;
    switch (value.reason.kind) {
        case "repetition":
            return true;
        case "win_declaration":
            return isPlayer(value.reason.winner);
        case "time_expired":
        case "resignation":
        case "checkmate":
        case "perpetual_check":
            return isPlayer(value.reason.loser);
        default:
            return false;
    }
};

const isMove = (value: unknown): boolean =>
    isFields(value) &&
    typeof value.usi === "string" &&
    (value.elapsedMs === undefined || isCount(value.elapsedMs)) &&
    (value.search === undefined || isFields(value.search));

const isSearchLimit = (value: unknown): boolean => {
    if (!isFields(value)) return false;
    return (
        value.kind === "clock" ||
        (value.kind === "nodes" && isCount(value.nodes)) ||
        (value.kind === "depth" && isCount(value.depth))
    );
};

/** 保存してあった値を確かめる。欠けている・形が違うものは null（途中まで直して使わない）。 */
export function parsePlayRecord(value: unknown): PlayRecord | null {
    if (!isFields(value)) return null;
    const valid =
        typeof value.id === "string" &&
        isCount(value.startedAt) &&
        typeof value.startSfen === "string" &&
        Array.isArray(value.moves) &&
        value.moves.every(isMove) &&
        isCount(value.startPly) &&
        value.startPly <= value.moves.length &&
        forBoth(
            value.sides,
            (side) =>
                isFields(side) &&
                (side.role === "human" || side.role === "engine") &&
                (side.engineId === undefined || typeof side.engineId === "string"),
        ) &&
        forBoth(value.players, (name) => typeof name === "string") &&
        forBoth(
            value.nnue,
            (selection) =>
                isFields(selection) &&
                (selection.presetKey === null || typeof selection.presetKey === "string") &&
                (selection.nnueId === null || typeof selection.nnueId === "string"),
        ) &&
        forBoth(
            value.timeSettings,
            (time) =>
                isFields(time) &&
                isCount(time.mainMs) &&
                isCount(time.byoyomiMs) &&
                isCount(time.incrementMs) &&
                typeof time.enabled === "boolean",
        ) &&
        forBoth(value.searchLimits, isSearchLimit) &&
        forBoth(value.engineThreads, isCount) &&
        forBoth(
            value.clocks,
            (clock) => isFields(clock) && isCount(clock.mainMs) && isCount(clock.byoyomiMs),
        ) &&
        isCount(value.hintCount) &&
        isResult(value.result);
    return valid ? (value as unknown as PlayRecord) : null;
}

/** 画面に出す対局者の名前（表示言語に合わせる）。 */
export function playRecordNames({
    sides,
    players,
    nnue,
}: Pick<PlayRecord, "sides" | "players" | "nnue">): Record<Player, string> {
    const bothHumans = PLAYERS.every((side) => sides[side].role === "human");
    const nameOf = (side: Player): string => {
        if (sides[side].role === "human") {
            if (!bothHumans) return t("match.matchConditions.youLabel");
            return t(side === "sente" ? "common.senteLabel" : "common.goteLabel");
        }
        const usesFile = nnue[side].presetKey !== null || nnue[side].nnueId !== null;
        return usesFile ? players[side] : t("match.playerBar.lightweightAiLabel");
    };
    return { sente: nameOf("sente"), gote: nameOf("gote") };
}

/** 記録から棋譜の木を作る（読み・消費時間つき、最後の手を開いた状態）。指せない手があれば投げる。 */
export async function playRecordTree(
    record: Pick<PlayRecord, "startSfen" | "moves">,
): Promise<KifuTree> {
    const service = getPositionService();
    const usiMoves = record.moves.map(({ usi }) => usi);
    if (usiMoves.length > 0) {
        const checked = await validatePositionLine(
            service,
            record.startSfen,
            usiMoves,
            buildPassRightsOptionForLegalMoves(undefined, usiMoves, record.startSfen),
        );
        if (checked.error || checked.appliedCount !== usiMoves.length) {
            throw new Error(`Illegal move ${usiMoves[checked.appliedCount]} in a saved game`);
        }
    }
    let position = await service.parseSfen(record.startSfen);
    const tree = createKifuTree(position, record.startSfen);
    const moves = [];
    for (const { usi, elapsedMs, search } of record.moves) {
        const applied = applyMoveAllowingStudyPass(position, usi, { validateTurn: false });
        if (!applied.ok) throw new Error(`Cannot replay ${usi} in a saved game`);
        position = applied.next;
        moves.push({ move: usi, next: position, options: { elapsedMs, searchStats: search } });
    }
    return addMoves(tree, moves);
}
