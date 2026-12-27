import type { BookLine, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { openingAlong } from "../added/names";
import { SAMPLE_ID } from "../sample";

type Named = Pick<OpenBook, "id" | "name" | "format">;

/** ブラウザがダウンロードの名前で `_` に替える文字。先に替えて、コマンドの文と食い違わないようにする。 */
const UNSAFE = /["*/:<>?\\|\p{Cc}]/gu;

const safe = (name: string) => name.replace(UNSAFE, "_");

/** 拡張子を除いた、保存するファイルの名前の頭。 */
const stemOf = ({ id, name }: Pick<Named, "id" | "name">) =>
    id === SAMPLE_ID ? t("bookPage.open.sample") : name.replace(/\.(db|ybb)$/i, "");

/** 保存するファイルの名前。コマンドの文にも同じ名前が出る。書き出した定跡の形式は、元と同じ。 */
export function outputNames(book: Named) {
    const stem = stemOf(book);
    // 続けて開くと名前が表題になるので、見本では元と見分けられる言葉にする。
    const merged =
        book.id === SAMPLE_ID ? t("bookPage.export.mergedName", { name: stem }) : `${stem}-merged`;
    return { added: safe(`${stem}-added.db`), merged: safe(`${merged}.${book.format}`) };
}

/**
 * 切り出した定跡の名前。一覧で見分けられるように、起点の手数と手を読める形で入れる。
 * `line` は起点までの手順、`move` は起点へ進んだ手の表示の名前で、開始局面なら空。
 */
export function cutName(book: Named, line: BookLine, move: string): string {
    const n = line.startPly + line.moves.length;
    const from =
        move === "" ? t("bookPage.cut.fromPly", { n }) : t("bookPage.cut.fromMove", { n, move });
    const opening = book.id === SAMPLE_ID ? openingAlong(line) : undefined;
    const stem = opening ? t(`bookPage.open.opening.${opening}`) : stemOf(book);
    return safe(`${stem} ${from}.${book.format}`);
}

/** 道具をリポジトリから作って入れるコマンド。 */
export const INSTALL_COMMAND =
    "cargo install --locked --git https://github.com/SH11235/rshogi tools --bin book_merge";

/**
 * シェルが 1 つの語としてそのまま受け取る形にする。二重引用符は Windows の 2 つのシェルでも通るので、
 * 中で特別な意味を持つ字が無ければそれを使う。
 */
function shellWord(path: string): string {
    // `-` で始まる名前は、引用符で囲んでもオプションとして読まれる。
    const word = path.startsWith("-") ? `./${path}` : path;
    if (/^[\w+:./-]+$/.test(word)) return word;
    if (!/["$`\\!%]/.test(word)) return `"${word}"`;
    return `'${word.replaceAll("'", "'\\''")}'`;
}

/** 貼ると、このブラウザの書き出しと同じことをする `book_merge` のコマンド。 */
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
