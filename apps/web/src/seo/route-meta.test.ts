import { createTranslator, LOCALES } from "@shogi/i18n";
import { seoCatalog } from "@shogi/i18n/seo";
import { describe, expect, it } from "vitest";
import indexHtml from "../../index.html?raw";
import sitemap from "../../public/sitemap.xml?raw";
import {
    canonicalUrl,
    formatDocumentTitle,
    isPublicPath,
    PUBLIC_PATHS,
    resolvePublicRouteMeta,
    SITE_ORIGIN,
} from "./route-meta";

const ja = createTranslator("ja", seoCatalog("ja"));
const en = createTranslator("en", seoCatalog("en"));

describe("resolvePublicRouteMeta", () => {
    it("大文字・小文字と末尾スラッシュの違いを同じページとみなす", () => {
        expect(resolvePublicRouteMeta("/PLAY/", ja)?.path).toBe("/play");
        expect(resolvePublicRouteMeta("/Public/Games", ja)?.path).toBe("/public/games");
        expect(resolvePublicRouteMeta("/", ja)?.path).toBe("/");
    });

    it("公開ページの子や個人のページは対象にしない", () => {
        expect(isPublicPath("/rshogi-viewer/players/abc")).toBe(false);
        expect(isPublicPath("/public/games/abc")).toBe(false);
        expect(isPublicPath("/studies")).toBe(false);
        expect(isPublicPath("/playx")).toBe(false);
    });

    it("サイト内のリンクは表示言語の URL にし、外部のリンクはそのまま", () => {
        const links = resolvePublicRouteMeta("/rshogi-viewer", en)?.links ?? [];
        expect(links.map((link) => link.path)).toContain("/en");
        expect(links.map((link) => link.path)).toContain("/en/rshogi-viewer/players");
        expect(links.some((link) => link.path.startsWith("https://github.com/"))).toBe(true);
    });
});

describe("公開ページの表", () => {
    it("sitemap.xml は全言語の URL を持つ", () => {
        const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
        const expected = PUBLIC_PATHS.flatMap((path) =>
            LOCALES.map((locale) => canonicalUrl(path, locale)),
        );
        expect(locs.sort()).toEqual(expected.sort());
    });

    it("トップの title は index.html と同じにする", () => {
        const title = /<title>([^<]*)<\/title>/.exec(indexHtml)?.[1];
        expect(formatDocumentTitle("ラム将棋", ja)).toBe(title);
        expect(formatDocumentTitle("研究ノート", ja)).toBe("研究ノート | ラム将棋");
    });

    it("canonical は本番の origin を指す", () => {
        expect(canonicalUrl("/nnue", "ja")).toBe(`${SITE_ORIGIN}/nnue`);
        expect(canonicalUrl("/nnue", "zh-CN")).toBe(`${SITE_ORIGIN}/zh-CN/nnue`);
        expect(canonicalUrl("/", "en")).toBe(`${SITE_ORIGIN}/en`);
    });
});
