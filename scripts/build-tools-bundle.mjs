import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseToml } from "smol-toml";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const desktopDir = path.join(repositoryRoot, "apps/desktop");
const tauriDir = path.join(desktopDir, "src-tauri");

export const MANIFEST_SCHEMA = 1;
export const BUNDLE_DIR_NAME = "tools-bundle";
export const RUNNER = { package: "ramu-tools-runner", bin: "ramu-tools-runner", kind: "runner" };
export const DOC_FILES = ["SOURCE.txt", "LICENSE.txt"];
const DESKTOP_REPOSITORY = "https://github.com/SH11235/ramu-shogi";
const KINDS = new Set(["tool", "engine", "runner"]);
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const DEFAULT_CPU = {
    "x86_64-unknown-linux-gnu": "x86-64-v3",
    "x86_64-pc-windows-msvc": "x86-64-v3",
    "aarch64-apple-darwin": "apple-m1",
};
const USAGE = `Usage:
  node scripts/build-tools-bundle.mjs [--target <triple>] [--cpu <target-cpu>] [--jobs <n>]
                                      [--cache-dir <dir>] [--out <dir>] [--config <toml>]
  node scripts/build-tools-bundle.mjs --verify <dir> --expect <manifest.json>
                                      (one installer's contents extracted under <dir>)
  node scripts/build-tools-bundle.mjs --smoke <dir>     (run the bundled programs in <dir>)`;

export function parseArgs(args) {
    const options = {
        mode: "build",
        target: undefined,
        cpu: undefined,
        jobs: undefined,
        cacheDir: undefined,
        out: undefined,
        config: undefined,
        dir: undefined,
        expect: undefined,
    };
    const valueFlags = {
        "--target": "target",
        "--cpu": "cpu",
        "--jobs": "jobs",
        "--cache-dir": "cacheDir",
        "--out": "out",
        "--config": "config",
        "--expect": "expect",
    };
    const modeFlags = { "--verify": "verify", "--smoke": "smoke" };
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        const next = () => {
            const value = args[index + 1];
            if (value === undefined || value.startsWith("--")) {
                throw new Error(`${arg} needs a value\n${USAGE}`);
            }
            index += 1;
            return value;
        };
        if (arg in modeFlags) {
            if (options.mode !== "build") {
                throw new Error(`Only one of --verify and --smoke can be given\n${USAGE}`);
            }
            options.mode = modeFlags[arg];
            options.dir = next();
        } else if (arg in valueFlags) {
            options[valueFlags[arg]] = next();
        } else if (arg === "--help" || arg === "-h") {
            options.mode = "help";
        } else {
            throw new Error(`Unknown argument: ${arg}\n${USAGE}`);
        }
    }
    if (options.jobs !== undefined) {
        const jobs = Number(options.jobs);
        if (!Number.isInteger(jobs) || jobs < 1) {
            throw new Error(`--jobs must be a positive integer; received ${options.jobs}`);
        }
        options.jobs = jobs;
    }
    if (options.mode === "verify" && options.expect === undefined) {
        throw new Error(`--verify needs --expect <manifest.json>\n${USAGE}`);
    }
    return options;
}

function requireStringList(value, label) {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        throw new Error(`${label} must be a list of strings`);
    }
    return value;
}

