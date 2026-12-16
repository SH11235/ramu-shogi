import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
    ancestorCargoConfigs,
    buildDirName,
    bundleFileName,
    cargoBuildArgs,
    cargoEnv,
    checkBundleDir,
    createManifest,
    defaultCpu,
    exeSuffix,
    expectedKinds,
    findBundleDirs,
    parseArgs,
    profileDir,
    readBundleConfig,
    sha256File,
    sourceText,
} from "./build-tools-bundle.mjs";

const commit = "0123456789abcdef0123456789abcdef01234567";
const configText = (packages: string) => `
[rshogi]
repository = "https://github.com/SH11235/rshogi"
commit = "${commit}"
${packages}`;
const toolsPackage = `
[[packages]]
package = "tools"
kind = "tool"
profile = "release"
default-features = false
features = ["nnue-arch"]
bins = ["tournament", "gensfen"]
`;
const enginePackage = `
[[packages]]
package = "rshogi-usi"
kind = "engine"
profile = "release"
default-features = true
features = []
bins = ["rshogi-usi"]
`;

function tempDir(t: { after: (cleanup: () => void) => void }) {
    const root = mkdtempSync(path.join(realpathSync(tmpdir()), "tools-bundle-test-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

test("the committed bundle config lists the 12 tools and the engine", () => {
    const text = readFileSync(
        new URL("../apps/desktop/tools-bundle.toml", import.meta.url),
        "utf8",
    );
    const config = readBundleConfig(text);
    const tools = config.packages.find((entry) => entry.kind === "tool");
    assert.equal(tools?.bins.length, 12);
    assert.deepEqual(tools?.features, ["nnue-arch"]);
    assert.equal(tools?.defaultFeatures, false);
    assert.deepEqual(
        config.packages.filter((entry) => entry.kind === "engine").map((entry) => entry.bins),
        [["rshogi-usi"]],
    );
    const kinds = expectedKinds(config);
    assert.equal(kinds.get("ramu-tools-runner"), "runner");
    assert.equal(kinds.get("rshogi-usi"), "engine");
    assert.equal(kinds.get("SOURCE.txt"), "doc");
    assert.equal(kinds.get("LICENSE.txt"), "doc");
    assert.equal(kinds.has("fake_tool"), false);
    assert.equal(kinds.size, 16);
});

test("the bundle config rejects a short commit, a duplicate bin and a runner package", () => {
    assert.throws(
        () => readBundleConfig(configText(toolsPackage).replace(commit, "ab20d795")),
        /40-character/,
    );
    assert.throws(
        () => readBundleConfig(configText(toolsPackage + toolsPackage.replace('"tools"', '"x"'))),
        /listed twice/,
    );
    assert.throws(
        () => readBundleConfig(configText(enginePackage.replace('"engine"', '"runner"'))),
        /kind/,
    );
    assert.throws(
        () => readBundleConfig(configText(enginePackage.replace('"rshogi-usi"]', '"../x"]'))),
        /unusable bin name/,
    );
    assert.throws(
        () => readBundleConfig(configText(enginePackage.replace("default-features = true\n", ""))),
        /default-features/,
    );
});

test("arguments select one mode and need their values", () => {
    assert.deepEqual(parseArgs(["--target", "x86_64-pc-windows-msvc", "--jobs", "6"]), {
        mode: "build",
        target: "x86_64-pc-windows-msvc",
        cpu: undefined,
        jobs: 6,
        cacheDir: undefined,
        out: undefined,
        config: undefined,
        dir: undefined,
        expect: undefined,
    });
    const verify = parseArgs(["--verify", "extracted", "--expect", "manifest.json"]);
    assert.equal(verify.mode, "verify");
    assert.equal(verify.dir, "extracted");
    assert.equal(verify.expect, "manifest.json");
    assert.throws(() => parseArgs(["--verify", "extracted"]), /needs --expect/);
    assert.throws(() => parseArgs(["--jobs", "0"]), /positive integer/);
    assert.throws(() => parseArgs(["--cpu"]), /needs a value/);
    assert.throws(() => parseArgs(["--verify", "--smoke", "x"]), /needs a value/);
    assert.throws(() => parseArgs(["--smoke", "a", "--verify", "b"]), /Only one/);
    assert.throws(() => parseArgs(["--fetch-only"]), /Unknown argument/);
    assert.throws(() => parseArgs(["--feature", "x"]), /Unknown argument/);
});

test("cargo builds the listed bins for the target with an explicit target-cpu", () => {
    const [tools, engine] = readBundleConfig(configText(toolsPackage + enginePackage)).packages;
    assert.deepEqual(
        cargoBuildArgs({ entry: tools, target: "aarch64-apple-darwin", targetDir: "/t", jobs: 6 }),
        [
            "build",
            "--locked",
            "--profile",
            "release",
            "--target",
            "aarch64-apple-darwin",
            "--target-dir",
            "/t",
            "-p",
            "tools",
            "--no-default-features",
            "--features",
            "nnue-arch",
            "--bin",
            "tournament",
            "--bin",
            "gensfen",
            "-j",
            "6",
        ],
    );
    const engineArgs = cargoBuildArgs({ entry: engine, target: "t", targetDir: "/t" });
    assert.ok(!engineArgs.includes("--no-default-features"));
    assert.ok(!engineArgs.includes("--features"));
    assert.ok(!engineArgs.includes("-j"));

    const env = cargoEnv(
        { RUSTFLAGS: "-C target-cpu=native", CARGO_ENCODED_RUSTFLAGS: "x", PATH: "p" },
        { target: "x86_64-pc-windows-msvc", cpu: "x86-64-v3", commit },
    );
    assert.equal(env.RUSTFLAGS, "-C target-cpu=x86-64-v3");
    assert.equal(env.CARGO_ENCODED_RUSTFLAGS, undefined);
    assert.equal(env.RSHOGI_BUILD_COMMIT, commit);
    assert.equal(env.PATH, "p");
    const mac = cargoEnv({}, { target: "aarch64-apple-darwin", cpu: "apple-m1" });
    assert.equal(mac.RSHOGI_BUILD_COMMIT, undefined);
    assert.equal(mac.RUSTFLAGS, "-C target-cpu=apple-m1");
    assert.equal(
        cargoEnv({}, { target: "x86_64-unknown-linux-gnu", cpu: "x86-64-v3" }).RUSTFLAGS,
        "-C target-cpu=x86-64-v3 -C link-arg=-Wl,--enable-new-dtags,-rpath,$ORIGIN",
    );
});

test("targets map to executable suffixes, CPUs and output directories", () => {
    assert.equal(exeSuffix("x86_64-pc-windows-msvc"), ".exe");
    assert.equal(exeSuffix("x86_64-unknown-linux-gnu"), "");
    assert.equal(exeSuffix("aarch64-apple-darwin"), "");
    assert.equal(defaultCpu("x86_64-pc-windows-msvc"), "x86-64-v3");
    assert.equal(defaultCpu("aarch64-apple-darwin"), "apple-m1");
    assert.throws(() => defaultCpu("riscv64gc-unknown-linux-gnu"), /pass --cpu/);
    assert.equal(profileDir("release"), "release");
    assert.equal(profileDir("dev"), "debug");
    assert.equal(
        bundleFileName({ name: "tournament", kind: "tool" }, "x86_64-pc-windows-msvc"),
        "tournament.exe",
    );
    assert.equal(
        bundleFileName({ name: "SOURCE.txt", kind: "doc" }, "x86_64-pc-windows-msvc"),
        "SOURCE.txt",
    );
});

test("each commit, target and CPU builds in its own directory", () => {
    const base = { commit, target: "x86_64-unknown-linux-gnu", cpu: "x86-64-v3" };
    assert.equal(buildDirName(base), `${commit}-x86_64-unknown-linux-gnu-x86-64-v3`);
    assert.notEqual(buildDirName(base), buildDirName({ ...base, cpu: "native" }));
    assert.notEqual(buildDirName(base), buildDirName({ ...base, commit: "f".repeat(40) }));
    assert.equal(buildDirName({ ...base, cpu: "../x" }).includes("/"), false);
});

test("cargo config files above the build directory are found, except the cargo home", (t) => {
    const root = tempDir(t);
    const buildDir = path.join(root, "cache/builds/x");
    mkdirSync(path.join(root, ".cargo"), { recursive: true });
    mkdirSync(path.join(root, "cache/.cargo"), { recursive: true });
    mkdirSync(buildDir, { recursive: true });
    writeFileSync(path.join(root, ".cargo/config.toml"), "");
    writeFileSync(path.join(root, "cache/.cargo/config"), "");
    assert.deepEqual(ancestorCargoConfigs(buildDir, path.join(root, ".cargo")), [
        path.join(root, "cache/.cargo/config"),
    ]);
});

test("the source notice names the repository, the commit and the build options", () => {
    const config = readBundleConfig(configText(toolsPackage + enginePackage));
    const desktop = { commit: "a".repeat(40), modified: false };
    const text = sourceText({
        config,
        target: "x86_64-unknown-linux-gnu",
        cpu: "x86-64-v3",
        desktop,
    });
    const [rshogiPart, runnerPart] = text.split("ramu-tools-runner is part of Ramu Shogi");
    assert.match(
        rshogiPart,
        /^The tools and the USI engine in this directory are built from rshogi/,
    );
    assert.match(rshogiPart, /tournament, gensfen, rshogi-usi/);
    assert.match(rshogiPart, new RegExp(`Commit: +${commit}`));
    assert.match(rshogiPart, /https:\/\/github.com\/SH11235\/rshogi\n/);
    assert.match(rshogiPart, /--no-default-features \+nnue-arch\): tournament, gensfen/);
    assert.match(runnerPart, /https:\/\/github.com\/SH11235\/ramu-shogi/);
    assert.match(runnerPart, new RegExp(`Commit: +${"a".repeat(40)}\n`));
    assert.match(
        sourceText({ config, target: "t", cpu: "c", desktop: { ...desktop, modified: true } }),
        /\(with local changes\)/,
    );
});

const linux = "x86_64-unknown-linux-gnu";
const windows = "x86_64-pc-windows-msvc";
const kinds = new Map([
    ["tournament", "tool"],
    ["ramu-tools-runner", "runner"],
    ["SOURCE.txt", "doc"],
]);
const expectation = (target: string) => ({
    kinds,
    target,
    cpu: "x86-64-v3",
    commit,
    desktopVersion: "0.1.0",
});

function writeBundle(dir: string, target: string) {
    mkdirSync(dir, { recursive: true });
    const files = [...kinds].map(([name, kind], index) => {
        const file = path.join(dir, bundleFileName({ name, kind }, target));
        writeFileSync(file, `file ${index}`);
        return {
            name,
            kind,
            package: kind === "doc" ? null : "tools",
            features: [],
            sha256: sha256File(file),
            bytes: `file ${index}`.length,
        };
    });
    const manifest = createManifest({
        target,
        cpu: "x86-64-v3",
        commit,
        desktopVersion: "0.1.0",
        files,
    });
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
    return manifest;
}

test("the manifest has the fields the desktop catalog reads and lists every file", (t) => {
    const dir = path.join(tempDir(t), "tools-bundle");
    const manifest = writeBundle(dir, windows);
    assert.deepEqual(Object.keys(manifest), [
        "schema",
        "target",
        "cpu",
        "rshogi_commit",
        "desktop_version",
        "files",
    ]);
    assert.equal(manifest.schema, 1);
    assert.deepEqual(Object.keys(manifest.files[0]), [
        "name",
        "kind",
        "package",
        "features",
        "sha256",
        "bytes",
    ]);
    assert.deepEqual(
        manifest.files.map((file) => [file.name, file.kind]),
        [
            ["tournament", "tool"],
            ["ramu-tools-runner", "runner"],
            ["SOURCE.txt", "doc"],
        ],
    );
    assert.deepEqual(checkBundleDir(dir, expectation(windows)), []);
});

test("checking a bundle rejects extra, missing, changed and misdescribed files", (t) => {
    const root = tempDir(t);
    const dir = path.join(root, "usr/lib/Ramu Shogi/tools-bundle");
    writeBundle(dir, linux);
    assert.deepEqual(findBundleDirs(root), [dir]);

    writeFileSync(path.join(dir, "tournament"), "changed");
    writeFileSync(path.join(dir, "fake_tool"), "");
    writeFileSync(path.join(dir, "engine_options.txt"), "");
    mkdirSync(path.join(dir, "nested"));
    writeFileSync(path.join(dir, "nested/x"), "");
    rmSync(path.join(dir, "SOURCE.txt"));
    const problems = checkBundleDir(dir, expectation(linux));
    const has = (text: string) =>
        assert.ok(
            problems.some((problem) => problem.includes(text)),
            text,
        );
    has("tournament does not match");
    has("SOURCE.txt is missing");
    has("fake_tool is not in the manifest");
    has("engine_options.txt is not in the manifest");
    has("nested/x is not in the manifest");
});

test("checking a bundle rejects a manifest that disagrees with the expectation", (t) => {
    const dir = path.join(tempDir(t), "tools-bundle");
    const manifest = writeBundle(dir, linux);
    const write = (changed: object) =>
        writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ ...manifest, ...changed }));
    const problemsFor = (changed: object) => {
        write(changed);
        return checkBundleDir(dir, expectation(linux)).join("\n");
    };
    assert.match(problemsFor({ cpu: "native" }), /cpu is native, expected x86-64-v3/);
    assert.match(problemsFor({ desktop_version: "9.9.9" }), /desktop_version is 9.9.9/);
    assert.match(problemsFor({ rshogi_commit: "f".repeat(40) }), /rshogi_commit is f+/);
    const [tool, ...rest] = manifest.files;
    assert.match(
        problemsFor({ files: [{ ...tool, kind: "engine" }, ...rest] }),
        /tournament is a engine, expected a tool/,
    );
    assert.match(problemsFor({ files: [tool, tool, ...rest] }), /tournament is listed twice/);
    assert.match(problemsFor({ files: rest }), /missing tournament/);
    assert.match(
        problemsFor({ files: [...manifest.files, { ...tool, name: "fake_tool" }] }),
        /unexpected fake_tool/,
    );
});
