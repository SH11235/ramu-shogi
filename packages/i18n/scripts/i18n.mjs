// 訳文の生成と検査。
//   gen            messages/<locale>/<ns>.json から src/generated/ の型と言語ごとの辞書を作る
//   check          生成物が最新か、全言語のキー・引数・タグが日本語と揃っているか、訳が古くないかを確かめる
//   stale [locale] 訳し直しが要る文 (訳が無い・日本語が訳した後に変わった) を JSON で出す
//   mark <locale> [id...]  訳した時点の日本語を記録する (id を省くと、その言語で訳のある全部)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MESSAGES_DIR = join(ROOT, "messages");
const GENERATED_DIR = join(ROOT, "src", "generated");
const STATE_PATH = join(ROOT, "translation-state.json");
const SOURCE = "ja";
const LOCALES = ["ja", "en", "zh-CN", "zh-TW"];
const ID_RE = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/;

/** JSON の一番外の表で、2 回以上現れるキー (エスケープを解いた後の名前で比べる) */
function duplicateTopLevelKeys(text) {
    const seen = new Set();
    const duplicates = new Set();
    let depth = 0;
    let expectKey = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '"') {
            let j = i + 1;
            while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
            if (depth === 1 && expectKey) {
                const key = JSON.parse(text.slice(i, j + 1));
                if (seen.has(key)) duplicates.add(key);
                seen.add(key);
                expectKey = false;
            }
            i = j;
        } else if (ch === "{" || ch === "[") {
            depth++;
            expectKey = ch === "{" && depth === 1;
        } else if (ch === "}" || ch === "]") {
            depth--;
        } else if (ch === "," && depth === 1) {
            expectKey = true;
        }
    }
    return duplicates;
}

function readNamespaces(locale) {
    const dir = join(MESSAGES_DIR, locale);
    if (!existsSync(dir)) return new Map();
    const result = new Map();
    for (const file of readdirSync(dir).sort()) {
        if (!file.endsWith(".json")) continue;
        const ns = file.slice(0, -".json".length);
        const text = readFileSync(join(dir, file), "utf8");
        // JSON.parse は同じキーの 2 つ目で 1 つ目を黙って上書きするので、先に数える
        for (const key of duplicateTopLevelKeys(text)) {
            structureErrors.push(`同じキーが 1 つのファイルに 2 つある: ${locale}/${file} ${key}`);
        }
        const data = JSON.parse(text);
        result.set(ns, data);
    }
    return result;
}

// 名前空間ファイルを ID (`<名前空間>.<キー>`) の表にする。値は空でない文字列だけを受け付け、
// 別のファイルから同じ ID ができたら (`a.json` の `b.c` と `a.b.json` の `c`) 誤りにする
const structureErrors = [];

function flatten(namespaces, locale = "") {
    const flat = {};
    for (const [ns, data] of namespaces) {
        for (const [key, value] of Object.entries(data)) {
            const id = `${ns}.${key}`;
            if (typeof value !== "string" || value.trim() === "") {
                structureErrors.push(`空か文字列でない文: ${locale} ${id}`);
                continue;
            }
            if (id in flat) structureErrors.push(`同じ ID が 2 か所にある: ${locale} ${id}`);
            flat[id] = value;
        }
    }
    return flat;
}

function readFlat(locale) {
    return flatten(readNamespaces(locale), locale);
}

