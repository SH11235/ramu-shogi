import { describe, expect, it } from "vitest";
import headersFile from "../public/_headers?raw";
import wranglerToml from "../wrangler.toml?raw";

// [assets] と [env.stg.assets] の節の本文を取り出す。次の [ 見出しまでを節とする
function assetsSection(header: string): string {
    const start = wranglerToml.indexOf(`\n${header}\n`);
    expect(start, `${header} が無い`).toBeGreaterThanOrEqual(0);
    const body = wranglerToml.slice(start + header.length + 2);
    const next = body.search(/^\[/m);
    return next === -1 ? body : body.slice(0, next);
}

function runWorkerFirst(section: string): string[] {
    const match = section.match(/^run_worker_first = \[([^\]]*)\]/m);
    expect(match, "run_worker_first が無い").not.toBeNull();
    return [...(match?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe.each(["[assets]", "[env.stg.assets]"])("wrangler.toml の %s", (header) => {
    const section = assetsSection(header);

    it("欠けたファイルに SPA の index.html を返さない", () => {
        expect(section).toMatch(/^not_found_handling = "none"$/m);
    });

    it("ハッシュ付きのファイル・画像・音声・版情報は Worker を通さない", () => {
        expect(runWorkerFirst(section)).toEqual([
            "/*",
            "!/assets/*",
            "!/pieces/*",
            "!/sounds/*",
            "!/ramu.jpeg",
            "!/apple-touch-icon.png",
            "!/ramu-release.json",
        ]);
    });
});

describe("public/_headers", () => {
    it("静的配信の 404 にも付くので、長いキャッシュを指定しない", () => {
        expect(headersFile).not.toMatch(/max-age=[1-9]|immutable/);
    });
});