export function readBundleConfig(text) {
    const config = parseToml(text);
    const rshogi = config.rshogi ?? {};
    if (typeof rshogi.repository !== "string" || !/^https:\/\//.test(rshogi.repository)) {
        throw new Error("rshogi.repository must be an https URL");
    }
    if (typeof rshogi.commit !== "string" || !COMMIT_PATTERN.test(rshogi.commit)) {
        throw new Error("rshogi.commit must be a full 40-character commit SHA");
    }
    if (!Array.isArray(config.packages) || config.packages.length === 0) {
        throw new Error("packages must list at least one package");
    }
    const names = new Set([RUNNER.bin]);
    const packages = config.packages.map((entry, index) => {
        const label = `packages[${index}]`;
        if (typeof entry.package !== "string" || !entry.package) {
            throw new Error(`${label}.package must be a crate name`);
        }
        if (!KINDS.has(entry.kind) || entry.kind === "runner") {
            throw new Error(`${label}.kind must be "tool" or "engine"`);
        }
        if (typeof entry.profile !== "string" || !NAME_PATTERN.test(entry.profile)) {
            throw new Error(`${label}.profile must be a cargo profile name`);
        }
        if (typeof entry["default-features"] !== "boolean") {
            throw new Error(`${label}.default-features must be true or false`);
        }
        const features = requireStringList(entry.features, `${label}.features`);
        const bins = requireStringList(entry.bins, `${label}.bins`);
        if (bins.length === 0) throw new Error(`${label}.bins must not be empty`);
        for (const bin of bins) {
            if (!NAME_PATTERN.test(bin)) throw new Error(`${label}: unusable bin name ${bin}`);
            if (names.has(bin)) throw new Error(`${label}: bin ${bin} is listed twice`);
            names.add(bin);
        }
        return {
            package: entry.package,
            kind: entry.kind,
            profile: entry.profile,
            defaultFeatures: entry["default-features"],
            features,
            bins,
        };
    });
    return { repository: rshogi.repository, commit: rshogi.commit, packages };
}

export function exeSuffix(target) {
    return target.includes("-windows-") ? ".exe" : "";
}

export function defaultCpu(target) {
    const cpu = DEFAULT_CPU[target];
    if (!cpu) throw new Error(`No default target-cpu for ${target}; pass --cpu`);
    return cpu;
}

/** cargo が成果物を置くディレクトリの名前 (dev profile だけ debug になる)。 */
export function profileDir(profile) {
    return profile === "dev" ? "debug" : profile;
}

export function cargoBuildArgs({ entry, target, targetDir, jobs }) {
    const args = ["build", "--locked", "--profile", entry.profile, "--target", target];
    args.push("--target-dir", targetDir, "-p", entry.package);
    if (!entry.defaultFeatures) args.push("--no-default-features");
    if (entry.features.length > 0) args.push("--features", entry.features.join(","));
    for (const bin of entry.bins) args.push("--bin", bin);
    if (jobs !== undefined) args.push("-j", String(jobs));
    return args;
}

/**
 * rshogi の .cargo/config.toml は x86_64 で target-cpu=native を指定している。RUSTFLAGS は
 * config の rustflags より優先されるので、明示の値で必ず上書きする。
 */
export function cargoEnv(baseEnv, { target, cpu, commit }) {
    const flags = [`-C target-cpu=${cpu}`];
    // AppImage を作る linuxdeploy は usr/lib の下の ELF の rpath を $ORIGIN に書き換え、manifest の
    // sha256 と合わなくなる。先に同じ値の RUNPATH を持たせておくと patchelf は書き換えない。
    if (target.includes("-linux-")) flags.push("-C link-arg=-Wl,--enable-new-dtags,-rpath,$ORIGIN");
    const env = { ...baseEnv, RUSTFLAGS: flags.join(" ") };
    delete env.CARGO_ENCODED_RUSTFLAGS;
    delete env.CARGO_BUILD_RUSTFLAGS;
    if (commit) env.RSHOGI_BUILD_COMMIT = commit;
    return env;
}

export function manifestFeatures(entry) {
    return entry.defaultFeatures ? ["default", ...entry.features] : [...entry.features];
}

export function createManifest({ target, cpu, commit, desktopVersion, files }) {
    return {
        schema: MANIFEST_SCHEMA,
        target,
        cpu,
        rshogi_commit: commit,
        desktop_version: desktopVersion,
        files: files.map((file) => ({
            name: file.name,
            kind: file.kind,
            package: file.package,
            features: file.features,
            sha256: file.sha256,
            bytes: file.bytes,
        })),
    };
}

