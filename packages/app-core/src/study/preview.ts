import { positionToSfen } from "../game/position-sfen";
import { classifyStudyOpening, STUDY_OPENING_PLIES, type StudyOpening } from "./opening";
import { applyStudyMoveWithState } from "./pass";
import { parseStudySfen } from "./sfen";
import { STUDY_HIRATE_SFEN, type StudyDocument } from "./types";

/** 一覧の行に出す、ノートの見分けの手掛かり。 */
export interface StudyPreview {
    /** 本譜の最後の局面（SFEN）。 */
    finalSfen: string;
    /** 本譜の手数。 */
    plies: number;
    /** 開始局面（SFEN）。`firstMoves` を棋譜の書き方にするのに使う。 */
    startSfen: string;
    /** 本譜の最初の 3 手（USI）。 */
    firstMoves: string[];
    /** 本譜の序盤から決めた戦型（平手から始まるノートだけ）。 */
    openings: StudyOpening[];
}

const PREVIEW_FIRST_MOVES = 3;

const sfenFields = (sfen: string): string => sfen.trim().split(/\s+/).slice(0, 3).join(" ");

const HIRATE_FIELDS = sfenFields(STUDY_HIRATE_SFEN);

/** 本譜（各局面の最初の子）の手を根から順に並べる。 */
function mainLineMoves(tree: StudyDocument["tree"]): string[] {
    const moves: string[] = [];
    const seen = new Set<string>();
    let node = tree.nodes[tree.rootId];
    while (node) {
        const childId = node.children[0];
        if (childId === undefined || seen.has(childId)) break;
        seen.add(childId);
        const child = tree.nodes[childId];
        if (!child || child.usiMove === null) break;
        moves.push(child.usiMove);
        node = child;
    }
    return moves;
}

function previewFromMoves(startSfen: string, moves: readonly string[]): StudyPreview | null {
    let position: ReturnType<typeof parseStudySfen>;
    try {
        position = parseStudySfen(startSfen);
    } catch {
        return null;
    }
    const fromHirate = sfenFields(startSfen) === HIRATE_FIELDS;
    const played: string[] = [];
    const early: string[] = [];
    for (const move of moves) {
        const applied = applyStudyMoveWithState(position, move);
        if (!applied.ok) break;
        position = applied.next;
        played.push(move);
        if (fromHirate && played.length <= STUDY_OPENING_PLIES) {
            early.push(positionToSfen(position));
        }
    }
    return {
        finalSfen: positionToSfen(position),
        plies: played.length,
        startSfen,
        firstMoves: played.slice(0, PREVIEW_FIRST_MOVES),
        openings: fromHirate ? classifyStudyOpening(startSfen, played, early) : [],
    };
}

type PreviewSource = Pick<StudyDocument, "startSfen" | "tree">;

/**
 * 本譜を最後まで指して、最後の局面と戦型を求める。指せない手があれば、その手の前で止める。
 * 開始局面を読めなければ null。
 */
export function summarizeStudyPreview(doc: PreviewSource): StudyPreview | null {
    return previewFromMoves(doc.startSfen, mainLineMoves(doc.tree));
}

/**
 * ノートごとに直前の結果を覚え、本譜が変わったときだけ指し直す `summarizeStudyPreview`。
 * 解析結果やコメントの保存のたびに長い本譜を指し直さないために使う。
 */
export function createStudyPreviewCache(
    limit = 64,
): (studyId: string, doc: PreviewSource) => StudyPreview | null {
    const entries = new Map<string, { key: string; preview: StudyPreview | null }>();
    return (studyId, doc) => {
        const moves = mainLineMoves(doc.tree);
        const key = `${doc.startSfen}\n${moves.join(" ")}`;
        const cached = entries.get(studyId);
        entries.delete(studyId);
        const preview =
            cached?.key === key ? cached.preview : previewFromMoves(doc.startSfen, moves);
        entries.set(studyId, { key, preview });
        if (entries.size > limit) {
            const oldest = entries.keys().next().value;
            if (oldest !== undefined) entries.delete(oldest);
        }
        return preview;
    };
}
