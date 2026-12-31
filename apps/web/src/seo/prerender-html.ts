import { LOCALES, type Translator } from "@shogi/i18n";
import { PAGE_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { pageFrameClass } from "../components/pageFrame";
import {
    canonicalUrl,
    formatDocumentTitle,
    isLocalizedPublicPath,
    type PublicRouteMeta,
} from "./route-meta";

// 共通の index.html を、公開ページごとの head と本文に書き換える。
// 本文は #root に入れ、画面の用意ができてからの createRoot の初回描画で画面に置き換わる。JavaScript を
// 実行しないクローラーにも、起動前の利用者にも同じものを見せる（隠すとクローキングとみなされ得る）。
// クラス名は Tailwind が src を走査して CSS に含めるので、ここに文字列で書く。

function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

// 画面の用意に時間がかかる間、帯の下の縁で読み込み中だと知らせる線。本文は読めて押せるので、場所を取らずに
// 重ねる。すぐ開く通信では出さないよう 1 秒待って動かし、JavaScript を止めた環境では出さない。
const PROGRESS_LINE =
    '<div aria-hidden="true" class="absolute inset-x-0 -bottom-px h-0.5 overflow-hidden [@media(scripting:none)]:hidden"><div class="h-full w-1/4 animate-[startup-progress_1.6s_ease-in-out_1s_infinite_backwards] bg-wafuu-shu motion-reduce:w-full motion-reduce:animate-[startup-progress-fade_2s_ease-in-out_1s_infinite_backwards]"></div></div>';

function renderBody(meta: PublicRouteMeta, tr: Translator): string {
    const paragraphs = meta.paragraphs
        .map((text) => `<p class="leading-relaxed text-wafuu-sumi-light">${escapeHtml(text)}</p>`)
        .join("");
    const links = meta.links
        .map(
            (link) =>
                `<li><a class="text-wafuu-ai underline" href="${escapeHtml(link.path)}">${escapeHtml(link.label)}</a></li>`,
        )
        .join("");
    return [
        '<div class="min-h-dvh bg-background text-wafuu-sumi">',
        '<header class="relative border-b border-border bg-wafuu-washi-warm px-4">',
        '<div class="flex h-10 items-center text-sm">',
        `<a class="font-semibold text-wafuu-sumi" href="${escapeHtml(homePath(tr))}">${escapeHtml(tr.t("seo.siteName"))}</a>`,
        `</div>${PROGRESS_LINE}</header>`,
        `<main class="${pageFrameClass(meta.frame)}">`,
        `<h1 class="${PAGE_TITLE_CLASS}">${escapeHtml(meta.heading)}</h1>`,
        paragraphs,
        `<nav aria-label="${escapeHtml(tr.t("seo.pageNav"))}"><ul class="flex flex-wrap gap-x-4 gap-y-2 text-sm">${links}</ul></nav>`,
        "</main></div>",
    ].join("");
}

function homePath(tr: Translator): string {
    return tr.locale === "ja" ? "/" : `/${tr.locale}`;
}

/** 同じページの各言語の URL。x-default は日本語 (接頭辞なし) の URL。訳し終えていないページには付けない */
function alternateLinks(path: string): string {
    if (!isLocalizedPublicPath(path)) return "";
    return [
        ...LOCALES.map(
            (locale) =>
                `<link rel="alternate" hreflang="${locale}" href="${escapeHtml(canonicalUrl(path, locale))}" />`,
        ),
        `<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonicalUrl(path, "ja"))}" />`,
    ].join("\n    ");
}

const OG_LOCALES: Readonly<Record<Translator["locale"], string>> = {
    ja: "ja_JP",
    en: "en_US",
    "zh-CN": "zh_CN",
    "zh-TW": "zh_TW",
};

const HTML_LANG_RE = /<html lang="[^"]*">/;
const TITLE_RE = /<title>[^<]*<\/title>/;
const ROOT_RE = /<div id="root"><\/div>/;
const JSON_LD_RE = /\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/;

function metaTagRe(attribute: "name" | "property", key: string): RegExp {
    return new RegExp(`<meta ${attribute}="${key}" content="[^"]*"\\s*/?>`);
}

/**
 * 書き換えに使う目印（title・description・og:title・og:description・#root）が一つでも
 * 見つからなければ null を返す。呼び出し側は元の HTML をそのまま返す。
 */
export function renderPublicPageHtml(
    shell: string,
    meta: PublicRouteMeta,
    tr: Translator,
): string | null {
    const title = formatDocumentTitle(meta.label, tr);
    const canonical = canonicalUrl(meta.path, tr.locale);
    const replacements: [RegExp, string][] = [
        [HTML_LANG_RE, `<html lang="${tr.locale}">`],
        [
            metaTagRe("property", "og:locale"),
            `<meta property="og:locale" content="${OG_LOCALES[tr.locale]}" />`,
        ],
        [
            metaTagRe("property", "og:site_name"),
            `<meta property="og:site_name" content="${escapeHtml(tr.t("seo.siteName"))}" />`,
        ],
        [TITLE_RE, `<title>${escapeHtml(title)}</title>`],
        [
            metaTagRe("name", "description"),
            `<meta name="description" content="${escapeHtml(meta.description)}" />`,
        ],
        [
            metaTagRe("property", "og:title"),
            `<meta property="og:title" content="${escapeHtml(title)}" />\n    <meta property="og:url" content="${escapeHtml(canonical)}" />\n    <link rel="canonical" href="${escapeHtml(canonical)}" />\n    ${alternateLinks(meta.path)}`,
        ],
        [
            metaTagRe("property", "og:description"),
            `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
        ],
        [ROOT_RE, `<div id="root">${renderBody(meta, tr)}</div>`],
    ];

    let html = shell;
    for (const [pattern, replacement] of replacements) {
        if (!pattern.test(html)) return null;
        html = html.replace(pattern, () => replacement);
    }
    // サイト全体を表す WebApplication の構造化データ (日本語) は日本語のトップにだけ置く
    if (meta.path !== "/" || tr.locale !== "ja") html = html.replace(JSON_LD_RE, "");
    return html;
}
