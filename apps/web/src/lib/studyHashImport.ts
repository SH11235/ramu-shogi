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

export function summarizeStudyHashImport(doc: StudyDocument) {
    const position = parseStudySfen(doc.startSfen);
    const { nodes, rootId } = doc.tree;
    const positions = Object.values(nodes);
    const moves: string[] = [];
    let moveCount = 0;
    let current = position;
    let previousTo: Square | undefined;
    // 盤に出す局面。本譜を、変化が分かれる手前 (分かれなければ最後) まで進める。
    let shown: {
        position: typeof position;
        moveCount: number;
        move: string | null;
        lastMove: { from: string | null; to: string } | undefined;
        score: StudyScore | null;
    } = { position, moveCount: 0, move: null, lastMove: undefined, score: null };
    let onStem = nodes[rootId].children.length === 1;
    let branchCount = onStem ? 0 : nodes[rootId].children.length;
    let id = nodes[rootId].children[0];
    while (id !== undefined) {
        const node = nodes[id];
        const usiMove = node.usiMove;
        if (usiMove !== null && (onStem || moves.length < 3)) {
            const label = formatMoveSimple(
                usiMove,
                current.turn,
                current.board,
                previousTo,
            ).replace(/\(\d{2}\)$/, "");
            if (moves.length < 3) moves.push(label);
            const applied = applyStudyMoveWithState(current, usiMove);
            if (applied.ok) current = applied.next;
            else onStem = false;
            previousTo = parseToSquare(usiMove);
            if (onStem && previousTo) {
                shown = {
                    position: current,
                    moveCount: moveCount + 1,
                    move: label,
                    lastMove: {
                        from: usiMove[1] === "*" ? null : usiMove.slice(0, 2),
                        to: previousTo,
                    },
                    score: node.source?.score ?? null,
                };
                if (node.children.length !== 1) {
                    onStem = false;
                    branchCount = node.children.length;
                }
            } else onStem = false;
        }
        moveCount += 1;
        id = node.children[0];
    }
    return {
        position,
        shown,
        branchCount,
        positionCount: positions.length,
        moveCount,
        moves,
        scoreCount: positions.filter((node) => node.source?.score != null).length,
    };
}
