import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, scan } from "./check-ui-imports.mjs";

const file = "apps/web/src/example.tsx";
const deep = "@shogi/ui/components/button";

test("only the package root is public; internal UI dependencies do not consume exceptions", () => {
    const result = scan(
        file,
        `
        import { Button } from "@shogi/ui";
        import "@shogi/ui-lookalike/test";
        // import "@shogi/ui/hidden";
        const text = "@shogi/ui/hidden";
        const view = <div>{text}</div>;
    `,
    );
    assert.equal(result.public, 1);
    assert.deepEqual(result.external, []);
    const local = scan(
        "packages/ui/src/example.ts",
        'import "./button"; export * from "@shogi/ui/private"',
    );
    assert.equal(local.internal, 2);
    assert.deepEqual(local.external, []);
});

test("deep imports, re-exports, relative crossings and literal loaders", () => {
    const result = scan(
        file,
        [
            'import type {Button} from "@shogi/ui/components/button";',
            'export * from "@shogi/ui/components/button";',
            'export {Button} from "../../../packages/ui/src/components/button";',
            "import(`@shogi/ui/components/button`);",
            'type B = import("@shogi/ui/components/button").Button;',
            'require("@shogi/ui/components/button");',
            'import B = require("@shogi/ui/components/button");',
            'import("../../../packages/ui/src/components/button?raw");',
            // biome-ignore lint/suspicious/noTemplateCurlyInString: parse the template as source, not test code
            "import(`@shogi/ui/${component}`);",
        ].join("\n"),
    );
    assert.deepEqual(
        result.external.map(({ key }) => JSON.parse(key)[1]),
        ["import", "export", "export", "dynamic", "type", "require", "import=", "dynamic"],
    );
    assert.deepEqual(result.computed, [`${file}:9`]);
});

test("one prior import cannot cover duplicates, other paths, syntax or files", () => {
    const line = `import "${deep}";`;
    const prior = scan(file, line).external;
    const baseline = [prior[0].key];
    assert.deepEqual(compare(prior, baseline), { added: [], unused: [], exitCode: 0 });
    assert.deepEqual(compare([], baseline), { added: [], unused: baseline, exitCode: 3 });
    const withExtra = scan(file, `${line}\n${line}`).external;
    assert.deepEqual(compare(withExtra, baseline).added, [withExtra[1]]);
    assert.equal(compare(withExtra, baseline).exitCode, 2);
    assert.equal(withExtra[1].location, `${file}:2`);
    for (const changed of [
        scan(file, 'import "@shogi/ui/other"'),
        scan(file, `export * from "${deep}"`),
        scan("apps/desktop/src/example.ts", line),
    ]) {
        const result = compare(changed.external, baseline);
        assert.equal(result.added.length, 1);
        assert.deepEqual(result.unused, baseline);
        assert.equal(result.exitCode, 2);
    }
});

test("syntax errors cannot silently skip checks", () => {
    assert.throws(() => scan(file, "import {"), /example.tsx/);
});
