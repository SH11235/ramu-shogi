import { describe, expect, it } from "vitest";
import { bookKeyFromPositionText } from "../book/tree";
import { parseBookSlice } from "./book-slice";
import { rshogiSliceText as rshogiSlice } from "./book-slice.fixture";
import { sha256Hex, utf8Encode } from "./sha256";
import { STUDY_HIRATE_SFEN, STUDY_LIMITS } from "./types";

const key = (...moves: string[]) =>
    bookKeyFromPositionText(["position startpos moves", ...moves].join(" "));
const row = (line_rank: number, value_black: number | null, origin = "tree") => ({
    line_rank,
    value_black,
    origin,
});
function fixture() {
    const positions: Record<string, { moves: Record<string, unknown> }> = {
        [key()]: { moves: { "7g7f": row(0, null, "root_path") } },
        [key("7g7f")]: {
            moves: { "8c8d": row(1, null), "3c3d": row(0, -81), "4c4d": { value_black: 10 } },
        },
        [key("7g7f", "3c3d")]: { moves: { "2g2f": row(0, 0) } },
    };
    return {
        format: "rshogi-book-slice",
        version: 1,
        header: {
            master: { name: "定跡甲" },
            start_sfen: STUDY_HIRATE_SFEN,
            root_moves: ["7g7f"],
            root_key: key("7g7f"),
        },
        content_sha256: "0".repeat(64),
        positions,
        errors: [{ message: "指せない手" }],
    };
}
function signed(slice: ReturnType<typeof fixture>) {
    const text = `${JSON.stringify(slice, null, 2)}\r\n`;
    return text.replace(slice.content_sha256, sha256Hex(utf8Encode(text)));
}
describe("定跡の切り出し", () => {
    it("根への一本道と順位順の変化を復元し、候補を除く", () => {
        const text = signed(fixture());
        const result = parseBookSlice(text);
        if (!result) throw new Error("切り出しを認識できません");
        expect(result.meta).toEqual({
            bookSlice: JSON.parse(text).content_sha256,
            bookSliceMaster: "定跡甲",
        });
        expect(result.errorCount).toBe(1);
        const { nodes, rootId } = result.tree;
        const children = (id: string) => nodes[id].children.map((child) => nodes[child]);
        const [root] = children(rootId);
        expect(root.usiMove).toBe("7g7f");
        expect(root.source).toEqual({ kind: "book", score: null, pv: null, elapsedMs: null });
        const [main, variation] = root.children.map((id) => nodes[id]);
        expect([main.usiMove, variation.usiMove]).toEqual(["3c3d", "8c8d"]);
        expect(main.source?.score).toEqual({ kind: "cp", value: -81 });
        expect(main.children.map((id) => nodes[id].source?.score)).toEqual([
            { kind: "cp", value: 0 },
        ]);
        expect(Object.keys(nodes)).toHaveLength(5);
    });
    it("末尾の改行が変わってもハッシュ不一致で断る", () => {
        expect(() => parseBookSlice(utf8Encode(signed(fixture()).trimEnd()).buffer)).toThrow(
            "ファイルが途中で変わっています",
        );
    });
    it("BOM と CRLF を含むファイルの元のバイト列を照合する", () => {
        const zero = "0".repeat(64);
        const text = `\uFEFF${JSON.stringify(fixture(), null, 2).replaceAll("\n", "\r\n")}`;
        const signed = text.replace(zero, sha256Hex(utf8Encode(text)));
        expect(parseBookSlice(utf8Encode(signed).buffer)?.errorCount).toBe(1);
        expect(() => parseBookSlice(utf8Encode(`${signed} `).buffer)).toThrow("改行や BOM");
        expect(() => parseBookSlice(signed.replaceAll("\r\n", "\n"))).toThrow("貼り付けると改行");
    });
    it.each([0, 2])("重複または欠番の順位 %i を断る", (rank) => {
        const slice = fixture();
        slice.positions[key("7g7f")].moves["8c8d"] = row(rank, null);
        expect(() => parseBookSlice(signed(slice))).toThrow("0 から連続");
    });
    it("根までの手順でも順位の欠番を断る", () => {
        const slice = fixture();
        slice.positions[key()].moves["2g2f"] = row(2, null);
        expect(() => parseBookSlice(signed(slice))).toThrow("0 から連続");
    });
    it.each(["missing", "illegal", "origin", "key"])("根への不正な手順 %s を断る", (invalid) => {
        const slice = fixture();
        if (invalid === "missing") slice.header.root_moves = ["2g2f"];
        if (invalid === "illegal") {
            slice.header.root_moves = ["7g7d"];
            slice.positions[key()].moves["7g7d"] = row(0, null, "root_path");
        }
        if (invalid === "origin") slice.positions[key()].moves["7g7f"] = row(0, null);
        if (invalid === "key") slice.header.root_key = key();
        expect(() => parseBookSlice(signed(slice))).toThrow();
    });
    function transposed(extraLeaf: boolean) {
        const slice = fixture();
        slice.header.root_moves = [];
        slice.header.root_key = key();
        slice.positions = {};
        for (const moves of [
            ["7g7f", "3c3d", "2g2f"],
            ["2g2f", "3c3d", "7g7f"],
        ]) {
            moves.forEach((move, i) => {
                const parent = key(...moves.slice(0, i));
                slice.positions[parent] ??= { moves: {} };
                const position = slice.positions[parent];
                position.moves[move] = row(Object.keys(position.moves).length, null);
            });
        }
        if (extraLeaf)
            slice.positions[key("7g7f", "3c3d", "2g2f")] = { moves: { "8c8d": row(0, 5) } };
        return slice;
    }
    it("別の手順で同じ出口の局面に着くのは受け付ける", () => {
        const result = parseBookSlice(signed(transposed(false)));
        expect(Object.keys(result?.tree.nodes ?? {})).toHaveLength(7);
    });
    it("先に辿る手のある局面に別の手順で着いたら断る", () => {
        expect(() => parseBookSlice(signed(transposed(true)))).toThrow("同じ局面");
    });
    it.each(["nodesPerStudy", "lineLength", "treeBytes"] as const)("%s の上限を守る", (limit) => {
        const original = STUDY_LIMITS[limit];
        Object.assign(STUDY_LIMITS, { [limit]: 1 });
        try {
            expect(() => parseBookSlice(signed(fixture()))).toThrow(limit);
        } finally {
            Object.assign(STUDY_LIMITS, { [limit]: original });
        }
    });
});

describe("rshogi が書いた切り出し", () => {
    it("そのまま取り込める", () => {
        const result = parseBookSlice(rshogiSlice);
        if (!result) throw new Error("切り出しを認識できません");
        const { nodes, rootId } = result.tree;
        const lines: string[] = [];
        const walk = (id: string, path: string[]) => {
            const node = nodes[id];
            const next = node.usiMove ? [...path, node.usiMove] : path;
            if (node.children.length === 0) lines.push(next.join(" "));
            for (const child of node.children) walk(child, next);
        };
        walk(rootId, []);
        expect(lines).toEqual(["2g2f", "7g7f 3c3d 8h2b+ 3a2b", "7g7f 3c3d 2g2f"]);
        expect(Object.keys(nodes)).toHaveLength(7);
        const score = (line: string) => {
            let id = rootId;
            for (const move of line.split(" "))
                id = nodes[id].children.find((child) => nodes[child].usiMove === move) ?? "";
            return nodes[id].source?.score ?? null;
        };
        expect(score("7g7f 3c3d 2g2f")).toBeNull();
        expect(score("7g7f 3c3d 8h2b+ 3a2b")).toEqual({ kind: "cp", value: 10 });
        expect(result.meta.bookSliceMaster).toBe("fixture");
    });
});
