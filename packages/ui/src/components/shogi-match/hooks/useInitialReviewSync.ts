import { useEffect, useEffectEvent, useRef, useState } from "react";
import { infinitySafeReplacer } from "../utils/infinitySafeReplacer";
import type { ReviewMoveEval, ReviewRecordInfo } from "./useKifuImportExport";
import type { useKifuNavigation } from "./useKifuNavigation";

const reviewMoveDataKeyCache = new WeakMap<(ReviewMoveEval | undefined)[], string>();

export const stringifyReviewMoveData = (
    moveData: (ReviewMoveEval | undefined)[] | undefined,
): string => {
    if (!moveData) return "";
    const cached = reviewMoveDataKeyCache.get(moveData);
    if (cached !== undefined) return cached;

    const key = JSON.stringify(moveData, infinitySafeReplacer);
    reviewMoveDataKeyCache.set(moveData, key);
    return key;
};

interface LoadedReviewSignature {
    sfen: string;
    movesKey: string;
    moveDataKey: string;
    source?: object;
}

export interface InitialReviewInput {
    record?: ReviewRecordInfo;
    sfen: string;
    moves: string[];
    moveData?: (ReviewMoveEval | undefined)[];
    /**
     * 棋譜を丸ごと受け取るたびに替わるもの（観戦の全体の通知、保存済みの棋譜など）。替わったときは、同じ手順でも
     * 前の評価値・読み筋・消費時間を残さない。省略時と、替わらない間は、後から届いた分だけを足す。
     */
    source?: object;
    /**
     * 最初に取り込んだときに開く局面。`"start"` は開始局面、数値はその手数、省略時は最終手。
     * 取り込んだ後の更新（手が伸びた・評価値が届いた）には効かない。
     */
    openAt?: "start" | number;
}

type InitialReviewSyncMode = "skip" | "import" | "diff";

interface ReviewMoveDataDiffResult {
    changed: number;
    applied: number;
    skipped: number;
}

export const getInitialReviewSyncMode = (
    loaded: LoadedReviewSignature | null,
    next: LoadedReviewSignature,
): InitialReviewSyncMode => {
    if (!loaded) return "import";
    if (loaded.sfen !== next.sfen || loaded.movesKey !== next.movesKey) return "import";
    if (loaded.moveDataKey !== next.moveDataKey) {
        return loaded.source === next.source ? "diff" : "import";
    }
    return "skip";
};

const isSameReviewMoveEval = (
    a: ReviewMoveEval | undefined,
    b: ReviewMoveEval | undefined,
): boolean =>
    a?.elapsedMs === b?.elapsedMs &&
    a?.evalCp === b?.evalCp &&
    a?.evalMate === b?.evalMate &&
    (a?.pv === b?.pv || a?.pv?.join(" ") === b?.pv?.join(" "));

export const applyReviewMoveDataDiff = (
    navigation: Pick<ReturnType<typeof useKifuNavigation>, "updateMoveEvalAtPly">,
    moves: string[],
    previousMoveData: (ReviewMoveEval | undefined)[] | undefined,
    nextMoveData: (ReviewMoveEval | undefined)[] | undefined,
): ReviewMoveDataDiffResult => {
    const result: ReviewMoveDataDiffResult = { changed: 0, applied: 0, skipped: 0 };
    for (let index = 0; index < moves.length; index++) {
        const data = nextMoveData?.[index];
        if (isSameReviewMoveEval(previousMoveData?.[index], data)) continue;

        result.changed++;
        // 評価値のクリアは diff 経路では非対応。moves か source が替わったときの import 経路で
        // 棋譜ツリーを再構築し、その際に古い評価値もリセットされる。
        if (!data) continue;
        const updateResult = navigation.updateMoveEvalAtPly(
            index + 1,
            {
                elapsedMs: data.elapsedMs,
                scoreCp: data.evalCp,
                scoreMate: data.evalMate,
                pv: data.pv,
            },
            {
                usiMove: moves[index],
            },
        );
        if (updateResult === "missing") {
            result.skipped++;
        } else {
            result.applied++;
        }
    }
    return result;
};

