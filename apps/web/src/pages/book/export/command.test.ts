import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { SAMPLE_ID, sampleLine } from "../sample";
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
    it("引用符は、要る名前にだけ付ける", () => {
        expect(commandFor("user_book1.db")).toBe(
            'book_merge --base user_book1.db --add "足した手だけ user_book1.db" --out user_book1-merged.db',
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
            "足した手だけ -my book.db",
            "--out",
            "./-my book-merged.db",
        ]);
    });
});

it("ダウンロードで替えられる文字は、保存する名前で先に替えておく", () => {
    const { added } = outputNames({ id: "a", name: 'it\'s "a" * b.db', format: "db" });
    expect(added).toBe("足した手だけ it's _a_ _ b.db");
});

it("付属の定跡のファイルの名前は、利用者の持っている名前ではないので使わない", () => {
    const names = outputNames({ id: SAMPLE_ID, name: "sample.ybb.gz", format: "ybb" });
    expect([names.added, names.exported]).toEqual([
        "足した手だけ 付属の定跡.db",
        "足した手入り 付属の定跡.ybb",
    ]);
});

it("書き出した定跡は、続けて書き出しても、名前の頭で見分けられる", () => {
    const names = ["角換わり 12手目3二金から.ybb"];
    for (const _ of [1, 2, 3]) {
        const name = names.at(-1) ?? "";
        names.push(outputNames({ id: "a", name, format: "ybb" }).exported);
    }
    expect(names.slice(1)).toEqual([
        "足した手入り 角換わり 12手目3二金から.ybb",
        "足した手入り2 角換わり 12手目3二金から.ybb",
        "足した手入り3 角換わり 12手目3二金から.ybb",
    ]);
});

it("切り出した定跡の名前は、元の名前の後に起点の手数と手を付ける", () => {
    const book = { id: "a", name: "本.ybb", format: "ybb" } as const;
    const line = (moves: string[]) => ({ start: HIRATE, startPly: 0, moves });
    expect(cutName(book, line([]), "")).toBe("本 開始局面から.ybb");
    expect(cutName(book, line(["2g2f", "8c8d"]), "8四歩")).toBe("本 2手目8四歩から.ybb");
});

it("切り出した定跡からまた切り出しても、起点を 1 つだけ書く", () => {
    const line = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] };
    const cut = (name: string) => cutName({ id: "a", name, format: "ybb" }, line, "8四歩");
    expect(cut("角換わり 12手目3二金から.ybb")).toBe("角換わり 2手目8四歩から.ybb");
    expect(cut("足した手入り 角換わり 12手目3二金から.ybb")).toBe(
        "足した手入り 角換わり 2手目8四歩から.ybb",
    );
    expect(cut("本 開始局面から.ybb")).toBe("本 2手目8四歩から.ybb");
});

it("見本の戦型から切り出したら、その名前を付ける", () => {
    const sample = { id: SAMPLE_ID, name: "sample.ybb.gz", format: "ybb" } as const;
    expect(cutName(sample, sampleLine("kakugawari"), "3二金")).toBe("角換わり 12手目3二金から.ybb");
});
