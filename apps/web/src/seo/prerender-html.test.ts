import { describe, expect, it } from "vitest";
import SHELL from "../../index.html?raw";
import { renderPublicPageHtml } from "./prerender-html";
import { PUBLIC_ROUTES, type PublicRouteMeta, resolvePublicRouteMeta } from "./route-meta";

function metaFor(path: string): PublicRouteMeta {
    const meta = resolvePublicRouteMeta(path);
    if (!meta) throw new Error(`not a public route: ${path}`);
    return meta;
}

function count(html: string, needle: string): number {
    return html.split(needle).length - 1;
}

describe("renderPublicPageHtml", () => {
    it.each(PUBLIC_ROUTES.map((route) => route.path))("%s の head と本文を書き込む", (path) => {
        const meta = metaFor(path);
        const html = renderPublicPageHtml(SHELL, meta);
        expect(html).not.toBeNull();
        expect(count(html ?? "", '<link rel="canonical"')).toBe(1);
        expect(count(html ?? "", 'property="og:url"')).toBe(1);
        expect(count(html ?? "", "<title>")).toBe(1);
        expect(html).toContain(
            `<h1 class="font-display text-3xl leading-tight text-wafuu-sumi">${meta.heading}</h1>`,
        );
        expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    });

    it("ページの title・説明・正規 URL を入れる", () => {
        const html = renderPublicPageHtml(SHELL, metaFor("/book-viewer")) ?? "";
        expect(html).toContain("<title>定跡ビュアー | ラム将棋</title>");
        expect(html).toContain('<meta property="og:title" content="定跡ビュアー | ラム将棋" />');
        expect(html).toContain(
            '<link rel="canonical" href="https://ramu-shogi.sh11235.com/book-viewer" />',
        );
        expect(html).toContain('<meta name="description" content="やねうら王形式の定跡ファイル');
    });

    it("WebApplication の構造化データはトップにだけ残す", () => {
        expect(renderPublicPageHtml(SHELL, metaFor("/"))).toContain("application/ld+json");
        expect(renderPublicPageHtml(SHELL, metaFor("/play"))).not.toContain("application/ld+json");
    });

    it("文言の HTML の特殊文字をエスケープする", () => {
        const meta = { ...metaFor("/play"), heading: '<b>"&</b>' };
        expect(renderPublicPageHtml(SHELL, meta)).toContain("&lt;b&gt;&quot;&amp;&lt;/b&gt;");
    });

    it("目印が欠けていれば null を返す", () => {
        expect(
            renderPublicPageHtml(SHELL.replace('<div id="root"></div>', ""), metaFor("/")),
        ).toBeNull();
        expect(
            renderPublicPageHtml(SHELL.replace(/<title>.*<\/title>/, ""), metaFor("/")),
        ).toBeNull();
    });
});