/** 置き場に置く名前。実行ファイルは OS の拡張子を足し、付属の文書は名前のまま置く。 */
export function bundleFileName(file, target) {
    return file.kind === "doc" ? file.name : `${file.name}${exeSuffix(target)}`;
}

/** 置き場にあるべきファイルの名前と種類 (manifest.json 自身を除く)。 */
export function expectedKinds(config) {
    const kinds = new Map();
    for (const entry of config.packages) {
        for (const bin of entry.bins) kinds.set(bin, entry.kind);
    }
    kinds.set(RUNNER.bin, RUNNER.kind);
    for (const doc of DOC_FILES) kinds.set(doc, "doc");
    return kinds;
}

export function sourceText({ config, target, cpu, desktop }) {
    const programs = config.packages.flatMap((entry) => entry.bins);
    const lines = [
        "The tools and the USI engine in this directory are built from rshogi, licensed",
        "under the GNU General Public License, version 3 or later (see LICENSE.txt):",
        `  ${programs.join(", ")}`,
        "",
        `Source:  ${config.repository}`,
        `Commit:  ${config.commit}`,
        `Archive: ${config.repository}/archive/${config.commit}.tar.gz`,
        "",
        `Target: ${target}, target-cpu=${cpu}`,
    ];
    for (const entry of config.packages) {
        const features = entry.defaultFeatures
            ? ["(default)", ...entry.features]
            : ["--no-default-features", ...entry.features.map((feature) => `+${feature}`)];
        lines.push(
            `Package ${entry.package} (profile ${entry.profile}, ${features.join(" ")}): ${entry.bins.join(", ")}`,
        );
    }
    lines.push(
        "",
        `${RUNNER.bin} is part of Ramu Shogi, also licensed under the GNU General Public License,`,
        "version 3 or later, and is built from apps/desktop/src-tauri/crates/tools-runner of:",
        "",
        `Source:  ${DESKTOP_REPOSITORY}`,
        `Commit:  ${desktop.commit}${desktop.modified ? " (with local changes)" : ""}`,
        "",
    );
    return lines.join("\n");
}

export function sha256File(file) {
    const hash = createHash("sha256");
    hash.update(readFileSync(file));
    return hash.digest("hex");
}

function run(command, args, { cwd, env } = {}) {
    console.log(`$ ${command} ${args.join(" ")}${cwd ? `   (in ${cwd})` : ""}`);
    const result = spawnSync(command, args, { cwd, env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`${command} ${args[0]} failed with exit code ${result.status}`);
    }
}

