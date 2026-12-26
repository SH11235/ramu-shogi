import { expect, it } from "vitest";
import type { ExportDone } from "./exportStore";
import { resultActions } from "./resultActions";

const DONE = {
    moves: 1,
    included: new Set<string>(),
    saving: null,
    handle: null,
    downloaded: false,
    kept: null,
    notSaved: false,
} satisfies Omit<ExportDone, "kind" | "result">;
const handle = {} as FileSystemFileHandle;
const kept = {} as NonNullable<ExportDone["kept"]>;

it.each([
    ["まだ置いていない", {}, ["save", "keep"]],
    ["保存先が分かっている", { handle }, ["open", "keep"]],
    ["ダウンロードで渡した", { downloaded: true }, ["choose", "save", "keep"]],
    ["端末に置いた", { kept }, ["open", "save"]],
    ["保存に失敗した", { notSaved: true }, ["save", "keep", "again"]],
])("%s", (_name, change, expected) => {
    expect(resultActions({ ...DONE, ...change }, false)).toEqual(expected);
});

it("始めた後に手を足したら、書き出し直せる", () => {
    expect(resultActions({ ...DONE, handle }, true)).toEqual(["open", "keep", "again"]);
});
