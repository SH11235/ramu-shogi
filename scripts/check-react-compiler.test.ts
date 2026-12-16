import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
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
