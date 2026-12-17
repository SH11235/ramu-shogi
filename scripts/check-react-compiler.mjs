// Function-level diagnostics use the client preset directly, not a Vite build or benchmark.
// Maxima allow incremental fixes. Tighten each budget (to [] on success) in the fixing PR.
// Replacing one error by another with the same reason in a skipped function is invisible.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const web = createRequire(resolve(root, "apps/web/package.json"));
const babel = await import(pathToFileURL(web.resolve("@babel/core")));
const { reactCompilerPreset } = await import(pathToFileURL(web.resolve("@vitejs/plugin-react")));

// Babel 8.1.2 / @vitejs/plugin-react 6.3.0 / React Compiler 1.0.0
const assignment =
    "(BuildHIR::lowerAssignment) Expected object property value to be an LVal, got: AssignmentPattern";
const tryFinally = "(BuildHIR::lowerStatement) Handle TryStatement without a catch clause";
const loopInit = "(BuildHIR::lowerStatement) Handle non-variable initialization in ForStatement";
const loopTest = "(BuildHIR::lowerStatement) Handle empty test in ForStatement";
const nullishAssignment =
    "(BuildHIR::lowerExpression) Handle ??= operators in AssignmentExpression";
const contract = [
    [
        "packages/ui/src/components/study-workspace.tsx",
        "StudyWorkspaceContent",
        [
            [assignment, 6],
            [tryFinally, 2],
            [
                "(BuildHIR::lowerExpression) Handle UpdateExpression to variables captured within lambdas.",
                1,
            ],
            ["(BuildHIR::lowerStatement) Support ThrowStatement inside of try/catch", 1],
        ],
    ],
    ["packages/ui/src/components/shogi-match.tsx", "ShogiMatch", [[assignment, 9]]],
    [
        "packages/ui/src/components/study-workspace/useStudyAnalysis.ts",
        "useStudyAnalysis",
        [
            [assignment, 1],
            [tryFinally, 1],
            [nullishAssignment, 2],
        ],
    ],
    [
        "packages/ui/src/components/shogi-match/hooks/useEngineManager.ts",
        "useEngineManager",
        [[assignment, 1]],
    ],
    [
        "apps/web/src/pages/studies/StudyPage.tsx",
        "StudyPage",
        [
            [loopInit, 1],
            [loopTest, 1],
        ],
    ],
    [
        "apps/desktop/src/components/studies/StudyView.tsx",
        "OpenStudyView",
        [
            [assignment, 1],
            [loopInit, 1],
            [loopTest, 1],
        ],
    ],
    ["apps/desktop/src/components/studies/StudyView.tsx", "StudyView", []],
    ["packages/ui/src/components/online-game-view.tsx", "OnlineGameView", []],
];

function span(loc) {
    return loc && `${loc.start.line}:${loc.start.column}-${loc.end.line}:${loc.end.column}`;
}

// Capture declaration locations before Babel rewrites the source. Exporting a sibling
// that compiles (or finding react/compiler-runtime in the output) proves nothing here.
export async function inspect(file, source = readFileSync(resolve(root, file), "utf8")) {
    const events = [];
    const { preset, rolldown } = reactCompilerPreset({
        logger: {
            logEvent(_, event) {
                events.push(event);
            },
        },
    });
    assert(rolldown.filter.code.test(source), `Preset excludes ${file}`);
    const options = {
        filename: resolve(root, file),
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: file.endsWith(".tsx") ? ["typescript", "jsx"] : ["typescript"] },
    };
    const ast = babel.parseSync(source, options);
    const declarations = ast.program.body
        .map((item) => item.declaration ?? item)
        .filter((item) => item.type === "FunctionDeclaration");
    await babel.transformFromAstAsync(ast, source, { ...options, presets: [preset], code: false });
    return { declarations, events };
}

function describeDiagnostic(event) {
    const options = event.detail?.options;
    const reason = event.detail?.reason ?? event.reason ?? event.kind;
    const category = options?.category;
    // Todo supplies a single loc; other compiler categories can supply multiple details.
    const locations = options?.loc
        ? [span(options.loc)]
        : [...new Set((options?.details ?? []).map(({ loc }) => span(loc)).filter(Boolean))];
    const prefix = category ? `[${category}] ` : "";
    const suffix = locations.length ? ` at ${locations.join(", ")}` : "";
    return `${prefix}${reason}${suffix}`;
}

export function check({ declarations, events }, name, known = []) {
    const targets = declarations.filter((node) => node.id?.name === name);
    if (targets.length !== 1)
        return { status: "fail", reason: "missing or ambiguous function declaration" };
    const location = span(targets[0].loc);
    const scoped = events.filter(
        (e) =>
            ["CompileSuccess", "CompileError", "CompileSkip"].includes(e.kind) &&
            span(e.fnLoc) === location,
    );
    if (scoped.length === 1 && scoped[0].kind === "CompileSuccess" && scoped[0].fnName === name) {
        return { status: "compiled", location, slots: scoped[0].memoSlots };
    }
    if (!scoped.length)
        return { status: "fail", location, reason: "no function-specific compiler result" };
    const remaining = new Map(known);
    for (const event of scoped) {
        const reason = event.detail?.reason;
        const allowed = remaining.get(reason) ?? 0;
        if (
            event.kind !== "CompileError" ||
            event.detail?.options?.category !== "Todo" ||
            allowed === 0
        ) {
            return {
                status: "fail",
                location,
                reason: reason ?? event.reason ?? event.kind,
                diagnostics: scoped.map(describeDiagnostic),
            };
        }
        remaining.set(reason, allowed - 1);
    }
    return {
        status: "known-miss",
        location,
        errors: scoped.length,
        diagnostics: scoped.map(describeDiagnostic),
    };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const files = new Map();
    for (const [file, name, known] of contract) {
        if (!files.has(file)) files.set(file, await inspect(file));
        const { diagnostics = [], ...result } = check(files.get(file), name, known);
        console.log(file, name, result);
        for (const diagnostic of diagnostics) console.log(`  ${diagnostic}`);
        if (result.status === "fail") process.exitCode = 1;
    }
}