function capture(command, args, { cwd } = {}) {
    const result = spawnSync(command, args, { cwd, encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr.trim()}`);
    }
    return result.stdout.trim();
}

export function defaultCacheDir(env = process.env) {
    if (env.RAMU_TOOLS_BUNDLE_CACHE) return env.RAMU_TOOLS_BUNDLE_CACHE;
    const base =
        process.platform === "win32" && env.LOCALAPPDATA
            ? env.LOCALAPPDATA
            : (env.XDG_CACHE_HOME ?? path.join(homedir(), ".cache"));
    return path.join(base, "ramu-shogi", BUNDLE_DIR_NAME);
}

/** build の置き場は commit・target・CPU ごとに分ける (別の条件の build が作業木と成果物を共有しない)。 */
export function buildDirName({ commit, target, cpu }) {
    return `${commit}-${target}-${cpu}`.replace(/[^A-Za-z0-9._-]/g, "_");
}

/** ディレクトリから上にある Cargo の設定ファイル。build の入力が固定の commit の外から変わらないようにする。 */
export function ancestorCargoConfigs(dir, cargoHome) {
    const found = [];
    const home = cargoHome ? path.resolve(cargoHome) : undefined;
    let current = path.resolve(dir);
    for (;;) {
        const cargoDir = path.join(current, ".cargo");
        if (cargoDir !== home) {
            for (const name of ["config.toml", "config"]) {
                if (existsSync(path.join(cargoDir, name))) found.push(path.join(cargoDir, name));
            }
        }
        const parent = path.dirname(current);
        if (parent === current) return found;
        current = parent;
    }
}

/**
 * 取得用の bare リポジトリに固定の commit を取り込み、build ごとに新しい作業木を作る。
 * 作業木は毎回作り直すので、前の build の未追跡のファイルが入力に混ざらない。
 */
function prepareSource(cacheDir, buildDir, config) {
    const store = path.join(cacheDir, "rshogi.git");
    if (!existsSync(path.join(store, "HEAD"))) {
        mkdirSync(store, { recursive: true });
        run("git", ["init", "--quiet", "--bare", store]);
    }
    const pin = `refs/pinned/${config.commit}`;
    const known = spawnSync("git", ["--git-dir", store, "rev-parse", "--verify", "--quiet", pin], {
        encoding: "utf8",
    }).stdout?.trim();
    if (known !== config.commit) {
        run("git", [
            "--git-dir",
            store,
            "fetch",
            "--quiet",
            "--depth",
            "1",
            config.repository,
            `+${config.commit}:${pin}`,
        ]);
    }
    const sourceDir = path.join(buildDir, "src");
    if (existsSync(sourceDir)) {
        spawnSync("git", ["--git-dir", store, "worktree", "remove", "--force", sourceDir], {
            stdio: "inherit",
        });
        rmSync(sourceDir, { recursive: true, force: true });
    }
    run("git", ["--git-dir", store, "worktree", "prune"]);
    run("git", ["--git-dir", store, "worktree", "add", "--quiet", "--detach", sourceDir, pin]);
    const head = capture("git", ["rev-parse", "HEAD"], { cwd: sourceDir });
    if (head !== config.commit) throw new Error(`Checked out ${head}, expected ${config.commit}`);
    const status = capture("git", ["status", "--porcelain", "--untracked-files=all", "--ignored"], {
        cwd: sourceDir,
    });
    if (status) throw new Error(`${sourceDir} is not a clean checkout:\n${status}`);
    const configs = ancestorCargoConfigs(
        buildDir,
        process.env.CARGO_HOME ?? path.join(homedir(), ".cargo"),
    );
    if (configs.length > 0) {
        throw new Error(
            `Cargo config files above the build directory would change the build:\n${configs.join("\n")}`,
        );
    }
    return { sourceDir, commit: head };
}

/** 同じ置き場を使う build が重ならないようにする。止まった build の印は手で消す。 */
function lockBuildDir(buildDir) {
    mkdirSync(buildDir, { recursive: true });
    const lock = path.join(buildDir, ".lock");
    try {
        mkdirSync(lock);
    } catch (error) {
        if (error.code === "EEXIST") {
            throw new Error(
                `Another build is using ${buildDir}; remove ${lock} if it is left over`,
            );
        }
        throw error;
    }
    return () => rmSync(lock, { recursive: true, force: true });
}

function desktopSource() {
    try {
        const commit = capture("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot });
        const modified = capture("git", ["status", "--porcelain", "--untracked-files=no"], {
            cwd: repositoryRoot,
        });
        return { commit, modified: modified.length > 0 };
    } catch {
        return { commit: "unknown", modified: false };
    }
}

function hostTarget() {
    const line = capture("rustc", ["-vV"])
        .split(/\r?\n/)
        .find((entry) => entry.startsWith("host: "));
    if (!line) throw new Error("rustc -vV did not report the host target");
    return line.slice("host: ".length);
}

function rustupAvailable() {
    const result = spawnSync("rustup", ["--version"], { stdio: "ignore" });
    return !result.error && result.status === 0;
}

function build(options) {
    const config = readBundleConfig(readFileSync(options.config, "utf8"));
    const target = options.target ?? hostTarget();
    const cpu = options.cpu ?? defaultCpu(target);
    const outDir = options.out;
    // 失敗したときに前の同梱物や途中の出力が残らないよう、置き場は最初に空にし、
    // 一時ディレクトリで完成させて確かめたものだけを置く。
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });

    const buildDir = path.join(
        options.cacheDir,
        "builds",
        buildDirName({ commit: config.commit, target, cpu }),
    );
    const unlock = lockBuildDir(buildDir);
    try {
        const { sourceDir, commit } = prepareSource(options.cacheDir, buildDir, config);
        // rust-toolchain.toml の版を、対象の target 込みで入れておく (rustup が自動で入れない版がある)。
        if (rustupAvailable()) {
            run(
                "rustup",
                [
                    "toolchain",
                    "install",
                    "--profile",
                    "minimal",
                    "--no-self-update",
                    "--target",
                    target,
                ],
                { cwd: sourceDir },
            );
        }
        const rshogiTargetDir = path.join(buildDir, "target");
        const suffix = exeSuffix(target);
        const built = [];
        for (const entry of config.packages) {
            run(
                "cargo",
                cargoBuildArgs({ entry, target, targetDir: rshogiTargetDir, jobs: options.jobs }),
                { cwd: sourceDir, env: cargoEnv(process.env, { target, cpu, commit }) },
            );
            for (const bin of entry.bins) {
                built.push({
                    name: bin,
                    kind: entry.kind,
                    package: entry.package,
                    features: manifestFeatures(entry),
                    path: path.join(
                        rshogiTargetDir,
                        target,
                        profileDir(entry.profile),
                        `${bin}${suffix}`,
                    ),
                });
            }
        }

        const runnerEntry = {
            package: RUNNER.package,
            profile: "release",
            defaultFeatures: true,
            features: [],
            bins: [RUNNER.bin],
        };
        const tauriTargetDir = path.join(tauriDir, "target");
        run(
            "cargo",
            cargoBuildArgs({
                entry: runnerEntry,
                target,
                targetDir: tauriTargetDir,
                jobs: options.jobs,
            }),
            { cwd: tauriDir, env: cargoEnv(process.env, { target, cpu }) },
        );
        built.push({
            name: RUNNER.bin,
            kind: RUNNER.kind,
            package: RUNNER.package,
            features: [],
            path: path.join(tauriTargetDir, target, "release", `${RUNNER.bin}${suffix}`),
        });

        const staging = `${outDir}.staging-${process.pid}`;
        rmSync(staging, { recursive: true, force: true });
        mkdirSync(staging, { recursive: true });
        try {
            copyFileSync(path.join(sourceDir, "LICENSE"), path.join(staging, "LICENSE.txt"));
            writeFileSync(
                path.join(staging, "SOURCE.txt"),
                sourceText({ config, target, cpu, desktop: desktopSource() }),
            );
            const docs = DOC_FILES.map((name) => ({
                name,
                kind: "doc",
                package: null,
                features: [],
            }));
            const files = [...built, ...docs].map((file) => {
                const destination = path.join(staging, bundleFileName(file, target));
                if (file.path) copyFileSync(file.path, destination);
                return {
                    ...file,
                    sha256: sha256File(destination),
                    bytes: statSync(destination).size,
                };
            });
            const tauriConfig = JSON.parse(
                readFileSync(path.join(tauriDir, "tauri.conf.json"), "utf8"),
            );
            const expected = {
                kinds: expectedKinds(config),
                target,
                cpu,
                commit,
                desktopVersion: tauriConfig.version,
            };
            const manifest = createManifest({
                target,
                cpu,
                commit,
                desktopVersion: expected.desktopVersion,
                files,
            });
            writeFileSync(
                path.join(staging, "manifest.json"),
                `${JSON.stringify(manifest, null, 2)}\n`,
            );
            const problems = checkBundleDir(staging, expected);
            if (problems.length > 0) throw new Error(problems.join("\n"));
            rmSync(outDir, { recursive: true, force: true });
            renameSync(staging, outDir);
            const total = files.reduce((sum, file) => sum + file.bytes, 0);
            console.log(
                `Wrote ${files.length} files (${(total / 1024 / 1024).toFixed(1)} MiB) to ${outDir}`,
            );
        } finally {
            rmSync(staging, { recursive: true, force: true });
        }
    } finally {
        unlock();
    }
}

function listFiles(dir, prefix = "") {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative];
    });
}

/**
 * 置き場 1 つを、manifest と期待 (名前ごとの種類・target・CPU・commit・Desktop の版) に突き合わせる。
 * 置き場には manifest.json と、manifest の files に載ったファイルだけがあること。問題の一覧を返す。
 */
export function checkBundleDir(dir, expected) {
    let manifest;
    try {
        manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    } catch (error) {
        return [`${dir}: manifest.json is unreadable: ${error.message}`];
    }
    const problems = [];
    const problem = (message) => problems.push(`${dir}: ${message}`);
    if (manifest.schema !== MANIFEST_SCHEMA) problem(`schema ${manifest.schema}`);
    for (const [key, field] of [
        ["target", "target"],
        ["cpu", "cpu"],
        ["commit", "rshogi_commit"],
        ["desktopVersion", "desktop_version"],
    ]) {
        if (manifest[field] !== expected[key]) {
            problem(`${field} is ${manifest[field]}, expected ${expected[key]}`);
        }
    }
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    const seen = new Set();
    const allowed = new Set(["manifest.json"]);
    for (const file of files) {
        if (seen.has(file.name)) problem(`${file.name} is listed twice`);
        seen.add(file.name);
        const kind = expected.kinds.get(file.name);
        if (kind === undefined) {
            problem(`unexpected ${file.name}`);
            continue;
        }
        if (file.kind !== kind) problem(`${file.name} is a ${file.kind}, expected a ${kind}`);
        const fileName = bundleFileName({ name: file.name, kind }, expected.target);
        allowed.add(fileName);
        const filePath = path.join(dir, fileName);
        if (!existsSync(filePath)) {
            problem(`${fileName} is missing`);
        } else if (statSync(filePath).size !== file.bytes || sha256File(filePath) !== file.sha256) {
            problem(`${fileName} does not match the manifest`);
        }
    }
    for (const name of expected.kinds.keys()) {
        if (!seen.has(name)) problem(`missing ${name}`);
    }
    for (const name of listFiles(dir)) {
        if (!allowed.has(name)) problem(`${name} is not in the manifest`);
    }
    return problems;
}

export function findBundleDirs(root) {
    const found = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const child = path.join(dir, entry.name);
            if (entry.name === BUNDLE_DIR_NAME && existsSync(path.join(child, "manifest.json"))) {
                found.push(child);
            } else {
                walk(child);
            }
        }
    };
    walk(root);
    return found;
}

function expectationFromManifest(config, manifest) {
    return {
        kinds: expectedKinds(config),
        target: manifest.target,
        cpu: manifest.cpu,
        commit: config.commit,
        desktopVersion: JSON.parse(readFileSync(path.join(tauriDir, "tauri.conf.json"), "utf8"))
            .version,
    };
}

/** 展開したインストーラ 1 つの中の同梱物を、build の直後に作った manifest と突き合わせる。 */
function verify(options) {
    const config = readBundleConfig(readFileSync(options.config, "utf8"));
    const expectedBytes = readFileSync(path.resolve(options.expect));
    const expected = expectationFromManifest(config, JSON.parse(expectedBytes.toString("utf8")));
    const dirs = findBundleDirs(options.dir);
    if (dirs.length !== 1) {
        throw new Error(
            `Expected one ${BUNDLE_DIR_NAME}/manifest.json under ${options.dir}, found ${dirs.length}`,
        );
    }
    const [dir] = dirs;
    const problems = checkBundleDir(dir, expected);
    if (!readFileSync(path.join(dir, "manifest.json")).equals(expectedBytes)) {
        problems.push(`${dir}: manifest.json differs from ${options.expect}`);
    }
    if (problems.length > 0) throw new Error(problems.join("\n"));
    console.log(`${dir}: ${expected.kinds.size} files match ${options.expect}`);
}

/**
 * 同梱物を実際に起動して確かめる。中身が manifest と合わなければ何も起動しない。
 * ツールは固定の commit で --describe-json に答え、エンジンは usiok を返して正常に終わること。
 * runner は引数なしで使い方を出して終わること (ジョブを始めずに起動を確かめる)。
 */
function smoke(options) {
    const config = readBundleConfig(readFileSync(options.config, "utf8"));
    const dir = options.dir;
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    const checked = checkBundleDir(dir, expectationFromManifest(config, manifest));
    if (checked.length > 0) throw new Error(checked.join("\n"));
    const problems = [];
    const exit = (result) => result.error?.code ?? result.status ?? result.signal;
    for (const file of manifest.files) {
        const program = path.join(dir, bundleFileName(file, manifest.target));
        if (file.kind === "tool") {
            const result = spawnSync(program, ["--describe-json"], {
                encoding: "utf8",
                timeout: 10_000,
                maxBuffer: 4 * 1024 * 1024,
            });
            let description;
            try {
                description = result.status === 0 ? JSON.parse(result.stdout) : undefined;
            } catch {
                description = undefined;
            }
            if (!description) {
                problems.push(`${file.name}: no --describe-json (exit ${exit(result)})`);
            } else if (description.tool !== file.name) {
                problems.push(`${file.name}: describes itself as ${description.tool}`);
            } else if (description.build?.commit !== manifest.rshogi_commit) {
                problems.push(
                    `${file.name}: built from ${description.build?.commit}, expected ${manifest.rshogi_commit}`,
                );
            } else {
                console.log(
                    `${file.name}: --describe-json ok (${description.build.features.join(",")})`,
                );
            }
        } else if (file.kind === "engine") {
            const result = spawnSync(program, [], {
                input: "usi\nquit\n",
                encoding: "utf8",
                timeout: 10_000,
            });
            if (/^usiok\s*$/m.test(result.stdout ?? "") && result.status === 0) {
                console.log(
                    `${file.name}: usiok (${result.stdout.match(/^id name (.*)$/m)?.[1] ?? "?"})`,
                );
            } else {
                problems.push(
                    `${file.name}: no usiok or did not exit cleanly (exit ${exit(result)})`,
                );
            }
        } else if (file.kind === "runner") {
            const result = spawnSync(program, [], { encoding: "utf8", timeout: 10_000 });
            if (result.status === 2 && /^usage: ramu-tools-runner /m.test(result.stderr ?? "")) {
                console.log(`${file.name}: starts and prints its usage`);
            } else {
                problems.push(`${file.name}: did not start as expected (exit ${exit(result)})`);
            }
        }
    }
    if (problems.length > 0) throw new Error(problems.join("\n"));
}

export async function main(args, env = process.env) {
    const options = parseArgs(args);
    if (options.mode === "help") {
        console.log(USAGE);
        return;
    }
    options.config = path.resolve(options.config ?? path.join(desktopDir, "tools-bundle.toml"));
    options.cacheDir = path.resolve(options.cacheDir ?? defaultCacheDir(env));
    options.out = path.resolve(options.out ?? path.join(tauriDir, BUNDLE_DIR_NAME));
    if (options.mode === "verify") return verify(options);
    if (options.mode === "smoke") return smoke(options);
    return build(options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    await main(process.argv.slice(2)).catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
