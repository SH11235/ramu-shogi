import { execFileSync } from "node:child_process";
import { closeSync, openSync, readdirSync, readSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const baseline = "2.35";
const versions = new Intl.Collator("en", { numeric: true });

function run(command, args) {
    return execFileSync(command, args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
        env: { ...process.env, LC_ALL: "C" },
        maxBuffer: 32 * 1024 * 1024,
    });
}

function isElf(file) {
    const fd = openSync(file, "r");
    try {
        const magic = Buffer.alloc(4);
        return readSync(fd, magic) === 4 && magic.readUInt32BE() === 0x7f454c46;
    } finally {
        closeSync(fd);
    }
}

function* elfFiles(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* elfFiles(file);
        else if (entry.isFile() && isElf(file)) yield file;
    }
}

function maxRequirement(output) {
    let needs = false;
    let max;
    for (const line of output.split("\n")) {
        if (line.startsWith("Version ")) needs = line.startsWith("Version needs section ");
        if (!needs) continue;
        const version = line.match(/\bName:\s+GLIBC_(\d+(?:\.\d+)+)\s/)?.[1];
        if (version && (!max || versions.compare(version, max) > 0)) max = version;
    }
    return max;
}

export function checkInstaller(
    root,
    host,
    inspect = (file) => run("readelf", ["-WV", "--", file]),
) {
    let count = 0;
    let maximum;
    const violations = [];
    for (const file of elfFiles(root)) {
        count++;
        const required = maxRequirement(inspect(file));
        if (!required) continue;
        if (!maximum || versions.compare(required, maximum) > 0) maximum = required;
        if (versions.compare(required, host) > 0 || versions.compare(required, baseline) > 0) {
            violations.push(`${file} requires GLIBC_${required}`);
        }
    }
    if (!maximum) throw new Error(`${root}: no glibc requirements found in ${count} ELF files`);
    const summary = `${root}: ${count} ELF files, max GLIBC_${maximum}, host ${host}, baseline ${baseline}`;
    if (violations.length) throw new Error([summary, ...violations].join("\n"));
    return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const roots = process.argv.slice(2);
    if (!roots.length) throw new Error("Expected extracted installer directories");
    const host = run("ldd", ["--version"])
        .split("\n")[0]
        .match(/ (\d+(?:\.\d+)+)$/)?.[1];
    if (!host) throw new Error("Cannot determine host glibc from ldd --version");
    for (const root of roots) console.log(checkInstaller(root, host));
}
