import type { BookLine, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { openingAlong, SAMPLE_ID } from "../sample";

type Named = Pick<OpenBook, "id" | "name" | "format">;

/** ブラウザがダウンロードの名前で `_` に替える文字。先に替えて、コマンドの文と食い違わないようにする。 */
const UNSAFE = /["*/:<>?\\|\p{Cc}]/gu;

const safe = (name: string) => name.replace(UNSAFE, "_");

/** 拡張子を除いた、保存するファイルの名前の頭。 */
const stemOf = ({ id, name }: Pick<Named, "id" | "name">) =>
    id === SAMPLE_ID ? t("bookPage.open.sample") : name.replace(/\.(db|ybb)$/i, "");

/** 足した手を入れた定跡の名前。もう入れた定跡から続けて書き出したら、見分けられるように回数を付ける。 */
function mergedName(stem: string): string {
    const nameOf = (n: number, name: string) => t("bookPage.export.mergedName", { n, name });
    const counts = Array.from({ length: 99 }, (_, i) => i + 1);
    const before = counts.find((n) => stem.startsWith(nameOf(n, "")));
    return before ? nameOf(before + 1, stem.slice(nameOf(before, "").length)) : nameOf(1, stem);
}

/** 保存するファイルの名前。書き出した定跡の形式は、元と同じ。 */
export function outputNames(book: Named) {
    const stem = stemOf(book);
    return {
        /** 並んで保存されるので、`exported` と同じ順で、違う所を頭に置く。 */
        added: safe(`${t("bookPage.export.addedName", { name: stem })}.db`),
        /** 開くと表題になり、狭い札では後ろが切れるので、元と違う所を頭に置く。 */
        exported: safe(`${mergedName(stem)}.${book.format}`),
        /** コマンドで作る定跡。ふつうの名前に、引用符の要る字を足さない。 */
        merged: safe(`${stem}-merged.${book.format}`),
    };
}

/** 書き出せた知らせ。保存するときの名前で言う。 */
export const madeText = (book: Named) =>
    t("bookPage.export.made", { name: outputNames(book).exported });

/** ` 12手目3二金から` のような、切り出した定跡の名前にだけ付く終わり。 */
function cutSuffixes(): RegExp[] {
    const [move, name] = ["\uE000", "\uE001"];
    const names = [
        t("bookPage.cut.fromMove", { n: 7, move, name }),
        t("bookPage.cut.fromPly", { n: 7, name }),
        t("bookPage.cut.fromPly", { n: 0, name }),
    ];
    return names.map((text) => {
        const [, suffix] = text.split(name);
        const pattern = suffix.replace(/[()]/g, "\\$&").replace("7", "\\d+");
        return new RegExp(`${pattern.replace(move, "\\S+")}$`, "u");
    });
}

/** 切り出した定跡からまた切り出したときに、起点を 2 つ並べない。 */
const withoutStart = (stem: string) =>
    cutSuffixes().reduce((rest, suffix) => rest.replace(suffix, ""), stem) || stem;

/**
 * 切り出した定跡の名前。何の定跡かを頭に、起点の手数と手を後に置く。
 * `line` は起点までの手順、`move` は起点へ進んだ手の表示の名前で、開始局面なら空。
 */
export function cutName(book: Named, line: BookLine, move: string): string {
    const n = line.startPly + line.moves.length;
    const opening = book.id === SAMPLE_ID ? openingAlong(line) : undefined;
    const name = opening ? t(`bookPage.open.opening.${opening}`) : withoutStart(stemOf(book));
    const cut =
        move === ""
            ? t("bookPage.cut.fromPly", { n, name })
            : t("bookPage.cut.fromMove", { n, move, name });
    return safe(`${cut}.${book.format}`);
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
