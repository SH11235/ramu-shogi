// 画面の部品 (JSX) に、t() を通らない日本語の文を直接書いていないかを検査する。
// - JSX の文字、属性の文字列、JSX の {…} にそのまま置いた文字列 (三項・&&・?? の枝を含む) を拾う
// - 関数の引数・変数に入れた文字列は拾わない (表示に使うかを構文だけでは決められない)
// 訳さない文は ja-literals.allow.json に理由を添えて載せる。訳し終えていない既存の文は
// ja-literals.baseline.json に載せ、新しく足した文だけを失敗にする (`--update` で一覧を作り直す)。
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ts } from "@shogi/typescript-api";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIRS = ["packages/ui/src", "apps/web/src", "apps/desktop/src"];
const SKIPPED_DIRS = new Set(["node_modules", "dist", "target", "pkg", "pkg-threaded"]);
// 試験・story・開発用の画面は利用者に出ない
const SKIPPED_FILE = /\.(test|stories|e2e|visual|layout)\.tsx$/;
const ALLOW_FILE = "scripts/ja-literals.allow.json";
const BASELINE_FILE = "scripts/ja-literals.baseline.json";

// 仮名・漢字・長音記号。中国語の漢字も同じ範囲に入るが、画面の文はどれも訳文ファイルを通す
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー々〆〇]/u;

export function hasJapanese(text) {
    return JAPANESE.test(text);
}

/** JSX の {…} の中で、そのまま描かれる文字列の式を集める */
function renderedStrings(expression) {
    if (!expression) return [];
    if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)) {
        return renderedStrings(expression.expression);
    }
    if (ts.isConditionalExpression(expression)) {
        return [...renderedStrings(expression.whenTrue), ...renderedStrings(expression.whenFalse)];
    }
    if (ts.isBinaryExpression(expression)) {
        const op = expression.operatorToken.kind;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken) return renderedStrings(expression.right);
        if (
            op === ts.SyntaxKind.BarBarToken ||
            op === ts.SyntaxKind.QuestionQuestionToken ||
            op === ts.SyntaxKind.PlusToken
        ) {
            return [...renderedStrings(expression.left), ...renderedStrings(expression.right)];
        }
        return [];
    }
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
        return [expression.text];
    }
    if (ts.isTemplateExpression(expression)) {
        return [
            expression.head.text,
            ...expression.templateSpans.flatMap((span) => [
                ...renderedStrings(span.expression),
                span.literal.text,
            ]),
        ];
    }
    return [];
}

const normalize = (text) => text.replace(/\s+/g, " ").trim();

/** ファイル 1 つの日本語の文 (前後の空白をまとめたもの) を、出てくる順に返す */
export function findJapaneseLiterals(source, fileName = "a.tsx") {
    const sourceFile = ts.createSourceFile(
        fileName,
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
    );
    const found = [];
    const push = (node, text) => {
        const value = normalize(text);
        if (!hasJapanese(value)) return;
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        found.push({ line: line + 1, text: value });
    };
    const visit = (node) => {
        if (ts.isJsxText(node)) {
            push(node, node.text);
        } else if (ts.isJsxAttribute(node) && node.initializer) {
            if (ts.isStringLiteral(node.initializer)) push(node, node.initializer.text);
        } else if (ts.isJsxExpression(node)) {
            for (const text of renderedStrings(node.expression)) push(node, text);
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return found;
}

function listSourceFiles(dir) {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (SKIPPED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...listSourceFiles(full));
        else if (entry.name.endsWith(".tsx") && !SKIPPED_FILE.test(entry.name)) files.push(full);
    }
    return files;
}

/** 許可の一覧に当たるか。`text` が無い項目はファイルの全体を外す */
export function isAllowed(allow, file, text) {
    return allow.some(
        (entry) => entry.file === file && (entry.text === undefined || entry.text === text),
    );
}

/**
 * 既存の一覧 (ファイルごとの文と数) に無い文を返す。同じ文を同じファイルで増やしたときも、
 * 増えた分を新しい文とみなす
 */
export function diffAgainstBaseline(found, baseline) {
    const added = [];
    const stale = [];
    const files = new Set([...Object.keys(found), ...Object.keys(baseline)]);
    for (const file of files) {
        const known = new Map(Object.entries(baseline[file] ?? {}));
        for (const literal of found[file] ?? []) {
            const left = known.get(literal.text) ?? 0;
            if (left > 0) known.set(literal.text, left - 1);
            else added.push({ file, ...literal });
        }
        for (const [text, left] of known) {
            if (left > 0) stale.push({ file, text, count: left });
        }
    }
    return { added, stale };
}

/** 見つかった文を、ファイルごとの「文 → 数」の一覧にする (ファイル・文の順に並べる) */
export function toBaseline(found) {
    const baseline = {};
    for (const file of Object.keys(found).sort()) {
        const counts = {};
        for (const { text } of found[file]) counts[text] = (counts[text] ?? 0) + 1;
        const sorted = Object.keys(counts).sort();
        if (sorted.length === 0) continue;
        baseline[file] = Object.fromEntries(sorted.map((text) => [text, counts[text]]));
    }
    return baseline;
}

function readJson(relative) {
    return JSON.parse(readFileSync(path.join(ROOT, relative), "utf8"));
}

function main() {
    const allow = readJson(ALLOW_FILE).allow;
    const found = {};
    for (const dir of SOURCE_DIRS) {
        for (const full of listSourceFiles(path.join(ROOT, dir))) {
            const file = path.relative(ROOT, full).split(path.sep).join("/");
            const literals = findJapaneseLiterals(readFileSync(full, "utf8"), file).filter(
                (literal) => !isAllowed(allow, file, literal.text),
            );
            if (literals.length > 0) found[file] = literals;
        }
    }

    if (process.argv.includes("--update")) {
        writeFileSync(
            path.join(ROOT, BASELINE_FILE),
            `${JSON.stringify(toBaseline(found), null, 4)}\n`,
        );
        const total = Object.values(found).reduce((sum, list) => sum + list.length, 0);
        console.log(`${BASELINE_FILE} を作り直した (${total} 件)`);
        return;
    }

    const { added, stale } = diffAgainstBaseline(found, readJson(BASELINE_FILE));
    for (const { file, text, count } of stale) {
        console.log(`一覧に残っているが見つからない文 (${count} 件): ${file}: ${text}`);
    }
    if (stale.length > 0) {
        console.log(`訳し終えた文は pnpm check:ja-literals --update で ${BASELINE_FILE} から外す`);
    }
    if (added.length === 0) return;
    for (const { file, line, text } of added) {
        console.error(`${file}:${line}: ${text}`);
    }
    console.error(
        [
            `t() を通らない日本語の文が ${added.length} 件ある。`,
            "画面の文は packages/i18n/messages の訳文ファイルに置いて t() で引く。",
            `棋譜の表記など訳さない文は、理由を添えて ${ALLOW_FILE} に載せる。`,
        ].join("\n"),
    );
    process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
