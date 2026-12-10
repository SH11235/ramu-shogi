import {
    applyStudyMoveWithState,
    parseStudySfen,
    type Square,
    type StudyDocument,
    StudyLimitError,
    type StudyScore,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { formatMoveSimple, parseToSquare } from "@shogi/ui/components/shogi-match/utils/kifFormat";
import {
    prepareStudyFromKifuSource,
    type StudyImportDeps,
} from "@shogi/ui/components/study-workspace/studyEntry";
import {
    explainImportError,
    parseStudyKifText,
} from "@shogi/ui/components/study-workspace/studyImport";
import { decodeStudyHash } from "./studyHash";

export async function studyHashImportDigest(hash: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hash));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
        "",
    );
}

export async function prepareStudyHashImport(
    hash: string,
    {
        signal,
        replayMovesStrict,
    }: Pick<StudyImportDeps, "replayMovesStrict"> & {
        signal?: AbortSignal;
    } = {},
): Promise<StudyDocument> {
    const { name, kif } = await decodeStudyHash(hash, signal);
    signal?.throwIfAborted();
    let source: ReturnType<typeof parseStudyKifText>;
    try {
        source = parseStudyKifText(kif);
    } catch (error) {
        if (error instanceof StudyLimitError) throw explainImportError(error);
        throw new Error(t("app.studyImport.readKifError"));
    }
    const title = name?.trim() || source.title;
    try {
        return await prepareStudyFromKifuSource({ ...source, title }, { replayMovesStrict });
    } catch (error) {
        if (error instanceof StudyLimitError) throw explainImportError(error);
        throw new Error(t("app.studyImport.importError"));
    }
}

/** 分岐の手を並べる数の上限。スマホの幅で 1 行に収まる数にする。 */
const SHOWN_BRANCH_MOVES = 4;

export function summarizeStudyHashImport(doc: StudyDocument) {
    const position = parseStudySfen(doc.startSfen);
    const { nodes, rootId } = doc.tree;
    const positions = Object.values(nodes);
    let moveCount = 0;
    let current = position;
    let previousTo: Square | undefined;
    const label = (usiMove: string) =>
        formatMoveSimple(usiMove, current.turn, current.board, previousTo).replace(
            /\(\d{2}\)$/,
            "",
        );
    // 盤に出す局面。本譜を、変化が分かれる手前 (分かれなければ最後) まで進める。
    let shown: {
        position: typeof position;
        moveCount: number;
        move: string | null;
        lastMove: { from: string | null; to: string } | undefined;
        score: StudyScore | null;
    } = { position, moveCount: 0, move: null, lastMove: undefined, score: null };
    let onStem = true;
    let branchCount = 0;
    let branchMoves: string[] = [];
    const stopAtBranch = (children: string[]) => {
        if (children.length === 1) return;
        onStem = false;
        if (children.length < 2) return;
        branchCount = children.length;
        branchMoves = children.slice(0, SHOWN_BRANCH_MOVES).flatMap((child) => {
            const usiMove = nodes[child].usiMove;
            return usiMove === null ? [] : [label(usiMove)];
        });
    };
    stopAtBranch(nodes[rootId].children);
    let id = nodes[rootId].children[0];
    while (id !== undefined) {
        const node = nodes[id];
        const usiMove = node.usiMove;
        if (onStem && usiMove !== null) {
            const move = label(usiMove);
            const applied = applyStudyMoveWithState(current, usiMove);
            if (applied.ok) {
                current = applied.next;
                previousTo = parseToSquare(usiMove);
                shown = {
                    position: current,
                    moveCount: moveCount + 1,
                    move,
                    // パスには移動先が無い
                    lastMove: previousTo && {
                        from: usiMove[1] === "*" ? null : usiMove.slice(0, 2),
                        to: previousTo,
                    },
                    score: node.source?.score ?? null,
                };
                stopAtBranch(node.children);
            } else onStem = false;
        } else onStem = false;
        moveCount += 1;
        id = node.children[0];
    }
    return {
        position,
        shown,
        branchCount,
        branchMoves,
        positionCount: positions.length,
        moveCount,
        scoreCount: positions.filter((node) => node.source?.score != null).length,
    };
}
