import assert from "node:assert/strict";
import { createReadStream, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";

const model = process.env.NNUE_NORMAL_FILE;
assert(model, "NNUE_NORMAL_FILE に振り分け設定が不要な通常モデルを指定してください");
const engine = resolve(import.meta.dirname, "../../packages/engine-wasm");
const bundle = await build({
    configFile: false,
    worker: { format: "es" },
    build: {
        write: false,
        rolldownOptions: {
            input: resolve(engine, "dist/index.js"),
            preserveEntrySignatures: "strict",
            output: { entryFileNames: "client.js" },
        },
    },
});
const files = new Map(
    bundle.output.map((item) => [
        `/${item.fileName}`,
        item.type === "chunk" ? item.code : Buffer.from(item.source),
    ]),
);
const wasm = [...files.keys()].filter((name) => name.endsWith(".wasm"));
function wasmPath(pkg) {
    const bytes = readFileSync(resolve(engine, pkg, "engine_wasm_bg.wasm"));
    const path = wasm.find((name) => bytes.equals(files.get(name)));
    assert(path, pkg);
    return path;
}
const dense = [wasmPath("pkg-dense"), wasmPath("pkg-dense-threaded")];
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
try {
    for (const threaded of [false, true]) {
        const page = await browser.newPage();
        const requests = [];
        const headers = threaded
            ? {
                  "Cross-Origin-Opener-Policy": "same-origin",
                  "Cross-Origin-Embedder-Policy": "require-corp",
              }
            : {};
        const server = createServer((req, res) => {
            const path = req.url;
            requests.push(path);
            for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
            if (path === "/")
                return res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html>");
            if (path === "/model") return createReadStream(model).pipe(res);
            if (!files.has(path)) return res.writeHead(404).end();
            res.setHeader(
                "Content-Type",
                path.endsWith(".wasm") ? "application/wasm" : "text/javascript",
            );
            res.end(files.get(path));
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        try {
            await page.goto(`http://127.0.0.1:${server.address().port}/`);
            await page.evaluate(
                async (threads) => {
                    const { createWasmEngineClient, createIndexedDBNnueStorage } = await import(
                        new URL("/client.js", location.href).href
                    );
                    const client = createWasmEngineClient();
                    await client.init({ threads, ttSizeMb: 16 });
                    if (client.getThreadInfo().activeThreads !== threads)
                        throw new Error("スレッド数が一致しません");
                    const blob = await (await fetch("/model")).blob();
                    await createIndexedDBNnueStorage().save("normal", blob, {
                        id: "normal",
                        size: blob.size,
                        source: "user-uploaded",
                    });
                    await client.loadNnue("normal");
                    await client.loadPosition("startpos");
                    await new Promise((resolve, reject) => {
                        const timer = setTimeout(
                            () => reject(new Error("探索が完了しませんでした")),
                            30000,
                        );
                        client.subscribe((event) => {
                            if (event.type === "bestmove") {
                                clearTimeout(timer);
                                resolve(event.move);
                            }
                            if (event.type === "error") reject(new Error(event.message));
                        });
                        client.search({ limits: { maxDepth: 2 } }).catch(reject);
                    });
                    await client.dispose();
                },
                threaded ? 2 : 1,
            );
            assert(requests.includes(wasmPath(threaded ? "pkg-threaded" : "pkg")));
            assert.deepEqual(
                requests.filter((path) => /dense/i.test(path) || dense.includes(path)),
                [],
            );
            console.log(threaded ? "threaded" : "single", requests);
        } finally {
            await page.close();
            server.close();
        }
    }
} finally {
    await browser.close();
}
