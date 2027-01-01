import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../..");

it("閉じるだけのボタンに、進む処理を止める「やめる」を使わない", () => {
    const files = globSync(
        ["apps/web/src/**/*.tsx", "apps/desktop/src/**/*.tsx", "packages/ui/src/**/*.tsx"],
        { cwd: root },
    );
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((file) =>
        (
            readFileSync(path.join(root, file), "utf8").match(
                /<(AlertDialogCancel|DialogClose)\b[\s\S]*?<\/\1>/g,
            ) ?? []
        ).some((element) => element.includes('"common.cancelButton"')),
    );
    expect(offenders).toEqual([]);
});
