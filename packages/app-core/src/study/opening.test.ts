import { describe, expect, it } from "vitest";
import { positionToSfen } from "../game/position-sfen";
import { classifyStudyOpening } from "./opening";
import { applyStudyMoveWithState } from "./pass";
import { parseStudySfen } from "./sfen";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

function classify(line: string) {
    const moves = line.split(/\s+/).filter(Boolean);
    let position = parseStudySfen(HIRATE);
    const positions: string[] = [];
    for (const move of moves) {
        const applied = applyStudyMoveWithState(position, move);
        expect(applied.ok, move).toBe(true);
        position = applied.next;
        positions.push(positionToSfen(position));
    }
    return classifyStudyOpening(HIRATE, moves, positions);
}

describe("classifyStudyOpening", () => {
    it("角換わり・相掛かり・横歩取りを見分ける", () => {
        expect(classify("7g7f 3c3d 8h2b+ 3a2b")).toEqual(["bishop_exchange"]);
        expect(classify("2g2f 8c8d 2f2e 8d8e 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f")).toEqual([
            "double_wing",
        ]);
        expect(classify("2g2f 8c8d 2f2e 8d8e 2e2d 2c2d 2h2d 3c3d 7g7f 8e8f 8g8f 8b8f")).toEqual([]);
        expect(
            classify("2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 7g7f 3c3d 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f 2d3d"),
        ).toEqual(["side_pawn"]);
        expect(
            classify(
                "2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 7g7f 3c3d 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f 2d3d 2b3c 3d2d",
            ),
        ).toEqual(["side_pawn"]);
    });

    it("角交換の升が初形の升でなくても角換わりにする", () => {
        expect(classify("2g2f 8c8d 2f2e 8d8e 7g7f 4a3b 8h7g 3c3d 7i6h 2b7g+ 6h7g")).toEqual([
            "bishop_exchange",
        ]);
        expect(classify("2g2f 8c8d 2f2e 8d8e 7g7f 4a3b 8h7g 3c3d 7i6h 2b7g 6h7g")).toEqual([
            "bishop_exchange",
        ]);
    });

    it("角交換の後に飛車を振れば振り飛車にする", () => {
        expect(
            classify(
                "2g2f 3c3d 7g7f 9c9d 2f2e 9d9e 6i7h 2b8h+ 7i8h 3a2b 5i6h 2b3c 3i3h 4c4d 6h7i 7c7d 8h7g 8b2b",
            ),
        ).toEqual(["white_ranging"]);
    });

    it("浮き飛車は玉が動いてから振り飛車にする", () => {
        const earlyIshida = "7g7f 3c3d 7f7e 8c8d 2h7h 8d8e 7h7f 4a3b";
        expect(classify(earlyIshida)).not.toContain("black_ranging");
        expect(classify(`${earlyIshida} 5i4h`)).toEqual(["black_ranging"]);
        expect(classify("2g2f 3c3d 7g7f 3d3e 2f2e 8b3b 2e2d 3b3d 2d2c 5a6b")).toEqual([
            "white_ranging",
        ]);
    });

    it("攻めのための遅い飛車の横移動は振り飛車にしない", () => {
        expect(classify("5g5f 3c3d 2h5h 8c8d 5i4h")).toEqual(["black_ranging"]);
        expect(
            classify(
                "2g2f 8c8d 2f2e 8d8e 7g7f 4a3b 8h7g 3c3d 7i6h 9c9d 6i7h 2b3c 3i3h 4c4d 9g9f 3a4b 1g1f 1c1d 4g4f 7a6b 5i6i 7c7d 3h4g 5c5d 3g3f 4b4c 2i3g 6c6d 2h4h",
            ),
        ).not.toContain("black_ranging");
        expect(
            classify(
                "2g2f 8c8d 6i7h 4a3b 7g7f 8d8e 8h7g 3c3d 7i6h 9c9d 3i4h 2b3c 4g4f 1c1d 6g6f 7a6b 4h4g 7c7d 4i5h 5a4a 6h6g 6a5b 1g1f 4c4d 5i6h 3a4b 2h4h",
            ),
        ).not.toContain("black_ranging");
    });

    it("角交換のある将棋は矢倉・相掛かりにしない", () => {
        const yagura = classify(
            "2g2f 8c8d 2f2e 8d8e 6i7h 3c3d 9g9f 2b3c 7g7f 3a4b 8h3c+ 4b3c 7i8h 7c7d 3i4h 4a3b 8h7g 7a7b 3g3f 1c1d 4h3g 7b7c 3g4f 9c9d 6g6f 4c4d 4i5h 7c6d B*5f 6a5b 5i6h 5b4c",
        );
        expect(yagura).toContain("bishop_exchange");
        expect(yagura).not.toContain("yagura");
        const doubleWing = classify(
            "2g2f 8c8d 2f2e 8d8e 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f 7g7f 3c3d 8h2b+ 3a2b",
        );
        expect(doubleWing).toContain("bishop_exchange");
        expect(doubleWing).not.toContain("double_wing");
    });

    it("囲いの形で矢倉・雁木にする", () => {
        expect(
            classify("7g7f 8c8d 6g6f 8d8e 6i7h 1c1d 7i6h 9c9d 6h7g 1d1e 4i5h 9d9e 5h6g 7a6b"),
        ).toEqual(["yagura"]);
        expect(classify("6g6f 8c8d 6i7h 8d8e 7i6h 1c1d 6h6g 9c9d 4i5h 1d1e")).toEqual(["snowroof"]);
    });

    it("32 手より後にそろった囲いは見ない", () => {
        const yagura = "7g7f 8c8d 6g6f 8d8e 6i7h 1c1d 7i6h 9c9d 6h7g 1d1e 4i5h 9d9e 5h6g 7a6b";
        // 玉の往復で手数だけ進める。囲いがそろう手（5h6g）は、前に 18 手で 31 手目、20 手で 33 手目。
        const shuffle = (plies: number) =>
            Array.from({ length: plies / 2 }, (_, i) => (i % 2 ? "5i4h 5a4b" : "4h5i 4b5a"))
                .join(" ")
                .split(" ");
        const prefix = (plies: number) => {
            const moves = ["5i4h", "5a4b", ...shuffle(plies - 2)];
            return moves.join(" ");
        };
        expect(classify(`${prefix(18)} ${yagura}`)).toEqual(["yagura"]);
        expect(classify(`${prefix(20)} ${yagura}`)).toEqual([]);
    });
});
