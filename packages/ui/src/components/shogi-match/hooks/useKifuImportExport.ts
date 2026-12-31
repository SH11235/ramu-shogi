import type { BoardState, GameResult, KifuTree, LastMove, PositionState } from "@shogi/app-core";
import {
    addMoves,
    applyMoveAllowingStudyPass,
    cloneBoard,
    createKifuTree,
    deriveLastMove,
    getCurrentNode,
    getPositionService,
    goToPly,
    validatePositionLine,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { Message, PassRightsSettings, SideSetting } from "../types";
import { formatKifEnding } from "../utils/kifEnding";
import type { KifEnding, KifMove } from "../utils/kifFormat";
import { exportToKifString, formatRejectedMoveInLine } from "../utils/kifFormat";
import { parseSfen } from "../utils/kifParser";
import { buildKifTree, getKifuLeafLines } from "../utils/kifTree";
import type { ImportKifHandler } from "../utils/kifuImport";
import { buildPassRightsOptionForLegalMoves } from "../utils/passRightsSettings";
import type { FinishedMatch } from "./useBoardState";
import type { UseKifuNavigationResult } from "./useKifuNavigation";

export interface ReviewRecordInfo {
    ending?: KifEnding;
    senteName?: string;
    goteName?: string;
    startedAtMs?: number;
    endedAtMs?: number;
}

const localEndReasons = {
    resignation: "resign",
    time_expired: "timeout",
    checkmate: "checkmate",
    win_declaration: "win_declaration",
    repetition: "sennichite",
    perpetual_check: "oute_sennichite",
} satisfies Record<GameResult["reason"]["kind"], string>;

const validRecordDate = (epochMs: number | undefined): Date | undefined => {
    if (epochMs === undefined) return undefined;
    const date = new Date(epochMs);
    return Number.isFinite(date.getTime()) ? date : undefined;
};

/**
 * `initialReview.moveData` の 1 手分の評価値・消費時間。
 *
 * `initialReview.moves` と同じ index で対応する (undefined = その手の付随情報なし)。
 * 評価値は **先手視点** (`+` = 先手有利) 前提で、`importSfen` 内で
 * `normalized: true` としてそのまま格納する
 * (KIF インポート経路と同じ扱い。符号反転しない)。
 */
export interface ReviewMoveEval {
    /** 消費時間 (ミリ秒)。 */
    elapsedMs?: number;
    /** 評価値 (センチポーン、先手視点。`+` = 先手有利)。 */
    evalCp?: number;
    /**
     * 詰み手数 (先手視点、`+` = 先手勝ち)。
     * 手数不明の詰みは ±Infinity で表す。KIF インポート等の経路で詰み手数が判る場合は
     * 有限値を使う。
     */
    evalMate?: number;
    /** 読み筋 (USI)。その手を指した後の局面から始まる。 */
    pv?: string[];
}

/**
 * useKifuImportExport の props
 */
interface UseKifuImportExportProps {
    record?: ReviewRecordInfo;
    localResult?: FinishedMatch | null;
    /** 棋譜ナビゲーション */
    navigation: UseKifuNavigationResult;
    /** パス権設定 */
    passRightsSettings: PassRightsSettings;
    /** 合法手キャッシュをクリアする */
    clearLegalCache: () => void;
    /** 時計をリセットする */
    resetClocks: (startTicking: boolean) => void;
    /** 棋譜の指し手データ */
    kifMoves: KifMove[];
    /** 棋譜の盤面履歴 */
    boardHistory: BoardState[];
    /** 対局者設定 */
    sides: { sente: SideSetting; gote: SideSetting };
    /** 開始局面のSFEN */
    startSfen: string;
    /** 最後の手を設定する */
    setLastMove: (lastMove: LastMove | undefined) => void;
    /** 選択を解除する */
    setSelection: (selection: null) => void;
    /** メッセージを設定する */
    setMessage: (message: Message | null) => void;
    /** 局面準備完了を設定する */
    setPositionReady: (ready: boolean) => void;
    /** 開始局面を設定する */
    setBasePosition: (position: PositionState) => void;
    /** 開始局面のSFENを設定する */
    setStartSfen: (sfen: string) => void;
    /** 初期盤面を設定する */
    setInitialBoard: (board: BoardState) => void;
    /** 最後に追加された分岐情報を設定する */
    setLastAddedBranchInfo: (info: { ply: number; firstMove: string } | null) => void;
    /** 編集モードを設定する */
    setIsEditMode: (value: boolean) => void;
    /** 対局中フラグを設定する */
    setIsMatchRunning: (value: boolean) => void;
    /** 一時停止中フラグを設定する */
    setIsPaused: (value: boolean) => void;
    /** 準備中の対局の開始を打ち切る */
    abortPendingStart: () => void;
}

/**
 * useKifuImportExport の返り値
 */
interface UseKifuImportExportReturn {
    /** KIF形式でコピー */
    handleCopyKif: () => string;
    /** SFENと指し手をインポート */
    importSfen: (
        sfen: string,
        movesToLoad: string[],
        options?: {
            /** 開く手。取り込みの間に手送りされることがあるときは関数で渡し、入れ替える直前に決める。 */
            gotoPly?: number | (() => number | undefined);
            isStale?: () => boolean;
            strictMoves?: boolean;
            /** `movesToLoad` と同じ index で対応する評価値・消費時間 (先手視点)。 */
            moveData?: (ReviewMoveEval | undefined)[];
        },
    ) => Promise<void>;
    /** KIF形式をインポート */
    importKif: ImportKifHandler;
    /** 作ってある棋譜の木（評価値・読み・消費時間つき）を、その木が開いている手のまま読み込む */
    importTree: (tree: KifuTree) => void;
}

/**
 * 棋譜のインポート・エクスポートを管理するカスタムフック
 *
 * - KIF形式でのエクスポート
 * - SFEN + 指し手のインポート
 * - KIF形式のインポート
 */
export function useKifuImportExport({
    navigation,
    passRightsSettings,
    clearLegalCache,
    resetClocks,
    kifMoves,
    boardHistory,
    sides,
    record,
    localResult,
    startSfen,
    setLastMove,
    setSelection,
    setMessage,
    setPositionReady,
    setBasePosition,
    setStartSfen,
    setInitialBoard,
    setLastAddedBranchInfo,
    setIsEditMode,
    setIsMatchRunning,
    setIsPaused,
    abortPendingStart,
}: UseKifuImportExportProps): UseKifuImportExportReturn {
    const assertLegalMoves = async (start: PositionState, sfen: string, moves: string[]) => {
        if (moves.length === 0) return;
        const passRightsOption = buildPassRightsOptionForLegalMoves(
            passRightsSettings,
            moves,
            sfen,
        );
        const result = await validatePositionLine(
            getPositionService(),
            sfen,
            moves,
            passRightsOption,
        );
        if (result.error || result.appliedCount !== moves.length) {
            const index = Math.min(result.appliedCount, moves.length - 1);
            throw new Error(
                t("match.kifuImport.applyMoveError", {
                    ply: index + 1,
                    move: formatRejectedMoveInLine(start, moves, index),
                }),
            );
        }
    };

    const prepareMoves = async (
        startPosition: PositionState,
        sfen: string,
        moves: string[],
        strict: boolean,
    ) => {
        if (strict) await assertLegalMoves(startPosition, sfen, moves);

        const prepared: { move: string; next: PositionState }[] = [];
        let current = startPosition;
        for (const move of moves) {
            // 変則ルールの設定が無い局面でも棋譜中のパスを再現する。
            const result = applyMoveAllowingStudyPass(current, move, { validateTurn: false });
            if (!result.ok) {
                if (strict) {
                    throw new Error(
                        t("match.kifuImport.applyMoveError", {
                            ply: prepared.length + 1,
                            move: formatRejectedMoveInLine(startPosition, moves, prepared.length),
                        }),
                    );
                }
                break;
            }
            prepared.push({ move, next: result.next });
            current = result.next;
        }
        return prepared;
    };

    /**
     * KIFコピー用コールバック
     */
    const handleCopyKif = (): string => {
        const isFinishedLine =
            localResult?.startSfen === startSfen &&
            localResult.totalMoves === kifMoves.length &&
            localResult.moves.length === kifMoves.length &&
            localResult.moves.every((move, index) => move === kifMoves[index]?.usiMove);
        const header = record
            ? {
                  startTime: validRecordDate(record.startedAtMs),
                  endTime: validRecordDate(record.endedAtMs),
                  senteName: record.senteName,
                  goteName: record.goteName,
                  ending: record.ending,
              }
            : {
                  startTime: new Date(),
                  ending: isFinishedLine
                      ? formatKifEnding(
                            {
                                winner:
                                    localResult.winner === null
                                        ? null
                                        : localResult.winner === "sente"
                                          ? "b"
                                          : "w",
                                reason: localEndReasons[localResult.reason.kind],
                            },
                            startSfen,
                            kifMoves.length,
                        )
                      : undefined,
                  senteName: sides.sente.role === "engine" ? "エンジン" : "人間",
                  goteName: sides.gote.role === "engine" ? "エンジン" : "人間",
              };
        return exportToKifString(kifMoves, boardHistory, {
            ...header,
            includeEval: true, // 評価値もコメントとして出力
            startSfen,
        });
    };

    /**
     * SFENインポート（局面 + 指し手）
     * インポート後は自動的に検討モードに入る
     */
    const importSfen = async (
        sfen: string,
        movesToLoad: string[],
        options?: {
            /** 開く手。取り込みの間に手送りされることがあるときは関数で渡し、入れ替える直前に決める。 */
            gotoPly?: number | (() => number | undefined);
            isStale?: () => boolean;
            strictMoves?: boolean;
            moveData?: (ReviewMoveEval | undefined)[];
        },
    ) => {
        const service = getPositionService();
        try {
            // 新しい開始局面を設定
            const newPosition = await service.parseSfen(sfen);
            const prepared = await prepareMoves(
                newPosition,
                sfen,
                movesToLoad,
                options?.strictMoves ?? false,
            );
            // live 観戦の連続着手で先行 import が後着 import に追い越された場合、
            // 古い moves で navigation を上書きしないよう適用前に最新性を確認して中止する。
            if (options?.isStale?.()) {
                return;
            }
            abortPendingStart();
            setBasePosition(newPosition);
            setStartSfen(sfen);
            setInitialBoard(newPosition.board);

            // 観戦の再読み込みでも途中の局面を通知せず、選択中の手まで戻して一度だけ反映する。
            const line = prepared.map(({ move, next }, i) => {
                const data = options?.moveData?.[i];
                return {
                    move,
                    next,
                    options: {
                        elapsedMs: data?.elapsedMs,
                        eval:
                            data?.evalCp !== undefined || data?.evalMate !== undefined
                                ? {
                                      scoreCp: data.evalCp,
                                      scoreMate: data.evalMate,
                                      normalized: true,
                                      pv: data.pv,
                                  }
                                : undefined,
                    },
                };
            });
            const tree = addMoves(createKifuTree(newPosition, sfen), line);
            const gotoPly =
                typeof options?.gotoPly === "function" ? options.gotoPly() : options?.gotoPly;
            const ply = Math.max(0, Math.min(gotoPly ?? line.length, line.length));
            const selected = goToPly(tree, ply);
            navigation.loadTree(selected);
            setLastAddedBranchInfo(null);
            setLastMove(deriveLastMove(getCurrentNode(selected).usiMove ?? undefined));

            setSelection(null);
            resetClocks(false);
            clearLegalCache();
            setPositionReady(true);

            // インポート後は自動的に検討モードに入る
            setIsEditMode(false);
            setIsMatchRunning(false);
            // 読み込んだ棋譜は、指しかけだった対局の続きではない。
            setIsPaused(false);
        } catch (error) {
            throw new Error(t("match.kifuImport.applySfenError", { error: String(error) }));
        }
    };

    /**
     * KIFインポート（開始局面情報があれば使用）
     * インポート後は自動的に検討モードに入る
     */
    const importKif: ImportKifHandler = async (
        movesToLoad,
        moveData,
        startSfenFromKif,
        variations,
    ) => {
        const service = getPositionService();

        let startPosition: PositionState;
        let startSfenToLoad: string;

        if (startSfenFromKif?.trim()) {
            const parsed = parseSfen(startSfenFromKif);
            if (!parsed.sfen) {
                throw new Error(t("match.kifuImport.emptyStartSfenError"));
            }
            startSfenToLoad = parsed.sfen;
            try {
                startPosition = await service.parseSfen(startSfenToLoad);
            } catch (error) {
                throw new Error(
                    t("match.kifuImport.parseStartPositionError", { error: String(error) }),
                );
            }
        } else {
            startSfenToLoad = "startpos";
            startPosition = await service.parseSfen(startSfenToLoad);
        }

        const moves = movesToLoad.filter(Boolean);
        await assertLegalMoves(startPosition, startSfenToLoad, moves);
        const mainLine = moves.map((usiMove, index) => ({ ...moveData[index], usiMove }));
        const tree = buildKifTree(startPosition, startSfenToLoad, mainLine, variations);
        if (variations?.length) {
            for (const line of getKifuLeafLines(tree)) {
                if (line.length === moves.length && line.every((move, i) => move === moves[i])) {
                    continue;
                }
                await assertLegalMoves(startPosition, startSfenToLoad, line);
            }
        }

        importTree(tree);
    };

    const importTree = (tree: KifuTree) => {
        const root = tree.nodes.get(tree.rootId);
        if (!root) return;
        abortPendingStart();
        setBasePosition(root.positionAfter);
        setStartSfen(tree.startSfen);
        setInitialBoard(cloneBoard(root.positionAfter.board));
        navigation.loadTree(tree);
        setLastAddedBranchInfo(null);
        setLastMove(deriveLastMove(getCurrentNode(tree).usiMove ?? undefined));
        setSelection(null);
        setMessage(null);
        resetClocks(false);
        clearLegalCache();
        setPositionReady(true);

        // KIFインポート後は自動的に検討モードに入る
        setIsEditMode(false);
        setIsMatchRunning(false);
        // 読み込んだ棋譜は、指しかけだった対局の続きではない。
        setIsPaused(false);
    };

    return {
        handleCopyKif,
        importSfen,
        importKif,
        importTree,
    };
}
