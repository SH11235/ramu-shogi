import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";
import { checkInstaller } from "./check-linux-glibc.mjs";

function installer(t: TestContext) {
    const root = mkdtempSync(path.join(tmpdir(), "linux-installer-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(path.join(root, "usr/tools-bundle"), { recursive: true });
    for (const name of ["usr/app", "usr/lib.so.1", "usr/tools-bundle/runner"]) {
        writeFileSync(path.join(root, name), "\x7fELF");
    }
    writeFileSync(path.join(root, "manifest.json"), "{}");
    return root;
}

const versions = `
Version definition section '.gnu.version_d' contains 1 entry:
  0x001c: Rev: 1 Flags: none Index: 2 Cnt: 1 Name: GLIBC_2.43
Version needs section '.gnu.version_r' contains 1 entry:
  000000: Version: 1  File: libc.so.6  Cnt: 3
  0x0010:   Name: GLIBC_2.35  Flags: none  Version: 4
  0x0020:   Name: GLIBC_2.9  Flags: none  Version: 3
  0x0030:   Name: GLIBC_2.2.5  Flags: none  Version: 2
`;

test("checks all ELF files and only counts required versions", (t) => {
    const summary = checkInstaller(installer(t), "2.35", () => versions);
    assert.match(summary, /3 ELF files, max GLIBC_2\.35,/);
});

test("rejects weak requirements above the baseline even on a newer host", (t) => {
    const inspect = (file: string) =>
        file.endsWith("runner")
            ? `${versions}  0x0040: Name: GLIBC_2.39 Flags: WEAK Version: 5`
            : versions;
    assert.throws(
        () => checkInstaller(installer(t), "2.43", inspect),
        /runner requires GLIBC_2\.39/,
    );
});

test("rejects requirements above the build host", (t) => {
    assert.throws(
        () => checkInstaller(installer(t), "2.34", () => versions),
        /app requires GLIBC_2\.35/,
    );
});

test("fails if no glibc requirements can be read", (t) => {
    assert.throws(() => checkInstaller(installer(t), "2.35", () => ""), /no glibc requirements/);
});
