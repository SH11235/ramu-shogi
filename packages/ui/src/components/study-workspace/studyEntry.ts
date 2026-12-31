/**
 * 研究ノートへの入口（棋譜を見ている画面から「研究ノートで開く」）。Web / Desktop 共通。
 *
 * 同じ元棋譜のノートが既にあればそれを開き、無ければ新しく作る。作ったノートはまず
 * 端末の中に保存され、ログイン中ならクラウドへも送られる。
 *
 * 保存層（同期エンジン）と API は呼び出し側が渡す（ui は保存層に依存しない）。ここでは、
 * 使う分だけの形（`StudyEntrySync` / `StudyEntryApi`）で受け取る。
 */

import {
    createStudyDocumentFromCsa,
    createStudyDocumentFromKifuTree,
    createStudyDocumentFromMoves,
    createStudyDocumentFromSelfplayGame,
    generateStudyId,
    getPositionService,
    isStudyUsiMove,
    type KifuTree,
    normalizeStudyStartSfen,
    parseStudySfen,
    STANDARD_STUDY_RULES,
    STUDY_HIRATE_SFEN,
    STUDY_LIMITS,
    STUDY_MAX_PASSES_PER_SIDE,
    type StudyDocument,
    StudyLimitError,
    type StudyMeta,
    type StudyOrigin,
    studyChildNodeId,
    studyLineFitsPassLimit,
    studyPassRightsForLine,
    studyRootNodeId,
    validatePositionLine,
    validateStudyDocument,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { RshogiGame } from "@shogi/match-client";
import { matchingMoveElapsedMs, savedMoveElapsedMs } from "../online-game-state";
import { savedGameEndReason } from "../online-game-view/gameResultText";
import { resolveRshogiVenue } from "../rshogi-csa-venue";
import { formatKifEnding } from "../shogi-match/utils/kifEnding";
import { formatKifEndingLines, formatRejectedMoveInLine } from "../shogi-match/utils/kifFormat";
import { buildKifTree, getKifuLeafLines } from "../shogi-match/utils/kifTree";
import { studyErrorText } from "./studyErrorText";
import { explainImportError, type StudyKifuSource, studyStartPositionError } from "./studyImport";

/** 入口が使う、同期エンジンの口（`@shogi/study-client` の `StudySync` が満たす）。 */
interface StudyEntrySync {
    findLocalByOrigin(origin: StudyOrigin): Promise<string | null>;
    /** ログイン中のセッション。未ログインなら null。 */
    getSession(): unknown;
    /** `requiredOwner` を渡したら、そのユーザーのノートとしてしか作らない（できなければ例外）。 */
    createStudy(
        doc: StudyDocument,
        options?: { requiredOwner?: string; shouldCreate?: () => boolean },
    ): Promise<unknown>;
    /**
     * 何局もまとめて作る取り込みが途中で失敗したとき、作ったノートを消すのに使う。
     * 1 件ずつ開く・作る入口では要らないので省略できる。無ければ、作ったノートは消せずに残り、その件数を知らせる。
     */
    deleteStudy?(studyId: string): Promise<void>;
}

/** 入口が使う、API の口（`@shogi/study-client` の `StudyApi` が満たす）。 */
interface StudyEntryApi {
    list(query: {
        originKind: StudyOrigin["kind"];
        originRef: string;
        limit: number;
    }): Promise<
        { ok: true; data: { studies: Array<{ id: string }> } } | { ok: false; status: number }
    >;
}

export interface StudyEntryDeps {
    sync: StudyEntrySync;
    /** クラウドにある同じ元棋譜のノートを探すのに使う。渡さなければ探さない（ログインの無い環境）。 */
    api?: StudyEntryApi;
    /** クラウドへの問い合わせでセッション切れ（401）が分かったときに呼ぶ。 */
    onUnauthorized?: () => void;
    /**
     * 保存を始める直前に呼び、false なら保存せずに `StudyCreationCancelledError` を投げる
     * （棋譜を確かめている間に、取り込みの画面を閉じられたとき）。
     */
    shouldCreate?: () => boolean;
}

/** 保存を始める前に取り込みをやめた（`shouldCreate` が false を返した）。 */
export class StudyCreationCancelledError extends Error {
    constructor() {
        super("ノートを作るのをやめました");
        this.name = "StudyCreationCancelledError";
    }
}

// 棋譜の中身を理由に断った失敗。保存の失敗と分けて数えられるよう、エラーの型と文面は変えずに印だけ付ける。
// 手順を確かめる処理そのものが動かなかった失敗（局面の WASM を読めないなど）が原因なら、棋譜の問題ではないので付けない
const rejectedKifuErrors = new WeakSet<object>();
const replayFailures = new WeakSet<object>();
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const rejectKifu = (error: unknown, cause: unknown = error): unknown => {
    if (isObject(error) && !(isObject(cause) && replayFailures.has(cause))) {
        rejectedKifuErrors.add(error);
    }
    return error;
};

/** 指せない手・成り立たない局面・上限超えなど、棋譜の中身を理由にノートを作らなかった失敗か。 */
export const isStudyKifuRejection = (error: unknown): boolean =>
    isObject(error) && rejectedKifuErrors.has(error);

const assertShouldCreate = (deps: Pick<StudyEntryDeps, "shouldCreate">): void => {
    if (deps.shouldCreate && !deps.shouldCreate()) throw new StudyCreationCancelledError();
};

/**
 * 保存層の書き込みの直前（持ち主を確かめたあと）にも `shouldCreate` を確かめて保存する。
 * そこでやめたら `StudyCreationCancelledError` にする。
 */
async function createGated(
    sync: StudyEntrySync,
    doc: StudyDocument,
    options: { requiredOwner?: string; shouldCreate?: () => boolean },
): Promise<void> {
    let cancelled = false;
    const { shouldCreate } = options;
    const gate = shouldCreate
        ? () => {
              cancelled = !shouldCreate();
              return !cancelled;
          }
        : undefined;
    try {
        await sync.createStudy(doc, {
            ...(options.requiredOwner !== undefined
                ? { requiredOwner: options.requiredOwner }
                : {}),
            ...(gate ? { shouldCreate: gate } : {}),
        });
    } catch (error) {
        if (cancelled) throw new StudyCreationCancelledError();
        throw error;
    }
}

interface OpenOrCreateStudyOptions extends StudyEntryDeps {
    origin: StudyOrigin;
    /** 作るノートの持ち主をこのユーザーに限る（別のノートの写しを、別のアカウントに渡さない）。 */
    requiredOwner?: string;
    /** 新しく作るときだけ呼ばれる。渡された ID で文書を作る。 */
    build: (studyId: string) => StudyDocument;
}

let pendingImportNotice: { studyId: string; text: string } | null = null;
const IMPORT_ORIGIN: StudyOrigin = { kind: "paste", ref: null };

export function takeStudyImportNotice(studyId: string): string | null {
    if (pendingImportNotice?.studyId !== studyId) return null;
    const { text } = pendingImportNotice;
    pendingImportNotice = null;
    return text;
}

export interface OpenOrCreateStudyResult {
    studyId: string;
    /** 既にあったノートを開いた。 */
    existing: boolean;
}

/**
 * 同じ元棋譜のノートを探し、無ければ作る。
 *
 * 探す順は、端末の中 → （ログイン中なら）クラウド。クラウドに問い合わせられなかった
 * ときは新しく作る（あとでサーバーが同じ元棋譜のノートを返したら、同期エンジンが
 * 成果をそのノートへ統合する）。貼り付けた棋譜（`paste`）は毎回新しく作る。
 */
export async function openOrCreateStudy({
    origin,
    build,
    sync,
    api,
    onUnauthorized,
    requiredOwner,
    shouldCreate,
}: OpenOrCreateStudyOptions): Promise<OpenOrCreateStudyResult> {
    if (origin.kind !== "paste" && origin.ref !== null) {
        const localId = await sync.findLocalByOrigin(origin);
        if (localId !== null) return { studyId: localId, existing: true };
        if (api && sync.getSession() !== null) {
            const listed = await api.list({
                originKind: origin.kind,
                originRef: origin.ref,
                limit: 1,
            });
            // セッション切れなら、ログイン状態を取り直してもらう（ノートは新しく作って続ける）。
            if (!listed.ok && listed.status === 401) onUnauthorized?.();
            const found = listed.ok ? listed.data.studies[0] : undefined;
            if (found) return { studyId: found.id, existing: true };
        }
    }
    let doc: StudyDocument;
    try {
        doc = build(generateStudyId());
        explainLimits(doc);
    } catch (error) {
        throw rejectKifu(explainImportError(error), error);
    }
    return saveNewStudy(doc, { sync, requiredOwner, shouldCreate });
}

async function saveNewStudy(
    doc: StudyDocument,
    deps: Pick<StudyEntryDeps, "sync" | "shouldCreate"> & { requiredOwner?: string },
): Promise<OpenOrCreateStudyResult> {
    assertShouldCreate(deps);
    await createGated(deps.sync, doc, deps);
    return { studyId: doc.id, existing: false };
}

/**
 * 作る前に、上限に収まっているか確かめる。超えていれば、どの上限かを説明して作らない
 * （作っても、クラウドに保存できないノートになるため）。
 */
function explainLimits(doc: StudyDocument): void {
    try {
        validateStudyDocument(doc);
    } catch (error) {
        throw explainImportError(error);
    }
}

/** 開始局面からの手順を、ルールどおりに再生できるか確かめる関数（既定は共通の PositionService）。 */
type ReplayMovesStrict = (
    sfen: string,
    moves: string[],
    options?: { passRights?: { sente: number; gote: number } },
) => Promise<{ applied: string[]; error?: string }>;

export interface StudyImportDeps extends StudyEntryDeps {
    replayMovesStrict?: ReplayMovesStrict;
}

/**
 * 貼り付けた棋譜の手順が、開始局面から実際に指せるかを確かめる。
 *
 * `createStudyDocumentFromMoves` は「駒がそこにあるか」程度しか見ない（歩を飛び越える角なども
 * 通ってしまう）ので、信頼できない入力は先にここを通す。指せない手があれば、何手目かを添えて断る。
 *
 * 開始局面は、手順の前に局面として成り立つこと（`studyStartPositionError`）を確かめる。指し手が無いとき
 * （局面だけのノート）は、手順の再生では局面を確かめられないので、続けて局面を読み込ませる。
 */
async function assertLegalLine(
    startSfen: string,
    moves: readonly string[],
    replay: ReplayMovesStrict | undefined,
): Promise<void> {
    const run = async (...args: Parameters<ReplayMovesStrict>) => {
        try {
            if (replay) {
                const result = await replay(...args);
                return { appliedCount: result.applied.length, error: result.error };
            }
            return await validatePositionLine(getPositionService(), ...args);
        } catch (error) {
            const failure = isObject(error) ? error : new Error(String(error));
            replayFailures.add(failure);
            throw failure;
        }
    };
    const reason = studyStartPositionError(startSfen);
    if (reason) throw new Error(t("study.import.invalidPositionError", { reason }));
    if (moves.length === 0) {
        const loaded = await run(startSfen, []);
        if (loaded.error) throw new Error(t("study.entry.unreadablePositionError"));
        return;
    }
    if (!studyLineFitsPassLimit(startSfen, moves)) {
        throw new Error(t("study.entry.tooManyPassesError", { count: STUDY_MAX_PASSES_PER_SIDE }));
    }
    // パスを含む手順は、パス権を有効にしないと再生できない（回数の決め方は `studyPassRightsForLine`）。
    const passRights = studyPassRightsForLine(startSfen, moves);
    const result = await run(startSfen, [...moves], passRights ? { passRights } : undefined);
    if (result.appliedCount >= moves.length && !result.error) return;
    const index = Math.min(result.appliedCount, moves.length - 1);
    throw new Error(
        t("study.entry.illegalMoveError", {
            ply: index + 1,
            move: formatRejectedMoveInLine(
                parseStudySfen(normalizeStudyStartSfen(startSfen)),
                moves,
                index,
            ),
        }),
    );
}

const RESULT_BY_WINNER = { sente: "WIN_BLACK", gote: "WIN_WHITE" } as const;

const isoTimestamp = (milliseconds: number | undefined): string | null =>
    milliseconds === undefined ? null : new Date(milliseconds).toJSON();

/** rshogi viewer の棋譜（Floodgate・大会・自己対局）のメタ情報を、研究ノートのメタにする。 */
function rshogiGameMeta(game: RshogiGame): StudyMeta {
    const { meta } = game;
    const result = meta.result?.winner ? RESULT_BY_WINNER[meta.result.winner] : undefined;
    const playedAt = isoTimestamp(meta.startedAtMs);
    const finishedAt = isoTimestamp(meta.endedAtMs);
    const venue = resolveRshogiVenue(meta.source)?.label;
    return {
        blackName: meta.senteName,
        whiteName: meta.goteName,
        ...(playedAt ? { playedAt } : {}),
        ...(finishedAt ? { finishedAt } : {}),
        ...(venue ? { venue } : {}),
        ...(meta.event ? { event: meta.event } : {}),
        ...(result ? { result } : {}),
    };
}

/** rshogi viewer の単局から研究ノートを開く（対局時の評価値を `source` として取り込む）。 */
export function openStudyFromRshogiGame(
    game: RshogiGame,
    deps: StudyEntryDeps,
): Promise<OpenOrCreateStudyResult> {
    return openOrCreateStudy({
        ...deps,
        origin: { kind: "rshogi_csa", ref: game.meta.gameId },
        build: (id) =>
            createStudyDocumentFromCsa({
                id,
                csa: game.csa,
                origin: { kind: "rshogi_csa", ref: game.meta.gameId },
                title: `${game.meta.senteName} 対 ${game.meta.goteName}`,
                meta: rshogiGameMeta(game),
            }),
    });
}

export async function openStudyFromViewerPosition(
    game: RshogiGame,
    position: { sfen: string; moves: readonly string[] },
    deps: StudyEntryDeps,
): Promise<OpenOrCreateStudyResult & { viewerNodeId: string }> {
    const rootId = studyRootNodeId(normalizeStudyStartSfen(position.sfen), STANDARD_STUDY_RULES);
    const viewerNodeId = position.moves.reduce(studyChildNodeId, rootId);
    return { ...(await openStudyFromRshogiGame(game, deps)), viewerNodeId };
}

export interface GameRecordForStudy {
    id: string | null;
    source?: string;
    initialSfen: string;
    moves: string[];
    participants: Array<{ seat: "b" | "w" | null; displayNameSnapshot: string }>;
    startedAt: string | null;
    finishedAt?: string | null;
    metadata?: unknown;
    result: { winner: "b" | "w" | null; reason: string } | null;
}

export function canOpenGameRecordAsStudy(
    game: Pick<GameRecordForStudy, "moves" | "initialSfen"> & {
        status?: string;
        result?: GameRecordForStudy["result"];
    },
): boolean {
    if (!game.moves.length) {
        return (
            (game.status === "finished" || game.status === "aborted") &&
            !!game.result &&
            !studyStartPositionError(game.initialSfen)
        );
    }
    return (
        game.moves.every((move) => isStudyUsiMove(move)) &&
        studyLineFitsPassLimit(game.initialSfen, game.moves)
    );
}

export function gameRecordStudyAnnotations(moves: string[], metadata: unknown) {
    return matchingMoveElapsedMs(savedMoveElapsedMs(metadata), moves)?.map((elapsedMs) => ({
        elapsedMs,
    }));
}

export function gameRecordStudyEndingMeta(
    game: Pick<GameRecordForStudy, "initialSfen" | "moves" | "source" | "result">,
): StudyMeta {
    if (!game.result || (game.source && game.source !== "online_room")) return {};
    const root = studyRootNodeId(normalizeStudyStartSfen(game.initialSfen), STANDARD_STUDY_RULES);
    const ending = formatKifEnding(game.result, game.initialSfen, game.moves.length);
    return {
        kifEndingNodeId: game.moves.reduce(studyChildNodeId, root),
        kifEndingText: formatKifEndingLines(ending, game.moves.length).join("\n"),
    };
}

export function gameRecordStudyDetails(game: GameRecordForStudy): {
    title?: string;
    meta: StudyMeta;
} {
    const black = game.participants.find((participant) => participant.seat === "b");
    const white = game.participants.find((participant) => participant.seat === "w");
    const names = [black?.displayNameSnapshot, white?.displayNameSnapshot].filter(
        (name): name is string => typeof name === "string" && name.trim() !== "",
    );
    const result = game.result
        ? game.result.winner === "b"
            ? "WIN_BLACK"
            : game.result.winner === "w"
              ? "WIN_WHITE"
              : "引き分け"
        : undefined;
    return {
        title: names.length === 2 ? `${names[0]} 対 ${names[1]}` : undefined,
        meta: {
            ...(black ? { blackName: black.displayNameSnapshot } : {}),
            ...(white ? { whiteName: white.displayNameSnapshot } : {}),
            ...(game.startedAt ? { playedAt: game.startedAt } : {}),
            ...(game.finishedAt ? { finishedAt: game.finishedAt } : {}),
            ...(result ? { result } : {}),
            ...(game.result ? { termination: savedGameEndReason(game.result) } : {}),
            ...gameRecordStudyEndingMeta(game),
        },
    };
}

/** 自分の対局の詳細から研究ノートを開く。 */
export function openStudyFromGameRecord(
    game: GameRecordForStudy,
    deps: StudyEntryDeps,
): Promise<OpenOrCreateStudyResult> {
    const { title, meta } = gameRecordStudyDetails(game);
    const origin: StudyOrigin = game.id
        ? { kind: "game_record", ref: game.id }
        : { kind: "paste", ref: null };
    return openOrCreateStudy({
        ...deps,
        origin,
        build: (id) =>
            createStudyDocumentFromMoves({
                id,
                title: title ?? "自分の対局",
                origin,
                startSfen: game.initialSfen,
                moves: game.moves,
                annotations: gameRecordStudyAnnotations(game.moves, game.metadata),
                meta,
            }),
    });
}

const HIRATE_SFEN = normalizeStudyStartSfen(STUDY_HIRATE_SFEN);

/**
 * 表題の手がかりの無い棋譜の表題（例: 「取り込んだ棋譜（10/12 18:05）」）。あとから画面で変えられる。
 * 同じ日にいくつも取り込んでも見分けられるように時刻まで付ける。指し手の無いノートは、平手からなら
 * 「平手からの研究」、ほかの局面なら「局面の研究」にする。
 */
function importedTitle(
    { startSfen, hasMoves }: { startSfen?: string; hasMoves: boolean },
    now: Date = new Date(),
): string {
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const date = `${now.getMonth() + 1}/${now.getDate()} ${now.getHours()}:${minutes}`;
    if (hasMoves) return t("study.title.importedDefault", { date });
    return startSfen !== undefined && normalizeStudyStartSfen(startSfen) === HIRATE_SFEN
        ? t("study.title.startPositionDefault", { date })
        : t("study.title.positionDefault", { date });
}

/**
 * 貼り付け・ファイルの棋譜から研究ノートを作る（毎回新しいノートになる）。
 * 手順は、開始局面から実際に指せることを確かめてから取り込む（CSA は解析の時点で確かめている）。
 */
export async function createStudyFromKifuSource(
    source: StudyKifuSource,
    deps: StudyImportDeps,
): Promise<OpenOrCreateStudyResult> {
    const origin = IMPORT_ORIGIN;
    if (source.kind === "selfplay_jsonl") {
        return createStudiesFromSelfplayLog(source, deps);
    }
    if (source.kind === "book") {
        const { startSfen, tree, meta, errorCount } = source.slice;
        const reason = studyStartPositionError(startSfen);
        if (reason) throw rejectKifu(new Error(t("study.import.invalidPositionError", { reason })));
        const result = await openOrCreateStudy({
            ...deps,
            origin,
            build: (id) => ({
                ...createStudyDocumentFromMoves({
                    id,
                    title: source.title,
                    origin,
                    startSfen,
                    moves: [],
                    meta,
                }),
                tree,
            }),
        });
        if (errorCount)
            pendingImportNotice = {
                studyId: result.studyId,
                text: t("study.entry.excludedMovesNotice", { count: errorCount }),
            };
        return result;
    }
    if (source.kind !== "csa") {
        return savePreparedKifuStudy(prepareStudyFromKifuSource(source, deps), deps);
    }
    return openOrCreateStudy({
        ...deps,
        origin,
        build: (id) =>
            createStudyDocumentFromCsa({
                id,
                csa: source.csa,
                origin,
                title: source.title ?? importedTitle({ hasMoves: true }),
                meta: source.meta,
            }),
    });
}

export async function prepareStudyFromKifuSource(
    source: Extract<StudyKifuSource, { kind: "kif" | "moves" }>,
    { replayMovesStrict }: Pick<StudyImportDeps, "replayMovesStrict"> = {},
): Promise<StudyDocument> {
    if (source.kind === "kif") {
        const reason = studyStartPositionError(source.startSfen);
        if (reason) throw new Error(t("study.import.invalidPositionError", { reason }));
        const start = parseStudySfen(normalizeStudyStartSfen(source.startSfen));
        const tree = buildKifTree(
            start,
            source.startSfen,
            source.moveData,
            source.variations,
            source.rootComment,
        );
        return prepareImportedTree(
            tree,
            {
                title: source.title ?? importedTitle({ hasMoves: true }),
                sourceKind: "kif",
                meta: source.meta,
            },
            replayMovesStrict,
        );
    }
    if (source.moves.length > STUDY_LIMITS.lineLength) {
        throw new StudyLimitError("lineLength");
    }
    await assertLegalLine(source.startSfen, source.moves, replayMovesStrict);
    const doc = createStudyDocumentFromMoves({
        ...source,
        id: generateStudyId(),
        title:
            source.title ??
            importedTitle({
                startSfen: source.startSfen,
                hasMoves: source.moves.length > 0,
            }),
        origin: IMPORT_ORIGIN,
    });
    validateStudyDocument(doc);
    return doc;
}

/**
 * 連続対局の JSONL の全局を、1 局ずつ研究ノートにする。どれか 1 局でも指せない手・上限超過があれば、
 * どのノートも作らない（何局目かを添えて断る）。保存が途中で失敗したときは、作ったノートを消す。
 * 返すのは最初の局のノート。
 */
async function createStudiesFromSelfplayLog(
    source: Extract<StudyKifuSource, { kind: "selfplay_jsonl" }>,
    deps: StudyImportDeps,
): Promise<OpenOrCreateStudyResult> {
    const origin: StudyOrigin = { kind: "paste", ref: null };
    const docs: StudyDocument[] = [];
    for (const game of source.log.games) {
        try {
            await assertLegalLine(game.startSfen, game.moves, deps.replayMovesStrict);
            const doc = createStudyDocumentFromSelfplayGame({
                id: generateStudyId(),
                game,
                meta: source.log.meta,
                origin,
                sourceName: source.sourceName,
            });
            explainLimits(doc);
            docs.push(doc);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw rejectKifu(
                new Error(t("study.entry.gameImportError", { game: game.gameId, error: message })),
                error,
            );
        }
    }
    // 保存が途中で失敗したら、作ったぶんを消して、取り込み前に戻す（やり直しで同じ局が重複しないように）。
    const created: string[] = [];
    assertShouldCreate(deps);
    try {
        for (const doc of docs) {
            await createGated(deps.sync, doc, { shouldCreate: deps.shouldCreate });
            created.push(doc.id);
        }
    } catch (error) {
        const removed = await Promise.allSettled(
            created.map((id) => deps.sync.deleteStudy?.(id) ?? Promise.reject(new Error("delete"))),
        );
        const left = removed.filter((result) => result.status === "rejected").length;
        if (left === 0) throw error;
        // 容量不足などで消すこともできなかったときは、残ったことを知らせる（黙って残さない）。
        const message = studyErrorText(error);
        throw new Error(t("study.entry.rollbackError", { error: message, count: left }));
    }
    const first = docs[0];
    if (!first) throw new Error(t("study.entry.noGamesError"));
    return { studyId: first.id, existing: false };
}

/**
 * `/play` に読み込んである棋譜（分岐・コメントごと）から研究ノートを作る。
 * 棋譜に付いていた評価値（先手視点に正規化済みのもの）と、AI が指した手の探索結果は、
 * 対局時の評価値として取り込む。
 * 棋譜に対局者名が書かれていれば（CSA）、直接貼ったときと同じ表題・対局者名にする。
 */
export function createStudyFromKifuTree(
    tree: KifuTree,
    info: { players?: { sente?: string; gote?: string } },
    deps: StudyImportDeps,
): Promise<OpenOrCreateStudyResult> {
    const sente = info.players?.sente?.trim() || undefined;
    const gote = info.players?.gote?.trim() || undefined;
    return savePreparedKifuStudy(
        prepareImportedTree(
            tree,
            {
                title:
                    sente && gote
                        ? `${sente} 対 ${gote}`
                        : importedTitle({
                              startSfen: tree.startSfen,
                              hasMoves: tree.nodes.size > 1,
                          }),
                sourceKind: "kifu",
                meta: {
                    ...(sente ? { blackName: sente } : {}),
                    ...(gote ? { whiteName: gote } : {}),
                },
            },
            deps.replayMovesStrict,
        ),
        deps,
    );
}

async function savePreparedKifuStudy(
    preparing: Promise<StudyDocument>,
    deps: StudyEntryDeps,
): Promise<OpenOrCreateStudyResult> {
    const doc = await preparing.catch((error: unknown) => {
        throw rejectKifu(explainImportError(error), error);
    });
    return saveNewStudy(doc, deps);
}

async function prepareImportedTree(
    tree: KifuTree,
    options: { title: string; sourceKind: string; meta?: StudyMeta },
    replayMovesStrict: ReplayMovesStrict | undefined,
): Promise<StudyDocument> {
    if (tree.nodes.size > STUDY_LIMITS.nodesPerStudy) {
        throw new StudyLimitError("nodesPerStudy");
    }
    for (const node of tree.nodes.values()) {
        if (node.ply > STUDY_LIMITS.lineLength) {
            throw new StudyLimitError("lineLength");
        }
    }
    const { doc } = createStudyDocumentFromKifuTree({
        id: generateStudyId(),
        origin: IMPORT_ORIGIN,
        tree,
        ...options,
    });
    validateStudyDocument(doc);
    for (const line of getKifuLeafLines(tree)) {
        await assertLegalLine(tree.startSfen, line, replayMovesStrict);
    }
    return doc;
}

/**
 * 研究ノートから写した文書（`copyStudyDocument`）を、新しいノートとして保存する。
 * 写した文書の ID は使わず、新しく振り直す（同じ文書を 2 回保存しても別のノートになる）。
 */
export function createStudyFromDocument(
    doc: StudyDocument,
    deps: StudyEntryDeps & { requiredOwner?: string },
): Promise<OpenOrCreateStudyResult> {
    return openOrCreateStudy({
        sync: deps.sync,
        api: deps.api,
        onUnauthorized: deps.onUnauthorized,
        shouldCreate: deps.shouldCreate,
        requiredOwner: deps.requiredOwner,
        origin: { kind: "paste", ref: null },
        build: (id) => ({ ...doc, id, origin: { kind: "paste", ref: null } }),
    });
}
