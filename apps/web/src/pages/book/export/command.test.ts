import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { cutName, mergeCommand, outputNames } from "./command";

/** 実際のシェルに貼ったときに、道具が受け取る引数。 */
function argumentsOf(command: string): string[] {
    const script = `book_merge() { printf '%s\\0' "$@"; }\n${command}`;
    return execFileSync("sh", ["-c", script], { encoding: "utf8" }).split("\0").slice(0, -1);
}

const commandFor = (name: string, withAdded = true) => {
    const { added, merged } = outputNames({ id: "a", name, format: "db" });
    return mergeCommand({ base: name, added: withAdded ? added : null, merged });
};

describe("mergeCommand", () => {
    it("ふつうの名前は、引用符を付けずに読みやすく書く", () => {
        expect(commandFor("user_book1.db")).toBe(
            "book_merge --base user_book1.db --add user_book1-added.db --out user_book1-merged.db",
        );
    });

    it("足した手が無ければ、評価値を伝え直すだけのコマンドにする", () => {
        expect(commandFor("user_book1.db", false)).toBe(
            "book_merge --base user_book1.db --out user_book1-merged.db",
        );
    });

    it.each([
        "私の 定跡.db",
        'it\'s a "book".db',
        "$(touch x) `id` !! \\ * ~.db",
        "~book;&|<>#.db",
        "=ls.db",
        "定跡　（二）.db",
    ])("%s を 1 つの引数として渡す", (name) => {
        const { added, merged } = outputNames({ id: "a", name, format: "db" });
        const paths = ["--base", name, "--add", added, "--out", merged];
        expect(argumentsOf(commandFor(name))).toEqual(paths);
    });

    it("- で始まる名前を、オプションと読ませない", () => {
        expect(argumentsOf(commandFor("-my book.db"))).toEqual([
            "--base",
            "./-my book.db",
            "--add",
            "./-my book-added.db",
            "--out",
            "./-my book-merged.db",
        ]);
    });
});

it("ダウンロードで替えられる文字は、保存する名前で先に替えておく", () => {
    const { added } = outputNames({ id: "a", name: 'it\'s "a" * b.db', format: "db" });
    expect(added).toBe("it's _a_ _ b-added.db");
});

it("切り出した定跡の名前に、起点の手数と手を入れる", () => {
    const book = { id: "a", name: "本.ybb", format: "ybb" } as const;
    expect(cutName(book, 0, "")).toBe("本 0手目から.ybb");
    expect(cutName(book, 12, "3二金")).toBe("本 12手目3二金から.ybb");
});
