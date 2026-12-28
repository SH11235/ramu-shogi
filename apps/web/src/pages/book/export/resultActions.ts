import type { ExportDone } from "./exportStore";

export type ResultAction = "save" | "open" | "again";

interface ResultActions {
    /** 並べる順。 */
    actions: ResultAction[];
    /** 勧める操作。保存した後は、どれも勧めない。続けて押すと、隣の別の操作になる。 */
    primary: ResultAction | null;
}

/** 結果の下に並べる操作。保存した後も、場所は替えない。 */
export function resultActions(
    { handle, downloaded, kept, problem }: Omit<ExportDone, "kind" | "result">,
    /** 書き出しを始めた後に、足した手が変わった。 */
    outdated: boolean,
): ResultActions {
    const readable = handle !== null || kept !== null;
    if (problem?.failure === "lost") {
        return { actions: readable ? ["again", "open"] : ["again"], primary: "again" };
    }
    // 変えた後の定跡と違うものを、開かせも保存させもしない。
    if (outdated) return { actions: ["again"], primary: "again" };
    const placed = handle !== null || downloaded;
    return { actions: ["save", "open"], primary: placed ? null : "save" };
}
