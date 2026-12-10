import { positionToBookKey } from "../book/book";
import { applyUsiMoveStrict } from "../book/usi-move";
import type { PositionState } from "../game/board";
import { isCheckmate } from "../game/csa-move";
import { studyChildNodeId, studyRootNodeId } from "./ids";
import { isStudyUsiMove } from "./ops";
import { parseStudySfen } from "./sfen";
import { sha256Hex, utf8Encode } from "./sha256";
import { STANDARD_STUDY_RULES, STUDY_LIMITS, type StudyTree } from "./types";
import { utf8ByteLength } from "./utf8";
import { assertTreeBytes, isStudyStartSfen, StudyLimitError } from "./validation";

type BookSliceIssue =
    | {
          code:
              | "invalidMove"
              | "invalidMoveRank"
              | "nonconsecutiveMoveRanks"
              | "invalidEncoding"
              | "pasteChangedLineEndings"
              | "exportChangedLineEndings"
              | "checksumMismatch"
              | "unsupportedVersion"
              | "invalidSlice"
              | "rootPositionMismatch"
              | "invalidPosition"
              | "invalidRootPath"
              | "duplicatePosition"
              | "invalidScore";
      }
    /** `position` はその手を指す直前の局面、`previousMove` はそこへ来た手 (根なら null)。 */
    | { code: "illegalMove"; move: string; position: PositionState; previousMove: string | null };

export class BookSliceError extends Error {
    constructor(
        readonly issue: BookSliceIssue,
        diagnostic: string = issue.code,
    ) {
        super(diagnostic);
        this.name = "BookSliceError";
    }
}

const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

function rankedMoves(moves: Record<string, unknown>) {
    const edges: { move: string; rank: number; row: Record<string, unknown> }[] = [];
    for (const [move, row] of Object.entries(moves)) {
        if (!record(row)) throw new BookSliceError({ code: "invalidMove" });
        if (!Object.hasOwn(row, "line_rank")) continue;
        const rank = row.line_rank;
        if (typeof rank !== "number" || !Number.isSafeInteger(rank) || rank < 0)
            throw new BookSliceError({ code: "invalidMoveRank" });
        edges.push({ move, rank, row });
    }
    edges.sort((a, b) => a.rank - b.rank);
    if (edges.some((edge, i) => edge.rank !== i))
        throw new BookSliceError(
            { code: "nonconsecutiveMoveRanks" },
            "定跡の手の順序が 0 から連続していません",
        );
    return edges;
}

