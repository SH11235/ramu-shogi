import { expect, it } from "vitest";
import type { ExportDone } from "./exportStore";
import { resultActions } from "./resultActions";
import type { SaveFailure } from "./saveFailure";

const DONE = {
    moves: 1,
    included: new Set<string>(),
    saving: null,
    handle: null,
    downloaded: null,
    kept: null,
    problem: null,
} as const satisfies Omit<ExportDone, "kind" | "result">;
const handle = {} as FileSystemFileHandle;
const kept = {} as NonNullable<ExportDone["kept"]>;
const problem = (failure: SaveFailure) => ({ problem: { of: "save" as const, failure } });

it.each([
    ["まだ置いていない", {}, ["save", "keep"]],
    ["保存先が分かっている", { handle }, ["open", "keep"]],
    ["ダウンロードで渡した", { downloaded: "unsure" as const }, ["open", "save"]],
    ["ブラウザに残した", { kept }, ["open", "save"]],
    ["保存先の空きが足りない", problem("full"), ["save", "keep"]],
    ["理由の分からない失敗", problem("other"), ["save", "keep", "again"]],
    ["書き出したものが消えた", problem("lost"), ["again"]],
    ["保存した後に、端末のものが消えた", { handle, ...problem("lost") }, ["open", "again"]],
])("%s", (_name, change, expected) => {
    expect(resultActions({ ...DONE, ...change }, false)).toEqual(expected);
});

it("始めた後に手を足したら、書き出し直せる", () => {
    expect(resultActions({ ...DONE, handle }, true)).toEqual(["open", "keep", "again"]);
});