/** ICU の文から引数とタグを集める。kind は TypeScript の型を決める */
function collectArgs(message) {
    const args = new Map();
    const tags = new Set();
    const conflicts = [];
    const setArg = (name, type) => {
        const previous = args.get(name);
        if (previous && previous !== type && previous !== "string | number") {
            if (type !== "string | number") conflicts.push(name);
            return;
        }
        args.set(name, type);
    };
    const visit = (elements) => {
        for (const el of elements) {
            switch (el.type) {
                case TYPE.argument:
                    if (!args.has(el.value)) args.set(el.value, "string | number");
                    break;
                case TYPE.number:
                    setArg(el.value, "number");
                    break;
                case TYPE.date:
                case TYPE.time:
                    setArg(el.value, "Date | number");
                    break;
                case TYPE.select:
                    setArg(el.value, "string");
                    for (const option of Object.values(el.options)) visit(option.value);
                    break;
                case TYPE.plural:
                    setArg(el.value, "number");
                    for (const option of Object.values(el.options)) visit(option.value);
                    break;
                case TYPE.tag:
                    tags.add(el.value);
                    visit(el.children);
                    break;
                default:
                    break;
            }
        }
    };
    visit(parse(message));
    if (conflicts.length > 0) {
        throw new Error(
            `同じ引数を両立しない型で使っている: ${[...new Set(conflicts)].join(", ")}`,
        );
    }
    return { args, tags };
}

function signature(message) {
    const { args, tags } = collectArgs(message);
    return JSON.stringify({ args: [...args].sort(), tags: [...tags].sort() });
}

export function hashSource(text) {
    return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function generate() {
    const source = readFlat(SOURCE);
    const lines = [
        "// このファイルは scripts/i18n.mjs gen が messages/ja から作る。手で書き換えない。",
        "",
        "export interface MessageArgs {",
    ];
    const rich = [];
    for (const id of Object.keys(source).sort()) {
        const { args, tags } = collectArgs(source[id]);
        const fields = [...args].sort(([a], [b]) => a.localeCompare(b));
        const body = fields.map(([name, type]) => `${JSON.stringify(name)}: ${type}`).join("; ");
        lines.push(`    ${JSON.stringify(id)}: ${body ? `{ ${body} }` : "undefined"};`);
        if (tags.size > 0)
            rich.push(
                `    ${JSON.stringify(id)}: ${[...tags]
                    .sort()
                    .map((t) => JSON.stringify(t))
                    .join(" | ")};`,
            );
    }
    lines.push(
        "}",
        "",
        "/** 文中にタグ (リンク・強調など) を持つ文と、そのタグの名前 */",
        "export interface MessageTags {",
    );
    lines.push(...rich, "}", "");
    const files = new Map([[join(GENERATED_DIR, "message-types.ts"), lines.join("\n")]]);
    for (const locale of LOCALES) {
        const flat = readFlat(locale);
        const sorted = Object.fromEntries(
            Object.keys(flat)
                .sort()
                .map((id) => [id, flat[id]]),
        );
        files.set(
            join(GENERATED_DIR, `catalog.${locale}.json`),
            `${JSON.stringify(sorted, null, 4)}\n`,
        );
        // Worker が公開ページの HTML に使う分だけ (画面全体の辞書を Worker に入れない)
        const seo = Object.fromEntries(
            Object.entries(sorted).filter(([id]) => id.startsWith("seo.")),
        );
        files.set(join(GENERATED_DIR, `seo.${locale}.json`), `${JSON.stringify(seo, null, 4)}\n`);
    }
    return files;
}

function readState() {
    return existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, "utf8")) : {};
}

function writeState(state) {
    const sorted = {};
    for (const locale of Object.keys(state).sort()) {
        sorted[locale] = Object.fromEntries(
            Object.keys(state[locale])
                .sort()
                .map((id) => [id, state[locale][id]]),
        );
    }
    writeFileSync(STATE_PATH, `${JSON.stringify(sorted, null, 4)}\n`);
}

function staleEntries(locale) {
    const source = readFlat(SOURCE);
    const target = readFlat(locale);
    const state = readState()[locale] ?? {};
    const stale = [];
    for (const id of Object.keys(source).sort()) {
        const reason = !(id in target)
            ? "missing"
            : state[id] !== hashSource(source[id])
              ? "changed"
              : null;
        if (reason) stale.push({ id, reason, ja: source[id], current: target[id] ?? null });
    }
    return stale;
}