export function parseBookSlice(input: string | ArrayBuffer) {
    const text =
        typeof input === "string"
            ? input
            : new TextDecoder("utf-8", { ignoreBOM: true }).decode(input);
    if (!/^\s*\{/.test(text)) return null;
    let slice: unknown;
    try {
        slice = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
        return null;
    }
    if (!record(slice) || slice.format !== "rshogi-book-slice") return null;
    if (typeof input !== "string" && text.includes("\uFFFD")) {
        try {
            new TextDecoder("utf-8", { fatal: true }).decode(input);
        } catch {
            throw new BookSliceError({ code: "invalidEncoding" });
        }
    }
    const match = /("content_sha256"\s*:\s*")([\da-fA-F]{64})"/.exec(text);
    const bytes = typeof input === "string" ? utf8Encode(text) : new Uint8Array(input.slice(0));
    if (match) {
        const offset = utf8ByteLength(text.slice(0, match.index + match[1].length));
        bytes.fill(0x30, offset, offset + 64);
    }
    if (
        !match ||
        match[2] !== slice.content_sha256 ||
        sha256Hex(bytes) !== match[2].toLowerCase()
    ) {
        if (typeof input === "string")
            throw new BookSliceError(
                { code: "pasteChangedLineEndings" },
                "貼り付けると改行が変わることがあります。ファイルを選んでください",
            );
        if (text.startsWith("\uFEFF") || text.includes("\r\n"))
            throw new BookSliceError(
                { code: "exportChangedLineEndings" },
                "改行や BOM が書き出したときから変わっています。書き出したファイルをそのまま選んでください",
            );
        throw new BookSliceError({ code: "checksumMismatch" }, "ファイルが途中で変わっています");
    }

    if (slice.version !== 1) throw new BookSliceError({ code: "unsupportedVersion" });
    const { header, positions, errors } = slice;
    if (
        !record(header) ||
        !record(header.master) ||
        typeof header.master.name !== "string" ||
        !header.master.name ||
        !isStudyStartSfen(header.start_sfen) ||
        typeof header.root_key !== "string" ||
        !Array.isArray(header.root_moves) ||
        !record(positions) ||
        !Array.isArray(errors)
    )
        throw new BookSliceError({ code: "invalidSlice" });
    const startSfen = header.start_sfen;
    const rootMoves: unknown[] = header.root_moves;
    if (rootMoves.length > STUDY_LIMITS.lineLength) throw new StudyLimitError("lineLength");
    const rootId = studyRootNodeId(startSfen, STANDARD_STUDY_RULES);
    const tree: StudyTree = {
        version: 1,
        rootId,
        nodes: {
            [rootId]: {
                parentId: null,
                usiMove: null,
                children: [],
                comment: "",
                bookmarked: false,
                source: null,
            },
        },
    };
    const visited = new Set<string>();
    const stack = [{ position: parseStudySfen(startSfen), id: rootId, depth: 0 }];
    let nodeCount = 1;
    for (let current = stack.pop(); current; current = stack.pop()) {
        const { position, id, depth } = current;
        const key = positionToBookKey(position);
        if (depth === rootMoves.length && key !== header.root_key)
            throw new BookSliceError({ code: "rootPositionMismatch" });
        const entry = positions[key];
        if (entry !== undefined && (!record(entry) || !record(entry.moves)))
            throw new BookSliceError({ code: "invalidPosition" });
        const moves = (entry as { moves: Record<string, unknown> } | undefined)?.moves ?? {};
        let edges = rankedMoves(moves);
        if (depth < rootMoves.length) {
            const first = edges[0];
            if (!first || first.move !== rootMoves[depth] || first.row.origin !== "root_path")
                throw new BookSliceError({ code: "invalidRootPath" });
            edges = [first];
        }
        // 出口の局面は別の手順から何度着いてもよい。合流で外すのは、先に辿る手のある局面だけ。
        if (edges.length > 0) {
            if (visited.has(key))
                throw new BookSliceError(
                    { code: "duplicatePosition" },
                    "定跡の木に同じ局面が 2 回あります",
                );
            visited.add(key);
        }
        const children: { position: PositionState; id: string; depth: number }[] = [];
        for (const { move, row } of edges) {
            if (depth >= STUDY_LIMITS.lineLength) throw new StudyLimitError("lineLength");
            if (nodeCount >= STUDY_LIMITS.nodesPerStudy) throw new StudyLimitError("nodesPerStudy");
            const value = row.value_black;
            if (value !== null && (typeof value !== "number" || !Number.isSafeInteger(value)))
                throw new BookSliceError({ code: "invalidScore" });
            if (!isStudyUsiMove(move)) throw new BookSliceError({ code: "invalidMove" });
            const next = applyUsiMoveStrict(position, move);
            if (!next.ok || (move.startsWith("P*") && isCheckmate(next.next)))
                throw new BookSliceError({
                    code: "illegalMove",
                    move,
                    position,
                    previousMove: tree.nodes[id].usiMove,
                });
            const childId = studyChildNodeId(id, move);
            tree.nodes[id].children.push(childId);
            tree.nodes[childId] = {
                parentId: id,
                usiMove: move,
                children: [],
                comment: "",
                bookmarked: false,
                source: {
                    kind: "book",
                    score: value === null ? null : { kind: "cp", value },
                    pv: null,
                    elapsedMs: null,
                },
            };
            nodeCount++;
            children.push({ position: next.next, id: childId, depth: depth + 1 });
        }
        stack.push(...children.reverse());
    }
    assertTreeBytes(tree);
    return {
        startSfen,
        tree,
        meta: { bookSlice: match[2], bookSliceMaster: header.master.name },
        errorCount: errors.length,
    };
}
