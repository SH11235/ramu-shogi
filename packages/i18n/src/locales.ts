export const LOCALES = ["ja", "en", "zh-CN", "zh-TW"] as const;

export type Locale = (typeof LOCALES)[number];

/** 訳文の原本。ほかの言語の訳はこの言語の文から作る */
export const SOURCE_LOCALE: Locale = "ja";

/** 表示言語を覚える cookie。Worker が公開ページの言語別 URL へ移すときにも読む */
const LOCALE_COOKIE = "ramu_locale";

/** URL の先頭に置く言語。日本語は接頭辞なしの URL を使う */
export const PREFIXED_LOCALES = ["en", "zh-CN", "zh-TW"] as const satisfies readonly Locale[];

export type PrefixedLocale = (typeof PREFIXED_LOCALES)[number];

export function isLocale(value: unknown): value is Locale {
    return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * ブラウザの言語タグ (`navigator.languages`・Accept-Language の各項目) を表示言語に当てる。
 * 中国語は文字の指定 (Hant・Hans) を優先し、無ければ台湾・香港・マカオを繁体字、ほかを簡体字にする。
 */
export function matchLocale(tag: string): Locale | null {
    const lower = tag.trim().toLowerCase();
    if (lower === "ja" || lower.startsWith("ja-")) return "ja";
    if (lower === "en" || lower.startsWith("en-")) return "en";
    if (lower === "zh" || lower.startsWith("zh-")) {
        const parts = lower.split("-");
        if (parts.includes("hant")) return "zh-TW";
        if (parts.includes("hans")) return "zh-CN";
        return parts.some((part) => ["tw", "hk", "mo"].includes(part)) ? "zh-TW" : "zh-CN";
    }
    return null;
}

/**
 * 優先順に並んだ言語タグから表示言語を選ぶ。どれにも当たらなければ英語にする
 * (日本語・中国語を読まない人には英語のほうが読める)。言語タグが無いときは `whenEmpty`。
 */
export function negotiateLocale(tags: readonly string[], whenEmpty: Locale): Locale {
    for (const tag of tags) {
        const locale = matchLocale(tag);
        if (locale) return locale;
    }
    return tags.length > 0 ? "en" : whenEmpty;
}

interface AcceptLanguageEntry {
    tag: string;
    quality: number;
}

/** Accept-Language の各項目を、q 値の高い順 (同じ値は書かれた順) に並べる。q=0 も残す */
function acceptLanguageEntries(header: string | null | undefined): AcceptLanguageEntry[] {
    if (!header) return [];
    return header
        .split(",")
        .map((part, index) => {
            const [tag = "", ...params] = part.trim().split(";");
            const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
            const quality = q ? Number(q.slice(2)) : 1;
            return { tag: tag.trim(), quality: Number.isFinite(quality) ? quality : 0, index };
        })
        .filter((entry) => entry.tag !== "")
        .sort((a, b) => b.quality - a.quality || a.index - b.index)
        .map(({ tag, quality }) => ({ tag, quality }));
}

/** Accept-Language を q 値の高い順の言語タグに並べる */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
    return acceptLanguageEntries(header)
        .filter((entry) => entry.tag !== "*" && entry.quality > 0)
        .map((entry) => entry.tag);
}

/**
 * Accept-Language から表示言語を選ぶ。q=0 で断った言語は、`*` や英語への読み替えでも選ばない。
 * `*` は断っていない言語を英語から順に当てる。ヘッダーが無いか空なら `whenEmpty`
 */
export function negotiateAcceptLanguage(
    header: string | null | undefined,
    whenEmpty: Locale,
): Locale {
    const entries = acceptLanguageEntries(header);
    if (entries.length === 0) return whenEmpty;
    const refused = new Set(
        entries
            .filter((entry) => entry.quality <= 0)
            .flatMap((entry) => matchLocale(entry.tag) ?? []),
    );
    // `*;q=0` は、名指しで受け付けた言語のほかは全部断る
    const refusesOthers = entries.some((entry) => entry.tag === "*" && entry.quality <= 0);
    const named = new Set(
        entries
            .filter((entry) => entry.quality > 0)
            .flatMap((entry) => matchLocale(entry.tag) ?? []),
    );
    const accepts = (locale: Locale) =>
        !refused.has(locale) && (!refusesOthers || named.has(locale));
    const candidates = ["en", ...LOCALES] as const;
    const fallback = candidates.find(accepts) ?? whenEmpty;
    // `*` は名指ししていない言語に当たる (名指しした言語はその重みの順で選ぶ)
    const mentioned = new Set(entries.flatMap((entry) => matchLocale(entry.tag) ?? []));
    const unnamed = candidates.find((locale) => accepts(locale) && !mentioned.has(locale));
    for (const { tag, quality } of entries) {
        if (quality <= 0) continue;
        if (tag === "*") {
            if (unnamed) return unnamed;
            continue;
        }
        const locale = matchLocale(tag);
        if (locale && accepts(locale)) return locale;
    }
    return fallback;
}

/** cookie ヘッダー (`document.cookie` と同じ形) から保存した表示言語を読む */
export function readLocaleCookie(cookieHeader: string | null | undefined): Locale | null {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(";")) {
        const [name, ...rest] = part.trim().split("=");
        if (name === LOCALE_COOKIE) {
            // 壊れた値は覚えていないものとして扱う (起動を止めない)
            let value: string;
            try {
                value = decodeURIComponent(rest.join("="));
            } catch {
                return null;
            }
            return isLocale(value) ? value : null;
        }
    }
    return null;
}

/** 表示言語を 1 年覚える cookie の文字列。Worker も読めるよう path は `/` */
/**
 * 言語の切り替えで開き直す URL に付ける、選んだ言語。開き直しの要求が実際に送られたときだけ
 * 選んだ言語として覚える (対局中などでページを離れるのを取りやめたときに覚えないように)
 */
export const LOCALE_CHOICE_PARAM = "set-locale";

export function localeCookie(locale: Locale): string {
    return `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/**
 * パスの先頭の言語を外す。`/en/play` は `{ locale: "en", path: "/play" }`、
 * `/en` は `{ locale: "en", path: "/" }`、接頭辞がなければ `locale` は null。
 */
export function splitLocalePrefix(pathname: string): {
    locale: PrefixedLocale | null;
    path: string;
} {
    // ルーターと同じく大文字・小文字を区別しない (`/EN/play` も英語のページ)
    const lower = pathname.toLowerCase();
    for (const locale of PREFIXED_LOCALES) {
        const prefix = `/${locale.toLowerCase()}`;
        if (lower === prefix || lower.startsWith(`${prefix}/`)) {
            return { locale, path: pathname.slice(prefix.length) || "/" };
        }
    }
    return { locale: null, path: pathname };
}

/** 言語別のパス。日本語は接頭辞なし */
export function localizePath(path: string, locale: Locale): string {
    if (locale === SOURCE_LOCALE) return path;
    return path === "/" ? `/${locale}` : `/${locale}${path}`;
}

/** 言語の切り替えに出す名前。どの言語の画面でも、その言語自身の書き方で出す */
export const LOCALE_NAMES: Readonly<Record<Locale, string>> = {
    ja: "日本語",
    en: "English",
    "zh-CN": "简体中文",
    "zh-TW": "繁體中文",
};
