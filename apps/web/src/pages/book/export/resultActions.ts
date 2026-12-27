import type { ExportDone } from "./exportStore";

export type ResultAction = "save" | "open" | "again";

interface ResultActions {
    /** 並べる順。 */
    actions: ResultAction[];
    primary: ResultAction;
}

/** 結果の下に並べる操作。保存していないうちは保存を、した後は開くのを勧める。 */
export function resultActions(
    { handle, downloaded, kept, problem }: Omit<ExportDone, "kind" | "result">,
    /** 書き出しを始めた後に、足した手が変わった。 */
    outdated: boolean,
): ResultActions {
    const readable = handle !== null || kept !== null;
    if (problem?.failure === "lost") {
        return { actions: readable ? ["again", "open"] : ["again"], primary: "again" };
    }
    const placed = handle !== null || downloaded;
    if (outdated) return { actions: ["again", placed ? "open" : "save"], primary: "again" };
    if (handle) return { actions: ["open"], primary: "open" };
    // ダウンロードは終わりが分からないので、続けて押しても開かないように、保存のボタンを動かさない。
    return { actions: ["save", "open"], primary: downloaded ? "open" : "save" };
}
