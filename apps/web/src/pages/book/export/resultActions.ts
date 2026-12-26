import type { ExportDone } from "./exportStore";

export type ResultAction = "save" | "keep" | "open" | "again";

/**
 * 結果の下に並べる操作。先頭が主ボタン。
 * ダウンロードで渡したときは保存できたか分からないので、保存し直す道も残す。
 */
export function resultActions(
    { handle, downloaded, kept, problem }: Omit<ExportDone, "kind" | "result">,
    /** 書き出しを始めた後に、足した手が変わった。 */
    outdated: boolean,
): ResultAction[] {
    const placed = handle !== null || kept !== null;
    const lost = problem?.failure === "lost";
    const primary = lost && !placed ? "again" : placed || downloaded ? "open" : "save";
    const others: [ResultAction, boolean][] = [
        ["save", handle === null && !lost],
        // 保存した場所が分からない定跡は、開くときにブラウザに残す。
        ["keep", kept === null && !downloaded && !lost],
        ["again", outdated || lost || problem?.failure === "other"],
    ];
    return [
        primary,
        ...others.flatMap(([action, shown]) => (shown && action !== primary ? action : [])),
    ];
}
