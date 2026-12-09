import {
    applyStudyMoveWithState,
    parseStudySfen,
    type Square,
    type StudyDocument,
    StudyLimitError,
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
    let id = nodes[rootId].children[0];
    while (id !== undefined) {
        const node = nodes[id];
        if (moves.length < 3 && node.usiMove !== null) {
            moves.push(
                formatMoveSimple(node.usiMove, current.turn, current.board, previousTo).replace(
                    /\(\d{2}\)$/,
                    "",
                ),
            );
            const applied = applyStudyMoveWithState(current, node.usiMove);
            if (applied.ok) current = applied.next;
            previousTo = parseToSquare(node.usiMove);
        }
        moveCount += 1;
        id = node.children[0];
    }
    return {
        position,
        positionCount: positions.length,
        moveCount,
        moves,
        scoreCount: positions.filter((node) => node.source?.score != null).length,
    };
}
