import type { MessageArgs } from "./generated/message-types";
import type { Locale } from "./locales";
import type { PlainMessageId, Translator } from "./translator";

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

type ArgsOf<K extends keyof MessageArgs> = MessageArgs[K] extends undefined
    ? []
    : [values: MessageArgs[K]];

/** 表示言語の文。引数の過不足は型で検査する */
export function t<K extends PlainMessageId>(id: K, ...args: ArgsOf<K>): string {
    return current().t(id, ...args);
}
