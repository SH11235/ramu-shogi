// rust/ を wasm にビルドし、wasm-bindgen (--target web) と wasm-opt を通して pkg/ に出力する。
//
// 使い方: node packages/book-client/scripts/build-wasm.mjs

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const artifactName = "book_wasm";
const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rustRoot = path.join(packageDir, "rust");
const outDir = path.join(packageDir, "pkg");
const cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), ".cargo");

// rustc の wasm32-unknown-unknown が既定で使う機能。wasm-opt 側でも許可しないと検証で落ちる
const wasmFeatures = [
    "--enable-bulk-memory",
    "--enable-mutable-globals",
    "--enable-nontrapping-float-to-int",
    "--enable-sign-ext",
    "--enable-reference-types",
    "--enable-multivalue",
];

function run(cmd, args, { capture = false, env = process.env } = {}) {
    const result = spawnSync(cmd, args, {
        cwd: rustRoot,
        env,
        stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) throw new Error(`${cmd} を起動できません: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`Command failed: ${cmd} ${args.join(" ")}`);
    return capture ? result.stdout.trim() : "";
}

// glue と wasm 側の wasm-bindgen は版が一致しないと実行時に壊れるため、CLI の版を Cargo.lock に揃えさせる
function ensureWasmBindgen() {
    const lock = readFileSync(path.join(rustRoot, "Cargo.lock"), "utf8").replace(/\r\n/g, "\n");
    const block = lock
        .split("[[package]]")
        .find((entry) => entry.includes('\nname = "wasm-bindgen"\n'));
    const expected = block?.match(/\nversion = "([^"]+)"/)?.[1];
    if (!expected) throw new Error("wasm-bindgen の版を Cargo.lock から読めません");
    const install = `cargo install wasm-bindgen-cli --version ${expected}`;
    const check = spawnSync("wasm-bindgen", ["--version"], { encoding: "utf8" });
    if (check.error || check.status !== 0) {
        throw new Error(`wasm-bindgen CLI ${expected} が必要です。${install}`);
    }
    const actual = check.stdout.trim();
    if (actual !== `wasm-bindgen ${expected}`) {
        throw new Error(`wasm-bindgen CLI ${expected} が必要です (現在: ${actual})。${install}`);
    }
}

// panic の位置にローカルの絶対パスが入らないよう、依存・手元の crate・rust-src のパスを置き換える
function localPrefixes() {
    const metadata = JSON.parse(
        run("cargo", ["metadata", "--format-version", "1", "--locked"], { capture: true }),
    );
    const sysroot = run("rustc", ["--print", "sysroot"], { capture: true });
    return [
        [cargoHome, "/cargo"],
        [path.join(sysroot, "lib/rustlib/src/rust"), "/rustc"],
        ...metadata.packages
            .filter(({ source }) => source === null)
            .map(({ name, manifest_path: manifest }) => [path.dirname(manifest), `/${name}`]),
    ];
}

// target dir は CARGO_TARGET_DIR や cargo config で変わるので、cargo が報告した成果物のパスを使う
function cargoBuild(prefixes) {
    const rustflags = [
        ...(process.env.RUSTFLAGS ?? "").split(/\s+/).filter(Boolean),
        ...prefixes.map(([from, to]) => `--remap-path-prefix=${from}=${to}`),
    ];
    const { RUSTFLAGS: _ignored, ...baseEnv } = process.env;
    const output = run(
        "cargo",
        [
            "build",
            "--release",
            "--target",
            "wasm32-unknown-unknown",
            // 照合した Cargo.lock のままビルドする。Cargo.toml だけ変えて lock が古いときは止める
            "--locked",
            "--message-format=json-render-diagnostics",
        ],
        {
            capture: true,
            env: { ...baseEnv, CARGO_ENCODED_RUSTFLAGS: rustflags.join("\x1f") },
        },
    );
    const wasmFiles = output
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line))
        .filter((message) => message.reason === "compiler-artifact")
        .filter((message) => message.target?.name === artifactName)
        .flatMap((message) => message.filenames ?? [])
        .filter((file) => file.endsWith(".wasm"));
    if (wasmFiles.length !== 1) {
        throw new Error(`cargo の成果物から wasm を 1 つに特定できません: ${wasmFiles.join(", ")}`);
    }
    return wasmFiles[0];
}

function assertNoLocalPaths(filePath, prefixes) {
    const contents = readFileSync(filePath).toString("latin1");
    const leaked = [os.homedir(), ...prefixes.map(([from]) => from)].filter((prefix) =>
        contents.includes(prefix),
    );
    if (leaked.length > 0) {
        throw new Error(`${filePath} にローカルの絶対パスが残っています: ${leaked.join(", ")}`);
    }
}

try {
    ensureWasmBindgen();
    const wasmOpt = createRequire(import.meta.url).resolve("binaryen/bin/wasm-opt");
    const prefixes = localPrefixes();
    const builtWasm = cargoBuild(prefixes);
    assertNoLocalPaths(builtWasm, prefixes);

    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    run("wasm-bindgen", ["--target", "web", "--typescript", "--out-dir", outDir, builtWasm]);
    const wasm = path.join(outDir, `${artifactName}_bg.wasm`);
    run(process.execPath, [wasmOpt, "-O3", ...wasmFeatures, wasm, "-o", wasm]);

    const bytes = readFileSync(wasm);
    console.log(`Wrote ${outDir}: ${bytes.length} bytes, ${gzipSync(bytes).length} gzipped`);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
