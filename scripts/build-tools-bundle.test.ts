import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
    cargoBuildArgs,
    cargoEnv,
    checkBundleDir,
    createManifest,
    defaultCpu,
    exeSuffix,
    expectedNames,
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
    assert.ok(expectedNames(config).includes("ramu-tools-runner"));
    assert.ok(!expectedNames(config).includes("fake_tool"));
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
    });
    assert.equal(parseArgs(["--fetch-only", "--cache-dir", "c"]).mode, "fetch");
    assert.equal(parseArgs(["--verify", "extracted"]).dir, "extracted");
    assert.throws(() => parseArgs(["--jobs", "0"]), /positive integer/);
    assert.throws(() => parseArgs(["--cpu"]), /needs a value/);
    assert.throws(() => parseArgs(["--verify", "--smoke", "x"]), /needs a value/);
    assert.throws(() => parseArgs(["--fetch-only", "--smoke", "x"]), /Only one/);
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
});

test("the source notice names the repository, the commit and the build options", () => {
    const config = readBundleConfig(configText(toolsPackage + enginePackage));
    const text = sourceText({ config, target: "x86_64-unknown-linux-gnu", cpu: "x86-64-v3" });
    assert.match(text, new RegExp(`Commit: +${commit}`));
    assert.match(text, /https:\/\/github.com\/SH11235\/rshogi/);
    assert.match(text, /GNU General Public License, version 3 or later/);
    assert.match(text, /--no-default-features \+nnue-arch\): tournament, gensfen/);
});

function writeBundle(dir: string, target: string, names: string[]) {
    mkdirSync(dir, { recursive: true });
    const files = names.map((name, index) => {
        const file = path.join(dir, `${name}${exeSuffix(target)}`);
        writeFileSync(file, `program ${index}`);
        return {
            name,
            kind: name === "ramu-tools-runner" ? "runner" : "tool",
            package: "tools",
            features: ["nnue-arch"],
            sha256: sha256File(file),
            bytes: `program ${index}`.length,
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
    writeFileSync(path.join(dir, "SOURCE.txt"), "source");
    writeFileSync(path.join(dir, "LICENSE.txt"), "license");
    return manifest;
}

test("the manifest has the fields the desktop catalog reads", (t) => {
    const dir = path.join(tempDir(t), "tools-bundle");
    const manifest = writeBundle(dir, "x86_64-pc-windows-msvc", [
        "tournament",
        "ramu-tools-runner",
    ]);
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
    assert.equal(manifest.files[0].name, "tournament");
    assert.deepEqual(checkBundleDir(dir, ["tournament", "ramu-tools-runner"]), []);
});

test("checking an extracted installer finds missing, changed and forbidden files", (t) => {
    const root = tempDir(t);
    const dir = path.join(root, "usr/lib/Ramu Shogi/tools-bundle");
    writeBundle(dir, "x86_64-unknown-linux-gnu", ["tournament", "ramu-tools-runner"]);
    assert.deepEqual(findBundleDirs(root), [dir]);

    writeFileSync(path.join(dir, "tournament"), "changed");
    writeFileSync(path.join(dir, "engine_options.txt"), "");
    rmSync(path.join(dir, "SOURCE.txt"));
    const problems = checkBundleDir(dir, ["tournament", "gensfen", "ramu-tools-runner"]);
    assert.ok(problems.some((problem) => problem.includes("missing gensfen")));
    assert.ok(problems.some((problem) => problem.includes("tournament does not match")));
    assert.ok(problems.some((problem) => problem.includes("SOURCE.txt is missing")));
    assert.ok(problems.some((problem) => problem.includes("engine_options.txt must not")));
});
