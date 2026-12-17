import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { check, inspect } from "./check-react-compiler.mjs";

const sample = "sample.tsx";
const source = `
function Healthy({a}: {a: number}) { return <p>{a}</p>; }
function Broken({a=1}: {a?: number}) { return <p>{a}</p>; }
`;
const budget = [
    [
        "(BuildHIR::lowerAssignment) Expected object property value to be an LVal, got: AssignmentPattern",
        1,
    ],
];

for (const app of ["web", "desktop"]) {
    test(`${app} production Vite config compiles a shared TSX component`, async (t) => {
        // The Web analyzer can write a report and launch a browser even with write:false.
        const analyze = process.env.ANALYZE;
        process.env.ANALYZE = "false";
        t.after(() => {
            if (analyze === undefined) delete process.env.ANALYZE;
            else process.env.ANALYZE = analyze;
        });
        const appDir = new URL(`../apps/${app}/`, import.meta.url);
        const appRequire = createRequire(new URL("package.json", appDir));
        const { build } = await import(pathToFileURL(appRequire.resolve("vite")).href);
        const entry = fileURLToPath(
            new URL("../packages/ui/src/compiler-ci-smoke.tsx", import.meta.url),
        ).replaceAll("\\", "/");
        const result = await build({
            root: fileURLToPath(appDir),
            configFile: fileURLToPath(new URL("vite.config.ts", appDir)),
            configLoader: "runner",
            logLevel: "warn",
            plugins: [
                {
                    name: "compiler-smoke-fixture",
                    resolveId(id: string) {
                        return id === entry ? entry : null;
                    },
                    load(id: string) {
                        if (id !== entry) return null;
                        // Keep the only component in the bundle without importing other app code.
                        // The bundle is never executed.
                        return `
                            function CompilerProbe({value}: {value: number}) {
                                return <p>{value}</p>;
                            }
                            console.log(CompilerProbe);
                        `;
                    },
                },
            ],
            build: {
                write: false,
                rolldownOptions: {
                    input: entry,
                    external: (id: string) => id === "react" || id.startsWith("react/"),
                },
            },
        });
        assert(
            result.output.some(
                (chunk) =>
                    chunk.type === "chunk" && chunk.imports.includes("react/compiler-runtime"),
            ),
            `${app} production config did not compile the fixture`,
        );
    });
}

test("a compiled sibling cannot cover a skipped or missing target", async () => {
    const result = await inspect(sample, source);
    assert.equal(check(result, "Healthy").status, "compiled");
    assert.equal(check(result, "Broken").status, "fail");
    assert.equal(check(result, "Missing").status, "fail");
    const knownMiss = check(result, "Broken", budget);
    assert.equal(knownMiss.status, "known-miss");
    assert.equal(knownMiss.diagnostics.length, 1);
    assert.match(knownMiss.diagnostics[0], /^\[Todo\].*AssignmentPattern at 3:/);
});
test("a known miss may move or recover but cannot grow or change reason", async () => {
    const probe = async (text) => check(await inspect(sample, text), "Broken", budget).status;
    assert.equal(await probe(`\n\n${source}`), "known-miss");
    assert.equal(await probe(source.replace("a=1", "a")), "compiled");
    assert.equal(await probe(source.replace("a=1", "a=1,b=2")), "fail");
    assert.equal(
        await probe(source.replace("a=1", "a").replaceAll("return", "for (;;) { break; } return")),
        "fail",
    );
});
test("an unsupported loop in OnlineGameView fails the actual target", async () => {
    const file = "packages/ui/src/components/online-game-view.tsx";
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const target = "OnlineGameView";
    const normal = await inspect(file, source);
    assert.equal(check(normal, target).status, "compiled");
    const at = normal.declarations.find((node) => node.id?.name === target).body.start + 1;
    const changed = `${source.slice(0, at)}\n for (;;) { break; }\n${source.slice(at)}`;
    const result = check(await inspect(file, changed), target);
    assert.equal(result.status, "fail");
    assert.match(result.reason, /ForStatement/);
    const diagnostics = result.diagnostics;
    assert.equal(diagnostics.length, 2);
    assert.match(diagnostics[0], /^\[Todo\].*initialization in ForStatement at /);
    assert.match(diagnostics[1], /^\[Todo\].*empty test in ForStatement at /);
});

test("ref diagnostics show the compiler's detail location when there is no top-level loc", async () => {
    const source = [
        'import { useRef } from "react";',
        "function Broken() {",
        "    const ref = useRef(0);",
        "    ref.current++;",
        "    return <p />;",
        "}",
    ].join("\n");
    const result = check(await inspect(sample, source), "Broken");
    assert.equal(result.status, "fail");
    assert.match(result.diagnostics[0], /^\[Refs\].* at 4:/);
});