function check() {
    const errors = [];
    for (const entry of readdirSync(MESSAGES_DIR, { withFileTypes: true })) {
        if (entry.isDirectory() && !LOCALES.includes(entry.name)) {
            errors.push(`知らない言語の置き場: messages/${entry.name}`);
        }
    }
    let generated;
    try {
        generated = generate();
    } catch (error) {
        errors.push(`生成できない: ${error.message}`);
        generated = new Map();
    }
    for (const [path, content] of generated) {
        const current = existsSync(path) ? readFileSync(path, "utf8") : null;
        if (current !== content)
            errors.push(`生成物が古い: ${path} (pnpm --filter @shogi/i18n gen)`);
    }
    const source = readFlat(SOURCE);
    for (const id of Object.keys(source)) {
        if (!ID_RE.test(id)) errors.push(`キーの形が不正: ${id}`);
    }
    const sourceSigs = new Map();
    for (const [id, message] of Object.entries(source)) {
        try {
            sourceSigs.set(id, signature(message));
        } catch (error) {
            errors.push(`ICU の構文の誤り: ja ${id}: ${error.message}`);
        }
    }
    for (const locale of LOCALES) {
        if (locale === SOURCE) continue;
        const target = readFlat(locale);
        for (const id of Object.keys(target)) {
            if (!(id in source)) errors.push(`日本語に無いキー: ${locale} ${id}`);
        }
        for (const [id, message] of Object.entries(target)) {
            if (!(id in source)) continue;
            try {
                if (sourceSigs.has(id) && signature(message) !== sourceSigs.get(id)) {
                    errors.push(`引数・タグが日本語と違う: ${locale} ${id}`);
                }
            } catch (error) {
                errors.push(`ICU の構文の誤り: ${locale} ${id}: ${error.message}`);
            }
        }
        for (const entry of staleEntries(locale)) {
            errors.push(
                entry.reason === "missing"
                    ? `訳が無い: ${locale} ${entry.id}`
                    : `日本語が訳の後に変わった: ${locale} ${entry.id}`,
            );
        }
    }
    for (const locale of LOCALES) readFlat(locale);
    errors.push(...new Set(structureErrors));
    const state = readState();
    for (const locale of Object.keys(state)) {
        for (const id of Object.keys(state[locale])) {
            if (!(id in source))
                errors.push(`translation-state.json に消えたキー: ${locale} ${id}`);
        }
    }
    if (errors.length > 0) {
        console.error(errors.join("\n"));
        console.error(
            `\n${errors.length} 件。訳し直しの対象は node packages/i18n/scripts/i18n.mjs stale で出せる。`,
        );
        process.exitCode = 1;
        return;
    }
    console.log(`i18n: ${Object.keys(source).length} 文、${LOCALES.length} 言語とも揃っている`);
}

function mark(locale, ids) {
    if (!LOCALES.includes(locale) || locale === SOURCE) throw new Error(`言語が不正: ${locale}`);
    const source = readFlat(SOURCE);
    const target = readFlat(locale);
    const state = readState();
    state[locale] ??= {};
    const targets = ids.length > 0 ? ids : Object.keys(target);
    for (const id of targets) {
        if (!(id in source) || !(id in target))
            throw new Error(`訳か日本語が無い: ${locale} ${id}`);
        state[locale][id] = hashSource(source[id]);
    }
    for (const id of Object.keys(state[locale])) {
        if (!(id in source)) delete state[locale][id];
    }
    writeState(state);
    console.log(`${locale}: ${targets.length} 文を記録`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "gen") {
    mkdirSync(GENERATED_DIR, { recursive: true });
    for (const [path, content] of generate()) writeFileSync(path, content);
} else if (command === "check") {
    check();
} else if (command === "stale") {
    const locales = rest.length > 0 ? rest : LOCALES.filter((l) => l !== SOURCE);
    console.log(
        JSON.stringify(Object.fromEntries(locales.map((l) => [l, staleEntries(l)])), null, 2),
    );
} else if (command === "mark") {
    mark(rest[0], rest.slice(1));
} else {
    console.error("使い方: i18n.mjs gen | check | stale [locale...] | mark <locale> [id...]");
    process.exitCode = 2;
}
