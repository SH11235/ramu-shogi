// Run: node scripts/check-ui-imports.mjs (tests: node --test scripts/check-ui-imports.test.mjs).
// A tsconfig alias is not a package export. Only grandfather exact file + syntax + specifier
// occurrences. When migrating a caller, remove the matching lines from
// ui-imports.baseline.txt in the same change. Unused entries fail so a removed import
// cannot return unnoticed. --list prints current entries for comparison; don't replace
// the baseline wholesale, since that would also approve new imports.
// Scope: literal module references in apps/*/src and packages/*/src, including tests.
// Computed imports are reported, not resolved. This is not a cycle or symbol checker.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ts } from "@shogi/typescript-api";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(resolve(root, file), "utf8");
const paths = JSON.parse(read("tsconfig.workspace.json")).compilerOptions.paths;
const uiExports = JSON.parse(read("packages/ui/package.json")).exports;
const insideUI = (file) => file === "packages/ui" || file.startsWith("packages/ui/");

function targetsUI(file, specifier) {
    if (specifier.startsWith(".")) return insideUI(posix.join(posix.dirname(file), specifier));
    return Object.entries(paths).some(([pattern, targets]) => {
        const [prefix, suffix] = pattern.split("*");
        if (suffix === undefined)
            return pattern === specifier && targets.some((path) => insideUI(posix.normalize(path)));
        if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) return false;
        const subpath = specifier.slice(prefix.length, specifier.length - suffix.length);
        return targets.some((path) => insideUI(posix.normalize(path.replace("*", () => subpath))));
    });
}

export function scan(file, source) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    const errors = ast.parseDiagnostics;
    if (errors.length)
        throw new Error(`${file}: ${ts.flattenDiagnosticMessageText(errors[0].messageText, "\n")}`);
    const results = { external: [], internal: 0, public: 0, computed: [] };
    function record(kind, literal) {
        const location = () =>
            `${file}:${ast.getLineAndCharacterOfPosition(literal.getStart(ast)).line + 1}`;
        if (!ts.isStringLiteralLike(literal)) {
            results.computed.push(location());
            return;
        }
        const specifier = literal.text;
        const name = specifier.split(/[?#]/, 1)[0].replaceAll("\\", "/");
        const packageRef = name === "@shogi/ui" || name.startsWith("@shogi/ui/");
        if (!packageRef && !targetsUI(file, name)) return;
        const exportKey = `.${name.slice("@shogi/ui".length)}`;
        if (insideUI(file)) results.internal++;
        else if (packageRef && Object.hasOwn(uiExports, exportKey) && uiExports[exportKey] != null)
            results.public++;
        else
            results.external.push({
                location: location(),
                key: JSON.stringify([file, kind, specifier]),
                specifier,
            });
    }
    function visit(node) {
        if (ts.isImportDeclaration(node)) record("import", node.moduleSpecifier);
        else if (ts.isExportDeclaration(node) && node.moduleSpecifier)
            record("export", node.moduleSpecifier);
        else if (ts.isExternalModuleReference(node)) record("import=", node.expression);
        else if (ts.isImportTypeNode(node))
            record(
                "type",
                ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument,
            );
        else if (ts.isCallExpression(node) && node.arguments.length) {
            if (node.expression.kind === ts.SyntaxKind.ImportKeyword)
                record("dynamic", node.arguments[0]);
            else if (ts.isIdentifier(node.expression) && node.expression.text === "require")
                record("require", node.arguments[0]);
        }
        ts.forEachChild(node, visit);
    }
    visit(ast);
    return results;
}

export function compare(entries, baseline) {
    const unused = [...baseline];
    const added = [];
    for (const entry of entries) {
        const index = unused.indexOf(entry.key);
        if (index < 0) added.push(entry);
        else unused.splice(index, 1);
    }
    // If both kinds occur, report both and prioritize the new imports' exit code.
    const exitCode = added.length ? 2 : unused.length ? 3 : 0;
    return { added, unused, exitCode };
}

function main() {
    const files = execFileSync(
        "git",
        ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "apps", "packages"],
        { cwd: root, encoding: "utf8" },
    )
        .split("\0")
        .filter((file) => /^(apps|packages)\/[^/]+\/src\/.*\.(?:tsx?|jsx?|[cm][jt]s)$/.test(file));
    if (!files.length) throw new Error("No source files found");
    const entries = [];
    let internal = 0;
    let published = 0;
    for (const file of files) {
        const result = scan(file, read(file));
        entries.push(...result.external);
        internal += result.internal;
        published += result.public;
        for (const location of result.computed)
            console.warn(location, "computed module reference not checked");
    }
    if (process.argv[2] === "--list") {
        for (const key of entries.map((entry) => entry.key).sort()) console.log(key);
        return;
    }
    const baseline = read("scripts/ui-imports.baseline.txt").split(/\r?\n/).filter(Boolean);
    const { added, unused, exitCode } = compare(entries, baseline);
    console.log({
        files: files.length,
        internal,
        published,
        privateImports: entries.length,
        privateSubpaths: new Set(entries.map((entry) => entry.specifier)).size,
        added: added.length,
        unused: unused.length,
    });
    for (const entry of added)
        console.error(entry.location, "new private UI reference:", entry.key);
    for (const key of unused)
        console.error("Remove unused entry from scripts/ui-imports.baseline.txt:", key);
    process.exitCode = exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
