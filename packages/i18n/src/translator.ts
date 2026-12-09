import { createIntl, createIntlCache, type IntlShape } from "@formatjs/intl";
import type { MessageArgs, MessageTags } from "./generated/message-types";
import { type Locale, SOURCE_LOCALE } from "./locales";

export type MessageId = keyof MessageArgs;

/** 文中にタグを持たない文。`t` で文字列にできる */
export type PlainMessageId = Exclude<MessageId, keyof MessageTags>;

/** 引数もタグも持たない文。ID だけを持ち回る表 (メニューの項目など) に使う */
export type SimpleMessageId = {
    [K in PlainMessageId]: MessageArgs[K] extends undefined ? K : never;
}[PlainMessageId];

/** 文中にタグを持つ文。`rich` でタグを部品に置き換える */
export type RichMessageId = keyof MessageTags;

type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;

/**
 * 文の ID と引数を対応づける。引数の要らない文は ID が 1 つに決まらなくてもよい (表に持った ID など)。
 * 引数の要る文で ID が 1 つに決まらない (`a | b` 型の) 呼び出しは、対応を検査できないので型エラーにする。
 */
export type ArgsOf<K extends MessageId> = [MessageArgs[K]] extends [undefined]
    ? []
    : true extends IsUnion<K>
      ? [never]
      : [values: MessageArgs[K]];

type RichValues<K extends RichMessageId, R> = (MessageArgs[K] extends undefined
    ? unknown
    : MessageArgs[K]) & {
    [Tag in MessageTags[K]]: (chunks: Array<string | R>) => R;
};

/** 言語ごとの辞書。キーは `<名前空間>.<キー>` */
export type Catalog = Readonly<Record<string, string>>;

export interface Translator {
    readonly locale: Locale;
    t<K extends PlainMessageId>(id: K, ...args: ArgsOf<K>): string;
    rich<K extends RichMessageId, R>(
        id: K,
        values: RichValues<K, R> & (true extends IsUnion<K> ? never : unknown),
    ): Array<string | R>;
    number(value: number, options?: Intl.NumberFormatOptions): string;
    dateTime(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
}

export interface TranslatorOptions {
    /** 辞書に無い文・書式の誤りを知らせる。省略時は console.error */
    onError?: (error: unknown) => void;
    /** 日時を表示する時間帯。省略時は実行環境の時間帯 */
    timeZone?: string;
}

/**
 * 1 つの言語の辞書から、文の整形と数・日時の書式を作る。React の外 (Worker・関数) でも使う。
 * 辞書に無い文は ID をそのまま返す (検査で全言語の文が揃うことを保証している)。
 */
export function createTranslator(
    locale: Locale,
    catalog: Catalog,
    options: TranslatorOptions = {},
): Translator {
    const intl: IntlShape<string> = createIntl(
        {
            locale,
            defaultLocale: SOURCE_LOCALE,
            messages: catalog,
            timeZone: options.timeZone,
            onError: options.onError ?? ((error) => console.error(error)),
        },
        createIntlCache(),
    );
    return {
        locale,
        t(id, ...args) {
            return intl.formatMessage({ id }, args[0] as Record<string, string | number | Date>);
        },
        rich(id, values) {
            const result: unknown = intl.formatMessage(
                { id },
                values as unknown as Parameters<IntlShape<string>["formatMessage"]>[1],
            );
            return Array.isArray(result) ? result : [result as string];
        },
        number(value, numberOptions) {
            return intl.formatNumber(value, numberOptions);
        },
        dateTime(value, dateOptions) {
            return intl.formatDate(value, dateOptions);
        },
    };
}
