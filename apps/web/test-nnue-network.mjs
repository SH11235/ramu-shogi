import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";

const model = process.env.NNUE_TEST_FILE || process.env.NNUE_NORMAL_FILE;
assert(model, "NNUE_TEST_FILE または NNUE_NORMAL_FILE にモデルを指定してください");
const edition = process.env.NNUE_TEST_EDITION || "normal";
assert(["normal", "dense", "dense-mini"].includes(edition), "Unknown NNUE_TEST_EDITION");
const testRelaxed = process.env.NNUE_TEST_RELAXED === "1";
const modelHash = testRelaxed
    ? createHash("sha256").update(readFileSync(model)).digest("hex")
    : undefined;
if (testRelaxed)
    assert.equal(modelHash, "fc3a86ab393d054c915db41882ed4b09e8a1c46086ff3e0d8a6ee49ca78190de");
const progress = process.env.NNUE_TEST_PROGRESS_FILE;
const routing = progress
    ? {
          bucketMode: "progresskpabsq16",
          progressBuckets: 8,
          progressCoeffBase64: readFileSync(progress).toString("base64"),
      }
    : undefined;
const pkg = edition === "normal" ? "pkg" : `pkg-${edition}`;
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
function wasmPath(pkg, relaxed = false) {
    const bytes = readFileSync(
        resolve(engine, pkg, relaxed ? "engine_wasm_relaxed_bg.wasm" : "engine_wasm_bg.wasm"),
    );
    const path = wasm.find((name) => bytes.equals(files.get(name)));
    assert(path, pkg);
    return path;
}
const dense = [
    wasmPath("pkg-dense"),
    wasmPath("pkg-dense-threaded"),
    wasmPath("pkg-dense-mini"),
    wasmPath("pkg-dense-mini-threaded"),
];
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
try {
    const cases = [false, true].flatMap((threaded) =>
        testRelaxed
            ? ["supported", "unsupported", "failed"].map((mode) => ({ threaded, mode }))
            : [{ threaded, mode: "ordinary" }],
    );
    for (const { threaded, mode } of cases) {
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
            if (mode === "failed" && path === wasmPath(threaded ? "pkg-threaded" : "pkg", true))
                return res.writeHead(503).end();
            if (!files.has(path)) return res.writeHead(404).end();
            res.setHeader(
                "Content-Type",
                path.endsWith(".wasm") ? "application/wasm" : "text/javascript",
            );
            res.end(files.get(path));
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        try {
            if (mode === "unsupported")
                await page.addInitScript(() => {
                    WebAssembly.validate = () => false;
                });
            await page.goto(`http://127.0.0.1:${server.address().port}/`);
            await page.evaluate(
                async ({ threads, routing, modelHash }) => {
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
                        contentHashSha256: modelHash,
                    });
                    await client.loadNnue("normal", routing);
                    await client.setOption("FV_SCALE", 14);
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
                { threads: threaded && !testRelaxed ? 2 : 1, routing, modelHash },
            );
            const expected = wasmPath(threaded ? `${pkg}-threaded` : pkg);
            assert(requests.includes(expected), `Missing expected Wasm: ${expected}`);
            if (testRelaxed) {
                const alternative = wasmPath(threaded ? "pkg-threaded" : "pkg", true);
                assert.equal(requests.includes(alternative), mode !== "unsupported");
            }
            assert.deepEqual(
                requests.filter((path) => dense.includes(path) && path !== expected),
                [],
            );
            if (edition === "normal")
                assert.deepEqual(
                    requests.filter((path) => /dense/i.test(path)),
                    [],
                );
            console.log(edition, threaded ? "threaded" : "single", mode, requests);
        } finally {
            await page.close();
            server.close();
        }
    }
} finally {
    await browser.close();
}
