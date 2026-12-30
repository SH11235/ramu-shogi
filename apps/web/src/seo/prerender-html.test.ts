import { createTranslator, type Locale, type Translator } from "@shogi/i18n";
import { seoCatalog } from "@shogi/i18n/seo";
import { PAGE_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { describe, expect, it } from "vitest";
import SHELL from "../../index.html?raw";
import { pageFrameClass } from "../components/pageFrame";
import { renderPublicPageHtml } from "./prerender-html";
import {
    isLocalizedPublicPath,
    PUBLIC_PATHS,
    type PublicRouteMeta,
    resolvePublicRouteMeta,
} from "./route-meta";

function translator(locale: Locale): Translator {
    return createTranslator(locale, seoCatalog(locale));
}

const ja = translator("ja");
const en = translator("en");

function metaFor(path: string, tr: Translator = ja): PublicRouteMeta {
    const meta = resolvePublicRouteMeta(path, tr);
    if (!meta) throw new Error(`not a public route: ${path}`);
    return meta;
}

function count(html: string, needle: string): number {
    return html.split(needle).length - 1;
}

describe("renderPublicPageHtml", () => {
    it.each(PUBLIC_PATHS)("%s の head と本文を書き込む", (path) => {
        const meta = metaFor(path);
        const html = renderPublicPageHtml(SHELL, meta, ja);
        expect(html).not.toBeNull();
        expect(count(html ?? "", '<link rel="canonical"')).toBe(1);
        expect(count(html ?? "", 'property="og:url"')).toBe(1);
        expect(count(html ?? "", "<title>")).toBe(1);
        expect(count(html ?? "", 'rel="alternate" hreflang=')).toBe(
            isLocalizedPublicPath(path) ? 5 : 0,
        );
        expect(html).toContain(`<h1 class="${PAGE_TITLE_CLASS}">${meta.heading}</h1>`);
        expect(html).toContain(`<main class="${pageFrameClass(meta.frame)}">`);
        expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    });

    it("ページの title・説明・正規 URL を入れる", () => {
        const html = renderPublicPageHtml(SHELL, metaFor("/play"), ja) ?? "";
        expect(html).toContain("<title>AI対局 | ラム将棋</title>");
        expect(html).toContain('<meta property="og:title" content="AI対局 | ラム将棋" />');
        expect(html).toContain(
            '<link rel="canonical" href="https://ramu-shogi.sh11235.com/play" />',
        );
        expect(html).toContain('<meta name="description" content="ブラウザ内で動く NNUE エンジン');
        expect(html).toContain('<html lang="ja">');
    });

    it("言語別のページは、その言語の文・lang・正規 URL と、各言語への hreflang を持つ", () => {
        const html = renderPublicPageHtml(SHELL, metaFor("/", en), en) ?? "";
        expect(html).toContain('<html lang="en">');
        expect(html).toContain('<meta property="og:locale" content="en_US" />');
        expect(html).toContain('<meta property="og:site_name" content="Ramu Shogi" />');
        expect(html).toContain('<link rel="canonical" href="https://ramu-shogi.sh11235.com/en" />');
        expect(html).toContain(
            '<link rel="alternate" hreflang="zh-TW" href="https://ramu-shogi.sh11235.com/zh-TW" />',
        );
        expect(html).toContain(
            '<link rel="alternate" hreflang="x-default" href="https://ramu-shogi.sh11235.com/" />',
        );
        expect(html).toContain('href="/en/play"');
        expect(html).not.toContain("ブラウザでAIや人と");
    });

    it("WebApplication の構造化データは日本語のトップにだけ残す", () => {
        expect(renderPublicPageHtml(SHELL, metaFor("/"), ja)).toContain("application/ld+json");
        expect(renderPublicPageHtml(SHELL, metaFor("/play"), ja)).not.toContain(
            "application/ld+json",
        );
        expect(renderPublicPageHtml(SHELL, metaFor("/", en), en)).not.toContain(
            "application/ld+json",
        );
    });

    it("文言の HTML の特殊文字をエスケープする", () => {
        const meta = { ...metaFor("/play"), heading: '<b>"&</b>' };
        expect(renderPublicPageHtml(SHELL, meta, ja)).toContain("&lt;b&gt;&quot;&amp;&lt;/b&gt;");
    });

    it("目印が欠けていれば null を返す", () => {
        expect(
            renderPublicPageHtml(SHELL.replace('<div id="root"></div>', ""), metaFor("/"), ja),
        ).toBeNull();
        expect(
            renderPublicPageHtml(SHELL.replace(/<title>.*<\/title>/, ""), metaFor("/"), ja),
        ).toBeNull();
    });
});
