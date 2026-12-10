import assert from "node:assert/strict";
import test from "node:test";
import {
    diffAgainstBaseline,
    findJapaneseLiterals,
    isAllowed,
    toBaseline,
    unusedAllowEntries,
} from "./check-ja-literals.mjs";

const texts = (source) => findJapaneseLiterals(source).map((literal) => literal.text);

test("JSX の文字・属性の文字列・{…} に置いた文字列を拾う", () => {
    const source = `
        const A = () => (
            <div title="題名" aria-label={"読み上げ"}>
                こんにちは
                {open ? "開く" : \`\${n}手目\`}
                {busy && "待つ"}
                {name ?? "名無し"}
            </div>
        );`;
    assert.deepEqual(texts(source), [
        "題名",
        "読み上げ",
        "こんにちは",
        "開く",
        "手目",
        "待つ",
        "名無し",
    ]);
});

test("配列の要素・オブジェクトの値・属性の展開に置いた文字列も拾う", () => {
    const source = `
        const D = () => (
            <div>
                <Select options={[{ id: "b", label: "先手" }, { id: "w", label: t("a.gote") }]} />
                <p>{["保存", count]}</p>
                <input {...{ placeholder: "検索" }} />
            </div>
        );`;
    assert.deepEqual(texts(source), ["先手", "保存", "検索"]);
});

test("複数行の式は、文字列の書かれた行を返す", () => {
    const source =
        'const E = () => (\n    <p>\n        {ok\n            ? "保存"\n            : "取消"}\n    </p>\n);';
    assert.deepEqual(findJapaneseLiterals(source), [
        { line: 4, text: "保存" },
        { line: 5, text: "取消" },
    ]);
    const attribute = 'const F = () => (\n    <p\n        title=\n            "題名"\n    />\n);';
    assert.deepEqual(findJapaneseLiterals(attribute), [{ line: 4, text: "題名" }]);
});

test("t() の引数・変数・コメント・記号だけの文字は拾わない", () => {
    const source = `
        const label = "変数の文";
        const B = () => (
            <div title={t("a.title")}>
                {/* 説明のコメント */}
                {t("a.kifu", { text: "７六歩" })}
                {format("先手")}
                {sente ? "☗" : "☖"} ▲ — …
            </div>
        );`;
    assert.deepEqual(texts(source), []);
});

test("行番号は文の書かれた行", () => {
    const literals = findJapaneseLiterals("const C = () => (\n    <p>\n        本文\n    </p>\n);");
    assert.deepEqual(literals, [{ line: 3, text: "本文" }]);
});

test("許可の一覧は文ごと、または text を省いたファイル全体に当てる", () => {
    const allow = [
        { file: "a.tsx", text: "棋譜", reason: "書式" },
        { file: "b.tsx", reason: "全体" },
    ];
    assert.equal(isAllowed(allow, "a.tsx", "棋譜"), true);
    assert.equal(isAllowed(allow, "a.tsx", "別の文"), false);
    assert.equal(isAllowed(allow, "b.tsx", "何でも"), true);
    assert.equal(isAllowed(allow, "c.tsx", "棋譜"), false);
    const found = { "a.tsx": [{ line: 1, text: "別の文" }], "b.tsx": [{ line: 1, text: "何か" }] };
    assert.deepEqual(unusedAllowEntries(allow, found), [allow[0]]);
});

test("既存の一覧に無い文と、同じ文の増えた分だけを新しい文にする", () => {
    const baseline = toBaseline({
        "a.tsx": [
            { line: 1, text: "既存" },
            { line: 2, text: "既存" },
            { line: 3, text: "消えた" },
        ],
    });
    assert.deepEqual(baseline, { "a.tsx": { 既存: 2, 消えた: 1 } });
    const found = {
        "a.tsx": [
            { line: 5, text: "既存" },
            { line: 6, text: "既存" },
            { line: 7, text: "既存" },
        ],
        "b.tsx": [{ line: 1, text: "新規" }],
    };
    assert.deepEqual(diffAgainstBaseline(found, baseline), {
        added: [
            { file: "a.tsx", line: 7, text: "既存" },
            { file: "b.tsx", line: 1, text: "新規" },
        ],
        stale: [{ file: "a.tsx", text: "消えた", count: 1 }],
    });
});
