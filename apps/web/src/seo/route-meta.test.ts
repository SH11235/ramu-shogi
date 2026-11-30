import { describe, expect, it } from "vitest";
import indexHtml from "../../index.html?raw";
import sitemap from "../../public/sitemap.xml?raw";
import {
    canonicalUrl,
    formatDocumentTitle,
    PUBLIC_ROUTES,
    resolvePublicRouteMeta,
    SITE_ORIGIN,
} from "./route-meta";

describe("resolvePublicRouteMeta", () => {
    it("大文字・小文字と末尾スラッシュの違いを同じページとみなす", () => {
        expect(resolvePublicRouteMeta("/PLAY/")?.path).toBe("/play");
        expect(resolvePublicRouteMeta("/Public/Games")?.path).toBe("/public/games");
        expect(resolvePublicRouteMeta("/")?.path).toBe("/");
    });

    it("公開ページの子や個人のページは対象にしない", () => {
        expect(resolvePublicRouteMeta("/rshogi-viewer/players/abc")).toBeNull();
        expect(resolvePublicRouteMeta("/public/games/abc")).toBeNull();
        expect(resolvePublicRouteMeta("/studies")).toBeNull();
        expect(resolvePublicRouteMeta("/playx")).toBeNull();
    });
});

describe("公開ページの表", () => {
    it("sitemap.xml と同じページを持つ", () => {
        const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
        expect(PUBLIC_ROUTES.map(canonicalUrl).sort()).toEqual(locs.sort());
    });

    it("トップの title は index.html と同じにする", () => {
        const title = /<title>([^<]*)<\/title>/.exec(indexHtml)?.[1];
        expect(formatDocumentTitle("ラム将棋")).toBe(title);
        expect(formatDocumentTitle("定跡ビュアー")).toBe("定跡ビュアー | ラム将棋");
    });

    it("canonical は本番の origin を指す", () => {
        const meta = resolvePublicRouteMeta("/nnue");
        expect(meta && canonicalUrl(meta)).toBe(`${SITE_ORIGIN}/nnue`);
    });
});
