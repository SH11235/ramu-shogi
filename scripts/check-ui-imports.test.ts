import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { test } from "node:test";
import { workspaceAliases } from "../tooling/workspace-aliases.ts";
import { compare, scan } from "./check-ui-imports.mjs";

const file = "apps/web/src/example.tsx";
const deep = "@shogi/ui/components/button";

test("explicit UI entrypoints are public; internal UI dependencies do not consume exceptions", () => {
    const result = scan(
        file,
        `
        import type { EngineOption } from "@shogi/ui";
        import { Button } from "@shogi/ui/primitives/button";
        import "@shogi/ui-lookalike/test";
        // import "@shogi/ui/hidden";
        const text = "@shogi/ui/hidden";
        const view = <div>{text}</div>;
    `,
    );
    assert.equal(result.public, 2);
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
        scan(file, 'import "@shogi/ui/primitives/heading-styles"'),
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

test("public primitive paths resolve to the original leaf modules in both app bundlers", () => {
    const pkg = JSON.parse(
        readFileSync(new URL("../packages/ui/package.json", import.meta.url), "utf8"),
    );
    const prefix = "./primitives/";
    const published = Object.entries<{
        types: string;
        import: string;
        require: string;
        default: string;
    }>(pkg.exports).filter(([path]) => path.startsWith(prefix));
    assert.ok(published.length > 0);
    const resolveAlias = (specifier: string) => {
        const alias = workspaceAliases.find(({ find }) => find.test(specifier));
        assert.ok(alias, specifier);
        return specifier.replace(alias.find, alias.replacement);
    };
    for (const [path, entry] of published) {
        const name = path.slice(prefix.length);
        assert.match(name, /^[a-z-]+$/);
        const js = `./dist/components/${name}.js`;
        assert.deepEqual(entry, {
            types: `./dist/components/${name}.d.ts`,
            import: js,
            require: js,
            default: js,
        });
        const publicId = `@shogi/ui/${path.slice(2)}`;
        const formerId = `@shogi/ui/components/${name}`;
        assert.equal(
            realpathSync(resolveAlias(publicId)),
            realpathSync(`${resolveAlias(formerId)}.tsx`),
            publicId,
        );
        assert.equal(scan(file, `import "${publicId}";`).public, 1);
        assert.equal(scan(file, `import "${formerId}";`).external.length, 1);
    }
});

test("published study paths preserve the existing leaf module and reject private siblings", () => {
    const { exports } = JSON.parse(
        readFileSync(new URL("../packages/ui/package.json", import.meta.url), "utf8"),
    );
    const leaves = {
        entry: "studyEntry",
        errors: "studyErrorText",
        import: "studyImport",
        view: "studyView",
    };
    assert.deepEqual(
        Object.keys(exports)
            .filter((key) => key.startsWith("./study/"))
            .sort(),
        Object.keys(leaves)
            .map((key) => `./study/${key}`)
            .sort(),
    );
    const resolveAlias = (specifier: string) => {
        const alias = workspaceAliases.find(({ find }) => find.test(specifier));
        assert.ok(alias, specifier);
        return specifier.replace(alias.find, alias.replacement);
    };
    for (const [key, name] of Object.entries(leaves)) {
        const published = `@shogi/ui/study/${key}`;
        const original = `@shogi/ui/components/study-workspace/${name}`;
        const built = `./dist/components/study-workspace/${name}`;
        assert.deepEqual(exports[`./study/${key}`], {
            types: `${built}.d.ts`,
            import: `${built}.js`,
            require: `${built}.js`,
            default: `${built}.js`,
        });
        assert.equal(
            realpathSync(resolveAlias(published)),
            realpathSync(`${resolveAlias(original)}.ts`),
        );
        assert.equal(scan(file, `import "${published}";`).public, 1);
        assert.equal(scan(file, `import "${original}";`).external.length, 1);
    }
    assert.equal(scan(file, 'import "@shogi/ui/study/studyPersistence";').external.length, 1);
});
