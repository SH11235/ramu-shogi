import { positionToBookKey, STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { readPosition, readRecord } from "./record";

const hirate = STUDY_HIRATE_SFEN.split(" ").slice(0, 3).join(" ");
const YAGURA = ["7g7f", "8c8d", "7i6h", "3c3d", "6h7g", "7a6b", "5g5f", "5c5d"];
const yagura = { start: hirate, startPly: 0, moves: YAGURA };

const KIF = `#KIF version=2.0 encoding=UTF-8
開始日時：2026/12/01 10:00:00
手合割：平手
先手：山田
後手：鈴木
手数----指手---------消費時間--
   1 ７六歩(77)   ( 0:01/00:00:01)
   2 ８四歩(83)   ( 0:02/00:00:02)
*角道を開ける前に飛車先
   3 ６八銀(79)   ( 0:01/00:00:02)
   4 ３四歩(33)   ( 1:01/00:01:03)
   5 ７七銀(68)   ( 0:01/00:00:03)
   6 ６二銀(71)   ( 0:01/00:01:04)+
   7 ５六歩(57)   ( 0:01/00:00:04)
   8 ５四歩(53)   ( 0:01/00:01:05)`;

describe("止めた手", () => {
    const cut = (text: string) => readRecord(text)?.cut?.usi;

    it("二歩・動けない所への手・成った手の名前を残す", () => {
        expect(cut(`${KIF}\n   9 １五歩打`)).toBe("P*1e");
        expect(cut(`${KIF}\n   9 １五歩(17)`)).toBe("1g1e");
        expect(cut(`${KIF}\n   9 同　歩成(56)`)).toBe("5f5d+");
        expect(cut("+7776FU\n-3334FU\n+8855UM")).toBe("8h5e+");
        expect(cut("+7776FU\n-3334FU\n+0022FU")).toBe("P*2b");
        expect(cut("startpos moves 7g7f 3c3d P*2b 8c8d")).toBe("P*2b");
    });

    it("動かした駒が書かれていなければ、盤と持ち駒から決め、決まらなければ残さない", () => {
        expect(cut("▲７六歩 △３四歩 ▲５五角 △５五飛")).toBe("8b5e");
        expect(cut("▲７六歩 △３四歩 ▲２二角成 △同銀 ▲５一角 ")).toBe("B*5a");
        expect(cut("▲７六歩 △３四歩 ▲５五金")).toBeNull();
        expect(cut("▲７六歩 △３四歩 ▲２?歩 △３二金")).toBeNull();
        expect(cut("startpos moves 7g7f 7g7x")).toBeNull();
    });
});

describe("KIF", () => {
    it("消費時間・コメント・対局者名つきの棋譜を読む", () => {
        const text = `${KIF}\n   9 投了\nまで8手で後手の勝ち\n`;
        expect(readRecord(text)).toEqual({ line: yagura, names: ["山田", "鈴木"], cut: null });
    });

    it("手番しか書いていない名前は、名前が無いものとして読む", () => {
        const named = (sente: string, gote: string) =>
            readRecord(KIF.replace("山田", sente).replace("鈴木", gote))?.names;
        expect(named("先手", "後手")).toBeNull();
        expect(named("山田", "後手")).toEqual(["山田", ""]);
    });

    it("CRLF・行の前後の空白・見えない字があっても同じに読む", () => {
        const text = `﻿${KIF.replaceAll("\n", "  \r\n  ")}`;
        expect(readRecord(text)?.line).toEqual(yagura);
    });

    it("変化は捨てて本譜だけを読む", () => {
        const text = `${KIF}\n\n変化：6手\n   6 ４二玉(51)\n   7 ２六歩(27)`;
        expect(readRecord(text)).toMatchObject({ line: yagura, cut: null });
    });

    it("いくつも並んだ棋譜は最初の 1 つだけを読む", () => {
        const second = "   1 ２六歩(27)\n   2 ３四歩(33)";
        expect(readRecord(`${KIF}\n${KIF}`)).toMatchObject({ line: yagura, cut: null });
        expect(readRecord(`${KIF}\n${second}`)).toMatchObject({ line: yagura, cut: null });
    });

    it("読めない手・指せない手・抜けた手の手前で止める", () => {
        const until = (line: string) => readRecord(`${KIF}\n${line}`);
        for (const line of ["   9 ２六？(27)", "   9 １五歩(17)", "  10 ２六歩(27)", "   9 パス"]) {
            expect(until(line)).toMatchObject({ line: yagura, cut: expect.anything() });
        }
    });

    it.each([
        ["読めない字", "   9 ２六？(27)   ( 0:01/00:00:01)", "2六?(27)"],
        ["駒の無い升から動かす手", "   9 ２五歩(26)", "2五歩(26)"],
        ["手の抜けた所", "  10 ２六歩(27)", ""],
        ["USI の書き損じ", null, "2g2x"],
    ])("%sで止めたら、書かれていた字を残す", (_, line, written) => {
        const text = line === null ? "startpos moves 7g7f 3c3d 2g2x" : `${KIF}\n${line}`;
        expect(readRecord(text)?.cut).toEqual({ usi: null, written });
    });

    it.each([
        ["途中の手", "   9 ７?歩(27)\n  10 ３二金(41)"],
        ["最後の手", "   9 ���\n  10 投了\nまで9手で先手の勝ち"],
    ])(
        "手に見えないほど化けた%sも、後ろに次の手数が続けば、その手前で止めたことにする",
        (_, rest) => {
            expect(readRecord(`${KIF}\n${rest}`)).toMatchObject({
                line: yagura,
                cut: expect.anything(),
            });
        },
    );

    it.each([
        "中断",
        "封じ手",
        "反則勝ち\nまで8手で後手の勝ち\n\n変化：9手\n   9 ２六歩(27)\n  10 ３二金(41)",
        "中断\n   1 ２六歩(27)\n   2 ３四歩(33)",
    ])("終局の言葉は決めず、手が続かなければ終わりまで読めたとみなす: %j", (end) => {
        expect(readRecord(`${KIF}\n   9 ${end}`)).toMatchObject({ line: yagura, cut: null });
    });

    it("「同」・成り・打つ手を読む", () => {
        const text = `手合割：平手
1 ７六歩(77)
2 ３四歩(33)
3 ２二角成(88)
4 同　銀(31)
5 ４五角打
6 ３三角打`;
        expect(readRecord(text)?.line.moves).toEqual([
            "7g7f",
            "3c3d",
            "8h2b+",
            "3a2b",
            "B*4e",
            "B*3c",
        ]);
    });

    it("駒落ちは上手から 1 手目を数える", () => {
        const text = `手合割：六枚落ち
下手：山田
上手：鈴木
   1 ４二玉(51)
   2 ７六歩(77)`;
        expect(readRecord(text)).toEqual({
            line: {
                start: "2sgkgs2/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -",
                startPly: 0,
                moves: ["5a4b", "7g7f"],
            },
            names: ["山田", "鈴木"],
            cut: null,
        });
        expect(readRecord(text.replace("六枚落ち", "香落ち"))?.line.start).toBe(
            "lnsgkgsn1/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -",
        );
        expect(readRecord(text.replace("六枚落ち", "二枚落ち"))?.line.start).toBe(
            "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -",
        );
    });

    it("落とす駒の分からない手合割を、平手として読まない", () => {
        expect(readRecord("手合割：その他\n   1 ７六歩(77)")).toBeNull();
    });
});

const DIAGRAM = `後手の持駒：角　
  ９ ８ ７ ６ ５ ４ ３ ２ １
+---------------------------+
|v香v桂v銀v金v玉v金 ・v桂v香|一
| ・v飛 ・ ・ ・ ・ ・v銀 ・|二
|v歩v歩v歩v歩v歩v歩 ・v歩v歩|三
| ・ ・ ・ ・ ・ ・v歩 ・ ・|四
| ・ ・ ・ ・ ・ ・ ・ ・ ・|五
| ・ ・ 歩 ・ ・ ・ ・ ・ ・|六
| 歩 歩 ・ 歩 歩 歩 歩 歩 歩|七
| ・ ・ ・ ・ ・ ・ ・ 飛 ・|八
| 香 桂 銀 金 玉 金 銀 桂 香|九
+---------------------------+
先手の持駒：角　
手数＝4  △２二銀  まで`;
const diagram = "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b Bb";

describe("局面図と途中図", () => {
    it("局面図だけなら、手の無い 1 局面として読む", () => {
        expect(readRecord(DIAGRAM)).toEqual({
            line: { start: diagram, startPly: 4, moves: [] },
            names: null,
            cut: null,
        });
    });

    it("途中図からの棋譜は、図の手数から数える", () => {
        const from = (first: number) => `${DIAGRAM}\n${first} ７八銀(79)\n${first + 1} ３三銀(22)`;
        const expected = { start: diagram, startPly: 4, moves: ["7i7h", "2b3c"] };
        expect(readRecord(from(5))?.line).toEqual(expected);
        expect(readRecord(from(1))?.line).toEqual(expected);
    });
});

describe("KI2", () => {
    const KI2 = `先手：山田
後手：鈴木

▲７六歩    △８四歩    ▲６八銀    △３四歩    ▲７七銀    △６二銀
▲５六歩    △５四歩
まで8手で後手の勝ち

変化：7手
▲２六歩`;

    it("移動元の無い書き方を読み、変化を捨てる", () => {
        expect(readRecord(KI2)).toEqual({ line: yagura, names: ["山田", "鈴木"], cut: null });
    });

    it("☗☖・半角の数字・文の中に書かれた手も読む", () => {
        const text = "初手から ☗7六歩☖8四歩 ☗6八銀 ☖3四歩、☗7七銀☖6二銀☗5六歩☖5四歩で矢倉模様";
        expect(readRecord(text)?.line).toEqual(yagura);
        expect(readRecord("７六歩 ８四歩 ６八銀")?.line.moves).toEqual(YAGURA.slice(0, 3));
    });

    it("「同」と、右・左・直などで駒が決まる手を読む", () => {
        const text =
            "▲２六歩 △８四歩 ▲２五歩 △８五歩 ▲７八金 △３二金 ▲２四歩 △同歩 ▲同飛 △８六歩 ▲同　歩 △同飛 ▲５八玉 △６二銀 ▲３八銀 △５二玉 ▲４八銀直";
        const read = readRecord(text);
        expect(read?.line.moves.slice(6, 12)).toEqual([
            "2e2d",
            "2c2d",
            "2h2d",
            "8e8f",
            "8g8f",
            "8b8f",
        ]);
        expect(read).toMatchObject({ cut: expect.anything() });
        expect(read?.line.moves).toHaveLength(16);
    });

    it("化けた手の後に手が続けば、その手前で止める", () => {
        const until = (rest: string) => readRecord(`${KI2.split("\nまで")[0]}\n${rest}`);
        expect(until("▲２?歩 △３二金")).toMatchObject({ line: yagura, cut: expect.anything() });
        expect(until("▲２?歩\n△３二金")).toMatchObject({ line: yagura, cut: expect.anything() });
        expect(until("▲投了")).toMatchObject({ line: yagura, cut: null });
    });

    it("手番の印が合わない手の手前で止める", () => {
        expect(readRecord("▲７六歩 △３四歩 △８四歩")).toMatchObject({
            line: { moves: ["7g7f", "3c3d"] },
            cut: expect.anything(),
        });
        expect(readRecord("△３四歩 ▲７六歩")).toBeNull();
    });
});

describe("CSA", () => {
    const CSA = `V2.2
N+山田
N-鈴木
PI
+
+7776FU
T12
-8384FU,T3
+7968GI
-3334FU
+6877GI
-7162GI
+5756FU
-5354FU`;

    it("対局者名・消費時間つきの棋譜を読む", () => {
        expect(readRecord(`${CSA}\n%TORYO\n`)).toEqual({
            line: yagura,
            names: ["山田", "鈴木"],
            cut: null,
        });
    });

    it("指せない手の手前で止める", () => {
        expect(readRecord(`${CSA}\n+9999FU\n-3435FU`)).toMatchObject({
            line: yagura,
            cut: expect.anything(),
        });
        expect(readRecord("V2.2\nPI\n+\n+7776FU,-8384FU,+7979GI")).toMatchObject({
            line: { moves: ["7g7f", "8c8d"] },
            cut: expect.anything(),
        });
    });

    it("いくつも並んだ棋譜は最初の 1 つだけを読む", () => {
        expect(readRecord(`${CSA}\n%TORYO\n/\n${CSA}`)).toMatchObject({ line: yagura, cut: null });
    });

    it("局面だけの記述を 1 局面として読む", () => {
        expect(readRecord("PI82HI22KA\n-")?.line).toEqual({
            start: "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -",
            startPly: 1,
            moves: [],
        });
        expect(readRecord("V2.2\nN+山田")).toBeNull();
    });
});

describe("USI の手順と SFEN", () => {
    const usi = YAGURA.join(" ");

    it("position・startpos・moves があってもなくても読む", () => {
        for (const text of [
            `position startpos moves ${usi}`,
            `startpos moves\n${YAGURA.join("\n")}\n`,
            `  ${usi}  `,
            `position sfen ${STUDY_HIRATE_SFEN} moves ${usi}`,
            `先手の定跡: "${usi}" です`,
            `position startpos moves ${usi}\nposition startpos moves 2g2f`,
        ]) {
            expect(readRecord(text)).toEqual({ line: yagura, names: null, cut: null });
        }
    });

    it("読めない手・指せない手の手前で止める", () => {
        for (const next of ["7g7f", "7g7x"]) {
            expect(readRecord(`startpos moves ${usi} ${next} 8d8e`)).toMatchObject({
                line: yagura,
                cut: expect.anything(),
            });
        }
        expect(readRecord("startpos moves 7g7e")).toBeNull();
    });

    it("SFEN の局面を、手番に合う手数で読む", () => {
        const board = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL";
        const read = (text: string) => readRecord(text)?.line;
        expect(read(`${board} w - 2`)).toEqual({ start: `${board} w -`, startPly: 1, moves: [] });
        expect(read(`局面 sfen ${board} w - の形`)).toMatchObject({ startPly: 1 });
        expect(read(`${board} w - 24`)).toMatchObject({ startPly: 23 });
        expect(read(`${board} w - 25`)).toMatchObject({ startPly: 25 });
        expect(read("startpos")).toEqual({ start: hirate, startPly: 0, moves: [] });
    });

    it("大きすぎる手数は、書いていなかったことにする", () => {
        const read = (ply: string) =>
            readRecord(`${hirate.replace("w", "b")} ${ply}`)?.line.startPly;
        expect(read("10001")).toBe(10_000);
        expect(read("10003")).toBe(0);
        expect(read("9".repeat(30))).toBe(0);
    });

    it("長い英数字の並びに当てはめようとして固まらない", () => {
        const from = performance.now();
        expect(readRecord("1".repeat(200_000))).toBeNull();
        expect(readRecord(`${"p1".repeat(100_000)}/ b - 1`)).toBeNull();
        expect(performance.now() - from).toBeLessThan(2000);
    });

    it("全角の字でも読む", () => {
        const wide = (text: string) =>
            text.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
        expect(readRecord(wide(`startpos moves ${usi}`))?.line).toEqual(yagura);
    });

    it("局面として成り立たないものを読まない", () => {
        for (const sfen of [
            "4k4/9/9/9/9/9/9/9/9 b - 1",
            "4k4/9/9/9/9/9/9/9/3KK4 b - 1",
            "4k4/9/9/9/9/9/9/4R4/4K4 b - 1",
            "4k4/9/9/9/9/9/9/9/4K4 b 3R 1",
        ]) {
            expect(readRecord(sfen)).toBeNull();
        }
        expect(readRecord("4k4/9/9/9/9/9/9/9/4K4 b - 1")).not.toBeNull();
    });
});

it("棋譜でも局面でもない文を読まない", () => {
    for (const text of ["", "  \n", "明日は 7 時に集合", "https://example.com/", "▲先手 △後手"]) {
        expect(readRecord(text)).toBeNull();
    }
});

describe("盤に並べる局面", () => {
    const read = (text: string) => {
        const given = readPosition(text);
        return given && positionToBookKey(given.position);
    };
    const OPENED = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -";

    it("SFEN と局面図はその局面、手順と棋譜は最後の局面として読む", () => {
        expect(read(`${OPENED} 2`)).toBe(OPENED);
        expect(read(DIAGRAM)).toBe(diagram);
        expect(read("position startpos moves 7g7f")).toBe(OPENED);
        expect(read(KIF)).toBe(read(`startpos moves ${YAGURA.join(" ")}`));
    });

    it("玉の無い局面も、SFEN の盤の部分だけでも読む", () => {
        const half = "9/9/9/9/9/9/PPPPPPPPP/1B5R1/LNSG1GSNL";
        expect(read(`${half} b - 1`)).toBe(`${half} b -`);
        for (const text of [
            half,
            `sfen ${half}`,
            `${half} w`,
            `${half} b -`,
            `この局面 ${half} です`,
            `"${half}"`,
            `${half}\nmemo`,
        ]) {
            expect(read(text)).toBe(`${half} b -`);
        }
        const kingless = DIAGRAM.replace("v玉", " ・").replace(" 玉", " ・");
        expect(read(kingless)).toBe(
            "lnsg1g1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSG1GSNL b Bb",
        );
    });

    it("盤に収まらないもの、駒の多すぎるもの、1 手も指せない手順は読まない", () => {
        for (const text of [
            "",
            "今日の天気",
            "https://a/b/c/d/e/f/g/h/i",
            "9/9/9/9/9/9/9/9/8 b - 1",
            "k8/k8/9/9/9/9/9/9/9 b - 1",
            "RRR6/9/9/9/9/9/9/9/9 b - 1",
            "startpos moves 7g7e",
            `${OPENED} 2 moves 3c3e`,
            "4k4/9/9/9/9/9/9/4R4/4K4 b 2R 1",
            "9/9/9/9/9/9/9/9/9/4K4",
            "9/9/9/9/9/9/9/9/9 b ? 1",
            "9/9/9/9/9/9/9/9/9\tb ? 1",
            "9/9/9/9/9/9/9/9/9 x 3R 1",
            "4k4/9/9/9/9/9/9/9/9/4K4 b - 1",
        ]) {
            expect(readPosition(text)).toBeNull();
        }
    });

    it("途中の手を読めなければ、その手前の局面と、そこまでの棋譜を返す", () => {
        const cut = readPosition("startpos moves 7g7f 3c3e 2g2f");
        expect(cut && positionToBookKey(cut.position)).toBe(OPENED);
        expect(cut?.stopped).toMatchObject({ line: { moves: ["7g7f"] }, cut: { usi: "3c3e" } });
        expect(readPosition(`${OPENED} 2 moves 3c3d 2g2e`)?.stopped).toMatchObject({
            line: { startPly: 1, moves: ["3c3d"] },
            cut: { usi: "2g2e" },
        });
        expect(readPosition("startpos moves 7g7f")?.stopped).toBeNull();
    });
});
