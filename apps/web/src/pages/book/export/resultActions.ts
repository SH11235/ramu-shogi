import type { ExportDone } from "./exportStore";

export type ResultAction = "save" | "keep" | "open" | "choose" | "again";

/**
 * 結果の下に並べる操作。先頭が主ボタン。
 * ダウンロードで渡したときは保存できたか分からないので、保存し直す道も残す。
 */
export function resultActions(
    { handle, downloaded, kept, notSaved }: Omit<ExportDone, "kind" | "result">,
    /** 書き出しを始めた後に、足した手が変わった。 */
    outdated: boolean,
): ResultAction[] {
    const openable = handle !== null || kept !== null;
    const primary: ResultAction = openable ? "open" : downloaded ? "choose" : "save";
    const others: [ResultAction, boolean][] = [
        ["save", handle === null],
        ["keep", kept === null],
        ["again", outdated || notSaved],
    ];
    return [primary, ...others.flatMap(([action, shown]) => (shown ? action : []))].filter(
        (action, i, all) => all.indexOf(action) === i,
    );
}
