import { createTranslator, LOCALES } from "@shogi/i18n";
import { seoCatalog } from "@shogi/i18n/seo";
import { describe, expect, it } from "vitest";
import indexHtml from "../../index.html?raw";
import sitemap from "../../public/sitemap.xml?raw";
import {
    canonicalUrl,
    formatDocumentTitle,
    isLocalizedPublicPath,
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
    it("sitemap.xml は公開ページを持ち、訳し終えたページだけ全言語の URL と hreflang を持つ", () => {
        const entries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
            loc: /<loc>([^<]+)<\/loc>/.exec(body)?.[1],
            alternates: [...body.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map(
                ([, lang, href]) => `${lang} ${href}`,
            ),
        }));
        const expected = PUBLIC_PATHS.flatMap((path) => {
            if (!isLocalizedPublicPath(path)) {
                return [{ loc: canonicalUrl(path, "ja"), alternates: [] as string[] }];
            }
            const alternates = [
                ...LOCALES.map((locale) => `${locale} ${canonicalUrl(path, locale)}`),
                `x-default ${canonicalUrl(path, "ja")}`,
            ];
            return LOCALES.map((locale) => ({ loc: canonicalUrl(path, locale), alternates }));
        });
        expect(entries).toEqual(expected);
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
