import { expect, it } from "vitest";
import type { ExportDone } from "./exportStore";
import { resultActions } from "./resultActions";
import type { SaveFailure } from "./saveFailure";

const DONE: Omit<ExportDone, "kind" | "result"> = {
    included: new Set<string>(),
    saving: null,
    handle: null,
    downloaded: false,
    kept: null,
    problem: null,
};
const handle = {} as FileSystemFileHandle;
const kept = {} as NonNullable<ExportDone["kept"]>;
const problem = (failure: SaveFailure) => ({ problem: { of: "save" as const, failure } });

/** 並べる操作。勧めるものに * を付ける。 */
const shown = (change: Partial<typeof DONE>, outdated = false) => {
    const { actions, primary } = resultActions({ ...DONE, ...change }, outdated);
    return actions.map((action) => (action === primary ? `${action}*` : action)).join(" ");
};

it.each([
    ["まだ保存していない", {}, "save* open"],
    ["保存先が分かっている", { handle }, "save open*"],
    ["ダウンロードで渡した", { downloaded: true }, "save open*"],
    ["開けずに、ブラウザにだけ残っている", { kept }, "save* open"],
    ["保存先の空きが足りない", problem("full"), "save* open"],
    ["書き出したものが消えた", problem("lost"), "again*"],
    ["保存した後に、端末のものが消えた", { handle, ...problem("lost") }, "again* open"],
])("%s", (_name, change, expected) => {
    expect(shown(change)).toBe(expected);
});

it("始めた後に手を足したら、書き出し直すほうを勧める", () => {
    expect(shown({}, true)).toBe("again* save");
    expect(shown({ handle }, true)).toBe("again* open");
    expect(shown({ downloaded: true }, true)).toBe("again* open");
});
