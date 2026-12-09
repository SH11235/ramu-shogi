import type { Locale } from "./locales";
import type { ArgsOf, PlainMessageId, RichMessageId, RichValuesOf, Translator } from "./translator";

// 表示言語は起動時に 1 つに決め、切り替えはページの読み直しで行う。
// そのため訳した文を React の状態に持たず、どの層からも同じ関数で引ける。

let active: Translator | null = null;

export function setActiveTranslator(translator: Translator): void {
    active = translator;
}

function current(): Translator {
    if (!active) {
        throw new Error(
            "表示言語の辞書を読む前に文を引いた。モジュールの読み込み時 (トップレベル) に t() を呼ばず、描画や処理の中で呼ぶ",
        );
    }
    return active;
}

/** いまの表示言語の Translator。Translator を受け取る関数 (Worker と共用のもの) に渡す */
export function activeTranslator(): Translator {
    return current();
}

export function getLocale(): Locale {
    return current().locale;
}

/** 表示言語の文。引数の過不足は型で検査する */
export function t<K extends PlainMessageId>(id: K, ...args: ArgsOf<K>): string {
    return current().t(id, ...args);
}

/**
 * タグ (`<link>…</link>` など) を部品に置き換えた文。タグの名前ごとに、中の文字を受け取って部品を返す関数を渡す。
 * React の要素を返すときは、返した配列をそのまま描けばよい (要素に key が要るなら関数の中で付ける)。
 */
export function tRich<K extends RichMessageId, R>(
    id: K,
    values: RichValuesOf<K, R>,
): Array<string | R> {
    return current().rich(id, values);
}

/** 表示言語の書き方の数 (桁区切りなど) */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    return current().number(value, options);
}

/** 表示言語の書き方の日時 */
export function formatDateTime(value: Date | number, options?: Intl.DateTimeFormatOptions): string {
    return current().dateTime(value, options);
}

/**
 * 訳した文を 2 つ並べるときの区切り。英語は空白、日本語・中国語は区切らない
 * (文の終わりの句点が区切りになる)
 */
export function sentenceSeparator(): string {
    return current().locale === "en" ? " " : "";
}