export function useInitialReviewSync({
    positionReady,
    initialReview,
    navigation,
    importSfen,
    onImportError,
}: {
    positionReady: boolean;
    onImportError?: (error: unknown) => void;
    initialReview: InitialReviewInput | undefined;
    navigation: ReturnType<typeof useKifuNavigation>;
    importSfen: (
        sfen: string,
        moves: string[],
        options?: {
            gotoPly?: number | (() => number | undefined);
            isStale?: () => boolean;
            moveData?: (ReviewMoveEval | undefined)[];
        },
    ) => Promise<void>;
}): { ready: boolean; loading: boolean; imported: boolean } {
    const [settled, setSettled] = useState<LoadedReviewSignature | null>(null);
    const [imported, setImported] = useState(false);
    const reportImportError = useEffectEvent((error: unknown) => onImportError?.(error));
    const loadedReviewRef = useRef<LoadedReviewSignature | null>(null);
    const loadedReviewMoveDataRef = useRef<(ReviewMoveEval | undefined)[] | undefined>(undefined);
    const latestImportRef = useRef(0);
    const importSfenRef = useRef(importSfen);
    importSfenRef.current = importSfen;
    const navigationRef = useRef(navigation);
    navigationRef.current = navigation;
    const reviewSfen = initialReview?.sfen;
    const reviewMoves = initialReview?.moves;
    const reviewSource = initialReview?.source;
    const reviewMoveData = initialReview?.moveData;
    const reviewMoveDataKey = stringifyReviewMoveData(reviewMoveData);
    const getLatestReview = useEffectEvent(() => initialReview);
    const getOpeningPly = useEffectEvent((firstImport: boolean) => {
        if (!firstImport && settled !== null) return undefined;
        return initialReview?.openAt === "start" ? 0 : initialReview?.openAt;
    });
    const applyLatestReviewMoveDataDiff = useEffectEvent((moves: string[]) => {
        const nextMoveData = getLatestReview()?.moveData;
        const result = applyReviewMoveDataDiff(
            navigationRef.current,
            moves,
            loadedReviewMoveDataRef.current,
            nextMoveData,
        );
        if (result.skipped === 0) {
            loadedReviewMoveDataRef.current = nextMoveData;
        }
        return result;
    });

    useEffect(() => {
        if (!positionReady || reviewSfen === undefined || reviewMoves === undefined) {
            return;
        }
        const movesKey = reviewMoves.join(" ");
        const loaded = loadedReviewRef.current;
        const nextSignature = {
            sfen: reviewSfen,
            movesKey,
            moveDataKey: reviewMoveDataKey,
            source: reviewSource,
        };
        const syncMode = getInitialReviewSyncMode(loaded, nextSignature);
        if (syncMode === "skip") {
            loadedReviewRef.current = nextSignature;
            return;
        }
        if (syncMode === "diff") {
            const result = applyLatestReviewMoveDataDiff(reviewMoves);
            if (result.skipped === 0) {
                loadedReviewRef.current = nextSignature;
            }
            return;
        }

        // 取り込みの間も手送りできるので、棋譜を入れ替える直前のカーソルから決める。
        const getRestorePly = () => {
            // 末尾追従中 (currentPly === totalPly) なら最新手まで進める。
            const { currentPly, totalPly } = navigationRef.current.state;
            if (currentPly === totalPly) return undefined;
            // さかのぼって見ている手順が新しい棋譜にも残っているときだけ、その手に留まる。
            const keepsShownLine =
                (loaded === null || loaded.sfen === reviewSfen) &&
                navigationRef.current
                    .getMovesArray()
                    .every((move, index) => move === reviewMoves[index]);
            return keepsShownLine ? currentPly : undefined;
        };
        const initialPly = getOpeningPly(loaded === null);

        // await 前に確定して StrictMode の二重実行を冪等化する。連続着手で先行 import が
        // 後着 import に追い越されたら、isStale で古い import の state 適用を中止する。
        // 取り込みの途中に差分だけが届いても loadedReviewRef は進むので、追い越しは通し番号で見分ける。
        const importId = ++latestImportRef.current;
        const isStale = () => latestImportRef.current !== importId;
        loadedReviewRef.current = nextSignature;
        const importMoveData = getLatestReview()?.moveData;
        loadedReviewMoveDataRef.current = importMoveData;
        void importSfenRef
            .current(reviewSfen, reviewMoves, {
                gotoPly: initialPly ?? getRestorePly,
                moveData: importMoveData,
                isStale,
            })
            .then(() => {
                // importSfen の resolve 時点では React の commit が未完了のことがあるため、
                // macrotask (setTimeout 0) に後退させ、commit 後の navigationRef
                // (updateMoveEvalAtPly の missing 判定が参照するツリー) に対して
                // import 中に届いたコメント評価値の diff を再適用する。
                // (.then() 時点では既に非同期コンテキストのため flushSync による
                // 同期 commit の強制は使えない)
                setTimeout(() => {
                    if (isStale()) return;
                    const latestReview = getLatestReview();
                    if (
                        latestReview?.sfen !== reviewSfen ||
                        latestReview.moves.join(" ") !== movesKey
                    ) {
                        return;
                    }
                    setSettled(nextSignature);
                    setImported(true);
                    // 丸ごと替わった棋譜は、この後の effect が取り込み直す。
                    if (latestReview.source !== loadedReviewRef.current?.source) return;
                    const latestMoveData = latestReview.moveData;
                    const result = applyReviewMoveDataDiff(
                        navigationRef.current,
                        reviewMoves,
                        importMoveData,
                        latestMoveData,
                    );
                    // skipped > 0 (ply 未登録等) の場合は ref を確定せず、
                    // 次の reviewMoveData 変化時に同じ差分の再適用を試みる (リトライ)。
                    // 差分適用は冪等なので重複適用の害はない。
                    if (result.skipped === 0) {
                        loadedReviewMoveDataRef.current = latestMoveData;
                        loadedReviewRef.current = {
                            sfen: reviewSfen,
                            movesKey,
                            moveDataKey: stringifyReviewMoveData(latestMoveData),
                            source: latestReview.source,
                        };
                    }
                }, 0);
            })
            .catch((err) => {
                // SFEN 解析失敗などで取り込みが reject したら loaded マークを巻き戻し、
                // 同一内容の再取り込み (再 snapshot 等) を可能にする。より新しい取り込みが
                // 先行していれば (参照不一致) リセットしない。
                if (!isStale()) {
                    setSettled(nextSignature);
                    reportImportError(err);
                    loadedReviewRef.current = null;
                    loadedReviewMoveDataRef.current = undefined;
                }
                console.error("[rshogi] initialReview の取り込みに失敗しました", err);
            });
    }, [positionReady, reviewSfen, reviewMoves, reviewMoveDataKey, reviewSource]);
    return {
        ready:
            positionReady &&
            (!initialReview ||
                (settled?.sfen === initialReview.sfen &&
                    settled.movesKey === initialReview.moves.join(" "))),
        // 一度取り込んだ後（失敗を含む）は、観戦で手が増えて取り込み直す間も true に戻さない。
        loading: initialReview !== undefined && settled === null,
        // 盤に出ている局面が、渡された棋譜のものになったか。取り込みに失敗した間は false のまま。
        imported,
    };
}
