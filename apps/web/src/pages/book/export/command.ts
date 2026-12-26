import type { OpenBook } from "@shogi/book-client";
import { SAMPLE_ID } from "../sample";

export interface OutputNames {
    /** 足した手だけの定跡。 */
    added: string;
    /** 書き出した定跡。形式は元の定跡と同じ。 */
    merged: string;
    cut: string;
}

/** 保存するファイルの名前。コマンドの文にも同じ名前が出る。 */
export function outputNames({ id, name, format }: Pick<OpenBook, "id" | "name" | "format">) {
    const base = id === SAMPLE_ID ? "sample" : name.replace(/\.(db|ybb)$/i, "");
    // ブラウザがダウンロードの名前で `_` に替える文字は先に替え、コマンドの文と食い違わないようにする。
    const stem = base.replace(/["*/:<>?\\|\p{Cc}]/gu, "_");
    return {
        added: `${stem}-added.db`,
        merged: `${stem}-merged.${format}`,
        cut: `${stem}-cut.${format}`,
    } satisfies OutputNames;
}

/** シェルが 1 つの語としてそのまま受け取る形にする。 */
function shellWord(path: string): string {
    // `-` で始まる名前は、引用符で囲んでもオプションとして読まれる。
    const word = path.startsWith("-") ? `./${path}` : path;
    if (/^[\w@%+:,./-]+$/.test(word)) return word;
    return `'${word.replaceAll("'", "'\\''")}'`;
}

/** POSIX シェルに貼ると、このブラウザの書き出しと同じことをする `book_merge` のコマンド。 */
export function mergeCommand({
    base,
    added,
    merged,
}: {
    base: string;
    /** 足した手が無ければ null。評価値を伝え直すだけになる。 */
    added: string | null;
    merged: string;
}): string {
    const add = added === null ? [] : ["--add", added];
    const paths = ["--base", base, ...add, "--out", merged];
    return ["book_merge", ...paths.map((word, i) => (i % 2 ? shellWord(word) : word))].join(" ");
}
