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
// 同梱のエンジンが起動時に自動で読み、渡したオプションを上書きしてしまうファイル。
export const FORBIDDEN_FILES = ["engine_options.txt", "spsa.params"];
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
  node scripts/build-tools-bundle.mjs --fetch-only [--cache-dir <dir>] [--config <toml>]
  node scripts/build-tools-bundle.mjs --verify <dir>    (installer contents extracted under <dir>)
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
    };
    const valueFlags = {
        "--target": "target",
        "--cpu": "cpu",
        "--jobs": "jobs",
        "--cache-dir": "cacheDir",
        "--out": "out",
        "--config": "config",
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
        if (arg === "--fetch-only") {
            options.mode = setMode(options.mode, "fetch");
        } else if (arg in modeFlags) {
            options.mode = setMode(options.mode, modeFlags[arg]);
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
    return options;
}

function setMode(current, mode) {
    if (current !== "build") {
        throw new Error(`Only one of --fetch-only, --verify and --smoke can be given\n${USAGE}`);
    }
    return mode;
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

export function sourceText({ config, target, cpu }) {
    const lines = [
        "The programs in this directory are built from rshogi, licensed under the",
        "GNU General Public License, version 3 or later (see LICENSE.txt).",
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
        `${RUNNER.bin} is part of Ramu Shogi (apps/desktop/src-tauri/crates/tools-runner).`,
        "",
    );
    return lines.join("\n");
}

export function sha256File(file) {
    const hash = createHash("sha256");
    hash.update(readFileSync(file));
    return hash.digest("hex");
}

function run(command, args, { cwd, env, allowFailure = false } = {}) {
    console.log(`$ ${command} ${args.join(" ")}${cwd ? `   (in ${cwd})` : ""}`);
    const result = spawnSync(command, args, { cwd, env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0 && !allowFailure) {
        throw new Error(`${command} ${args[0]} failed with exit code ${result.status}`);
    }
    return result.status;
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

/** 固定の commit だけを浅く取得する。既にその commit が checkout されていれば何もしない。 */
function ensureSource(sourceDir, config) {
    mkdirSync(sourceDir, { recursive: true });
    if (!existsSync(path.join(sourceDir, ".git"))) {
        run("git", ["init", "--quiet", sourceDir]);
    }
    const head = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], {
        cwd: sourceDir,
        encoding: "utf8",
    }).stdout?.trim();
    if (head !== config.commit) {
        run("git", ["fetch", "--quiet", "--depth", "1", config.repository, config.commit], {
            cwd: sourceDir,
        });
        run(
            "git",
            [
                "-c",
                "advice.detachedHead=false",
                "checkout",
                "--quiet",
                "--force",
                "--detach",
                config.commit,
            ],
            {
                cwd: sourceDir,
            },
        );
    }
    const checkedOut = capture("git", ["rev-parse", "HEAD"], { cwd: sourceDir });
    if (checkedOut !== config.commit) {
        throw new Error(`Checked out ${checkedOut}, expected ${config.commit}`);
    }
    const dirty = capture("git", ["status", "--porcelain", "--untracked-files=no"], {
        cwd: sourceDir,
    });
    if (dirty) throw new Error(`${sourceDir} has local changes:\n${dirty}`);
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

/** 置き場の中身を入れ替える。リポジトリに入れている .gitignore だけは残す。 */
function clearOutput(outDir) {
    mkdirSync(outDir, { recursive: true });
    for (const name of readdirSync(outDir)) {
        if (name === ".gitignore") continue;
        rmSync(path.join(outDir, name), { recursive: true, force: true });
    }
}

function build(options) {
    const config = readBundleConfig(readFileSync(options.config, "utf8"));
    const sourceDir = path.join(options.cacheDir, "rshogi");
    ensureSource(sourceDir, config);
    const target = options.target ?? hostTarget();
    // rust-toolchain.toml の版を、対象の target 込みで入れておく (rustup が自動で入れない版がある)。
    // CI では取得の段で入れ、cache の段が checkout の中で cargo を呼べるようにする。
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
    if (options.mode === "fetch") {
        console.log(`rshogi ${config.commit} is at ${sourceDir}`);
        return;
    }

    const cpu = options.cpu ?? defaultCpu(target);
    const suffix = exeSuffix(target);
    const rshogiTargetDir = path.join(sourceDir, "target");

    const built = [];
    for (const entry of config.packages) {
        run(
            "cargo",
            cargoBuildArgs({ entry, target, targetDir: rshogiTargetDir, jobs: options.jobs }),
            {
                cwd: sourceDir,
                env: cargoEnv(process.env, { target, cpu, commit: config.commit }),
            },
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
        {
            cwd: tauriDir,
            env: cargoEnv(process.env, { target, cpu }),
        },
    );
    built.push({
        name: RUNNER.bin,
        kind: RUNNER.kind,
        package: RUNNER.package,
        features: [],
        path: path.join(tauriTargetDir, target, "release", `${RUNNER.bin}${suffix}`),
    });

    const outDir = options.out;
    clearOutput(outDir);
    const files = built.map((file) => {
        const destination = path.join(outDir, `${file.name}${suffix}`);
        copyFileSync(file.path, destination);
        return { ...file, sha256: sha256File(destination), bytes: statSync(destination).size };
    });
    copyFileSync(path.join(sourceDir, "LICENSE"), path.join(outDir, "LICENSE.txt"));
    writeFileSync(path.join(outDir, "SOURCE.txt"), sourceText({ config, target, cpu }));
    const tauriConfig = JSON.parse(readFileSync(path.join(tauriDir, "tauri.conf.json"), "utf8"));
    const manifest = createManifest({
        target,
        cpu,
        commit: config.commit,
        desktopVersion: tauriConfig.version,
        files,
    });
    // manifest は最後に置く。途中で止まった置き場を、受け側が同梱物として読まないようにする。
    const manifestPath = path.join(outDir, "manifest.json");
    writeFileSync(`${manifestPath}.tmp`, `${JSON.stringify(manifest, null, 2)}\n`);
    renameSync(`${manifestPath}.tmp`, manifestPath);
    const total = files.reduce((sum, file) => sum + file.bytes, 0);
    console.log(
        `Wrote ${files.length} programs (${(total / 1024 / 1024).toFixed(1)} MiB) to ${outDir}`,
    );
}

/** 置き場 1 つの中身を manifest と突き合わせる。問題の一覧を返す。 */
export function checkBundleDir(dir, expectedNames) {
    const problems = [];
    let manifest;
    try {
        manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    } catch (error) {
        return [`${dir}: manifest.json is unreadable: ${error.message}`];
    }
    if (manifest.schema !== MANIFEST_SCHEMA) problems.push(`${dir}: schema ${manifest.schema}`);
    if (!COMMIT_PATTERN.test(manifest.rshogi_commit ?? "")) {
        problems.push(`${dir}: rshogi_commit is missing`);
    }
    const suffix = exeSuffix(manifest.target ?? "");
    const names = (manifest.files ?? []).map((file) => file.name);
    if (expectedNames) {
        const missing = expectedNames.filter((name) => !names.includes(name));
        const extra = names.filter((name) => !expectedNames.includes(name));
        if (missing.length > 0) problems.push(`${dir}: missing ${missing.join(", ")}`);
        if (extra.length > 0) problems.push(`${dir}: unexpected ${extra.join(", ")}`);
    }
    for (const file of manifest.files ?? []) {
        const filePath = path.join(dir, `${file.name}${suffix}`);
        if (!existsSync(filePath)) {
            problems.push(`${dir}: ${file.name}${suffix} is missing`);
            continue;
        }
        if (statSync(filePath).size !== file.bytes || sha256File(filePath) !== file.sha256) {
            problems.push(`${dir}: ${file.name}${suffix} does not match the manifest`);
        }
    }
    for (const name of ["SOURCE.txt", "LICENSE.txt"]) {
        if (!existsSync(path.join(dir, name))) problems.push(`${dir}: ${name} is missing`);
    }
    for (const name of FORBIDDEN_FILES) {
        if (existsSync(path.join(dir, name))) problems.push(`${dir}: ${name} must not be bundled`);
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

export function expectedNames(config) {
    return [...config.packages.flatMap((entry) => entry.bins), RUNNER.bin];
}

function verify(options) {
    const config = readBundleConfig(readFileSync(options.config, "utf8"));
    const dirs = findBundleDirs(options.dir);
    if (dirs.length === 0)
        throw new Error(`No ${BUNDLE_DIR_NAME}/manifest.json under ${options.dir}`);
    const problems = dirs.flatMap((dir) => checkBundleDir(dir, expectedNames(config)));
    for (const dir of dirs) {
        const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
        if (manifest.rshogi_commit !== config.commit) {
            problems.push(
                `${dir}: built from ${manifest.rshogi_commit}, expected ${config.commit}`,
            );
        }
        console.log(`${dir}: ${manifest.files.length} programs`);
    }
    if (problems.length > 0) throw new Error(problems.join("\n"));
}

/**
 * 同梱物を実際に起動して確かめる。引数定義の入口が未実装のツールは報告だけにし、答えたツールの
 * commit が固定の commit と違うとき (RSHOGI_BUILD_COMMIT の付け忘れ・古い cache) は失敗にする。
 */
function smoke(options) {
    const dir = options.dir;
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    const suffix = exeSuffix(manifest.target);
    const problems = checkBundleDir(dir);
    for (const file of manifest.files) {
        const program = path.join(dir, `${file.name}${suffix}`);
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
                console.log(
                    `${file.name}: no --describe-json (exit ${result.status ?? result.signal})`,
                );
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
            if (/^usiok\s*$/m.test(result.stdout ?? "")) {
                const name = result.stdout.match(/^id name (.*)$/m)?.[1] ?? "?";
                console.log(`${file.name}: usiok (${name})`);
            } else {
                problems.push(`${file.name}: no usiok (exit ${result.status ?? result.signal})`);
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
