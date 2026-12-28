import { expect, it, vi } from "vitest";
import * as cnn from "./cnn";
import { parseModel } from "./cnn";
import { rereadWood, reviewGold, reviewWars } from "./gold";
import { goldGlyph } from "./goldGlyph";
import { darkLetter, hasBrownInk } from "./ink";
import { hasEffect } from "./notice";
import type { SquareReading } from "./types";
import weights from "./wood.bin?url&inline";

const model = parseModel(await (await fetch(weights)).arrayBuffer());
function sample(gold: number, silver: number, anchors = 1) {
    const cells = new Float32Array(81 * 3072);
    const prob = new Float32Array(81 * 29);
    const template = atob(goldGlyph);
    for (let i = 0; i < 81; i++) {
        const j = i * 29;
        if (i > anchors) prob[j + 28] = 1;
        else {
            prob[j + 4] = i ? 0.99 : gold;
            prob[j + 11] = i ? 0.01 : silver;
        }
        for (const [c, value] of [0.98, 0.71, 0.29].entries()) {
            const offset = i * 3072 + c * 1024;
            cells.fill(value, offset, offset + 1024);
            if (i <= anchors)
                for (let t = 0; t < 288; t++) {
                    const ink = (template.charCodeAt(t >> 1) >> ((t & 1) * 4)) & 15;
                    cells[offset + (7 + (t >> 4)) * 32 + 8 + (t & 15)] *= 1 - ink / 15;
                }
        }
    }
    return { cells, prob };
}
function board(anchors = 1, piece = "+S"): SquareReading[] {
    return Array.from({ length: 81 }, (_, i) => ({
        piece: i === 0 ? piece : i <= anchors ? "G" : "",
        choices: i === 0 ? [piece, piece === "G" ? "+S" : "G"] : ["G"],
        doubtful: i === 0,
    }));
}
it("成銀95%以上・競合・5枚目の金・無印の成銀を保護する", () => {
    for (const [gold, anchors, conflict, marked] of [
        [0.03, 1, 0, 1],
        [0.05, 1, 0, 1],
        [0.2, 1, 1, 1],
        [0.2, 4, 0, 1],
        [0.2, 1, 0, 0],
    ]) {
        const { cells, prob } = sample(gold, 1 - gold, anchors);
        const before = board(anchors);
        before[0].doubtful = !!marked;
        expect(
            rereadWood(before, cells, prob, model, conflict ? new Map([[0, "+S"]]) : new Map()),
        ).toEqual(before);
    }
});
it("成銀同士を根拠にしない", () => {
    const { cells, prob } = sample(0.2, 0.8);
    const before = board();
    before[1] = { ...before[0] };
    expect(rereadWood(before, cells, prob, model, new Map())).toEqual(before);
});
it("駒が変わったら確認印を残し、既に金なら確認印を外せる", () => {
    const { cells, prob } = sample(0.4, 0.6);
    const before = board();
    const result = rereadWood(before, cells, prob, model, new Map());
    expect(result[0]).toEqual({ piece: "G", doubtful: true, choices: ["G", "+S"] });
    expect(before[0].piece).toBe("+S");
    expect(rereadWood(board(1, "G"), cells, prob, model, new Map())[0].doubtful).toBe(false);
});
it("追加CNNが支持しなくても、先に確定した金を成銀に戻さない", () => {
    const { cells, prob } = sample(0.2, 0.8);
    const reject = model.slice();
    const last = model[model.length - 1];
    const bias = new Float32Array(29);
    bias[11] = 20;
    bias[25] = 20;
    reject[reject.length - 1] = { ...last, w: new Float32Array(last.w.length), bias };
    const before = board(1, "G");
    expect(rereadWood(before, cells, prob, reject, new Map())).toEqual(before);
});
it("直前の字形訂正の印は残し、印付きの金を成銀の変更根拠にしない", () => {
    const { cells, prob } = sample(0.4, 0.6);
    const changed = board(1, "G");
    expect(rereadWood(changed, cells, prob, model, new Map(), board())[0].doubtful).toBe(true);
    const uncertain = board();
    uncertain[1].doubtful = true;
    expect(rereadWood(uncertain, cells, prob, model, new Map())[0].piece).toBe("+S");
});

// 同一の字形を墨色・赤で描く。画像から切り出した駒は使用しない。
function coloredSample(red = false) {
    const { cells, prob } = sample(0.3, 0.7);
    for (let i = 0; i < 81; i++) {
        for (let p = 0; p < 1024; p++) {
            const j = i * 3072 + p;
            const a =
                i < 2
                    ? 1 - cells[j] / 0.98
                    : p % 32 >= 13 && p % 32 <= 18 && p >= 400 && p < 500
                      ? 1
                      : 0;
            cells[j] = 0.91 * (1 - a) + (red && i === 0 ? 0.38 : 0.2) * a;
            cells[j + 1024] = 0.68 * (1 - a) + 0.16 * a;
            cells[j + 2048] = 0.35 * (1 - a) + 0.09 * a;
        }
    }
    return { cells, prob };
}

it("木目盤で字形が同じでも赤い成銀は金にしない", () => {
    const { cells, prob } = coloredSample(true);
    expect(hasBrownInk(cells)).toBe(true);
    expect(darkLetter(cells, 0)).toBe(false);
    expect(darkLetter(cells, 1)).toBe(true);
    expect(reviewGold(board(), cells, prob, new Map())[0].piece).toBe("+S");
    const redAsGold = board(1, "G");
    const other = prob.slice();
    other[4] = 0.65;
    other[11] = 0.35;
    expect(reviewGold(redAsGold, cells, other, new Map())[0].doubtful).toBe(true);
    const s = board();
    expect(rereadWood(s, cells, prob, model, new Map())).toEqual(s);
    expect(hasBrownInk(sample(0.3, 0.7).cells)).toBe(false);
});
it("黒い金を再確認し、成銀から読み替える場合は元の駒と印を残す", () => {
    const { cells, prob } = coloredSample();
    const s = board();
    s[0].doubtful = false;
    expect(rereadWood(s, cells, prob, model, new Map())[0]).toEqual({
        piece: "G",
        doubtful: true,
        choices: ["G", "+S"],
    });
    expect(rereadWood(board(1, "G"), cells, prob, model, new Map())[0].doubtful).toBe(false);
    expect(rereadWood(s, cells, prob, model, new Map([[0, "+S"]]))).toEqual(s);
    prob[4] = 0.05;
    prob[11] = 0.95;
    expect(rereadWood(s, cells, prob, model, new Map())).toEqual(s);
});
it("墨色でも字形照合で訂正した金を別の成銀の変更根拠にしない", () => {
    const { cells, prob } = coloredSample();
    const s = board(),
        before = board();
    before[1] = { ...s[0] };
    expect(rereadWood(s, cells, prob, model, new Map(), before)[0].piece).toBe("+S");
});
it("片方の向きだけが金を強く支持する場合に印を消さない", () => {
    const { cells, prob } = coloredSample();
    const net = model.slice(),
        layer = model[model.length - 1];
    const bias = new Float32Array(29);
    bias[4] = 15;
    net[net.length - 1] = { ...layer, bias, w: new Float32Array(layer.w.length) };
    expect(rereadWood(board(1, "G"), cells, prob, net, new Map())[0].doubtful).toBe(true);
});

it("金と成銀の再学習CNNは正逆両方の支持と文字色の一致を要求する", () => {
    const mock = vi.spyOn(cnn, "infer");
    try {
        const { cells, prob } = coloredSample();
        const check = (
            s: SquareReading[],
            input: Float32Array,
            net: typeof model,
            conflicts: Map<number, string>,
        ) => reviewWars(s, prob, s, input, net, conflicts);
        const prev = board();
        const corrected = rereadWood(prev, cells, prob, model, new Map());
        expect(corrected[0].piece).toBe("G");
        const current = board(1, "G");
        const prediction = new Float32Array(58);
        mock.mockReturnValue(prediction);
        prediction[4] = 0.999;
        prediction[29 + 18] = 0.97;
        expect(check(current, cells, model, new Map())[0].doubtful).toBe(true);
        prediction[29 + 18] = 0.99;
        expect(reviewWars(corrected, prob, prev, cells, model, new Map())[0].doubtful).toBe(true);
        prediction[29 + 18] = 0.999;
        expect(reviewWars(corrected, prob, prev, cells, model, new Map())[0].doubtful).toBe(false);
        prob[11] = 0.95;
        prob[4] = 0.05;
        expect(check(prev, cells, model, new Map())).toEqual(prev);
        prob[11] = 0.7;
        prob[4] = 0.3;
        expect(check(board(4), cells, model, new Map())).toEqual(board(4));
        expect(check(current, cells, model, new Map())[0].doubtful).toBe(false);
        expect(check(current, cells, model, new Map([[0, "G"]]))).toEqual(current);
        expect(check(current, coloredSample(true).cells, model, new Map())).toEqual(current);
        expect(check(board(), cells, model, new Map())[0]).toEqual({
            piece: "G",
            choices: ["G", "+S"],
            doubtful: true,
        });
        const red = coloredSample(true).cells;
        prediction.fill(0);
        prediction[11] = prediction[29 + 25] = 0.999;
        expect(check(current, red, model, new Map())[0]).toEqual({
            piece: "+S",
            choices: ["+S", "G"],
            doubtful: true,
        });
        expect(check(board(), red, model, new Map())[0].doubtful).toBe(false);
        const stable = board(1, "G");
        stable[0].doubtful = false;
        expect(check(stable, red, model, new Map())).toEqual(stable);
    } finally {
        mock.mockRestore();
    }
});

it("金と成銀の相互誤読は同じ側の相手が一意で正逆の両方が支持する場合だけ二升とも印付きで直す", () => {
    const { cells, prob } = coloredSample(true);
    const s = board(1, "G");
    s[1] = { piece: "+S", choices: ["+S", "G"], doubtful: false };
    for (const i of [2, 3, 4]) s[i] = { piece: "S", choices: ["S"], doubtful: false };
    prob[33] = 0.08;
    prob[40] = 0.92;
    const mock = vi.spyOn(cnn, "infer");
    const red = new Float32Array(58),
        black = new Float32Array(58);
    red[11] = red[54] = black[4] = black[47] = 0.9999;
    const check = (allow = true, conflicts = new Map<number, string>()) => {
        mock.mockReset().mockReturnValueOnce(red).mockReturnValueOnce(black);
        return reviewWars(s, prob, s, cells, model, conflicts, allow);
    };
    try {
        expect(check().slice(0, 2)).toEqual([
            { piece: "+S", choices: ["+S", "G"], doubtful: true },
            { piece: "G", choices: ["G", "+S"], doubtful: true },
        ]);
        expect(check(false)).toEqual(s);
        expect(check(true, new Map([[1, "G"]]))).toEqual(s);
        prob[40] = 0.95;
        expect(check()).toEqual(s);
        prob[40] = 0.92;
        black[47] = 0.99;
        expect(check()).toEqual(s);
        black[47] = 0.9999;
        s[2] = { ...s[1] };
        cells.copyWithin(6144, 3072, 6144);
        prob.copyWithin(58, 29, 58);
        expect(check()).toEqual(s);
    } finally {
        mock.mockRestore();
    }
});

it("木目盤中央の複数の升に広がる演出だけを検出する", () => {
    const { cells } = coloredSample();
    expect(hasEffect(cells)).toBe(false);
    const paint = (i: number) => cells.fill(0.7, i * 3072 + 2048, i * 3072 + 3072);
    paint(40);
    expect(hasEffect(cells)).toBe(false);
    for (const i of [30, 31, 39]) paint(i);
    expect(hasEffect(cells)).toBe(true);
    for (let i = 0; i < 81; i++) paint(i);
    expect(hasEffect(cells)).toBe(false);
});

it.each([
    ["+L", 9],
    ["+N", 10],
    ["+l", 23],
    ["+n", 24],
] as const)("赤い%sは同じ向きの成駒候補と正逆の支持があるときだけ見直す", (piece, k) => {
    const { cells, prob } = coloredSample(true);
    const current = board(1, k > 14 ? "+s" : "+S");
    const original = current[0].piece;
    current[0].choices = [original, piece];
    const offset = k > 14 ? 14 : 0;
    prob.fill(0, 0, 29);
    prob[offset + 11] = 0.55;
    prob[k] = 0.35;
    const mock = vi.spyOn(cnn, "infer");
    try {
        const prediction = new Float32Array(58);
        mock.mockReturnValue(prediction);
        const reverse = 29 + ((k + 14) % 28);
        prediction[k] = 0.999;
        prediction[reverse] = 0.97;
        const check = (s = current, allowed = true) =>
            reviewWars(s, prob, s, cells, model, new Map(), allowed);
        expect(check()).toEqual(current);
        prediction[reverse] = 0.999;
        expect(check()[0]).toEqual({ piece, choices: [piece, original], doubtful: true });
        expect(check(current, false)).toEqual(current);
        expect(reviewWars(current, prob, current, coloredSample().cells, model, new Map())).toEqual(
            current,
        );
        const right = board(1, piece);
        right[0].choices = [piece, original];
        expect(check(right)[0].doubtful).toBe(false);
        expect(check(right, false)).toEqual(right);
        current[0].choices = [original];
        expect(check()).toEqual(current);
    } finally {
        mock.mockRestore();
    }
});

it.each(["L", "+P"])("%sと成香に確率が割れたとき、赤い成香だけを候補内で訂正する", (piece) => {
    const { cells, prob } = coloredSample(true);
    const current = board(1, piece);
    current[0].choices = [piece, "+L", "+N"];
    prob.fill(0, 0, 29);
    prob[piece === "L" ? 1 : 8] = 0.5;
    prob[9] = 0.4;
    // 先手の生香が置ける二段目で試す。
    current[9] = current[0];
    current[0] = { piece: "", choices: [""], doubtful: false };
    cells.copyWithin(9 * 3072, 0, 3072);
    const black = coloredSample().cells;
    black.copyWithin(9 * 3072, 0, 3072);
    const mock = vi.spyOn(cnn, "infer");
    try {
        const predict = (k: number, red = true, clear = true) => {
            const scores = new Float32Array(58);
            scores[k] = scores[29 + k + 14] = 0.999;
            mock.mockReturnValue(scores);
            prob.copyWithin(9 * 29, 0, 29);
            return reviewWars(current, prob, current, red ? cells : black, model, new Map(), clear);
        };
        expect(predict(9)[9]).toEqual({
            piece: "+L",
            doubtful: true,
            choices: ["+L", piece, "+N"],
        });
        expect(predict(10)).toEqual(current);
        expect(predict(9, false)).toEqual(current);
        expect(predict(9, true, false)).toEqual(current);
        prob[piece === "L" ? 1 : 8] = 0.94;
        prob[9] = 0.01;
        expect(predict(9)).toEqual(current);
        prob[piece === "L" ? 1 : 8] = 0.5;
        prob[9] = 0.12;
        expect(predict(9)).toEqual(current);
        prob[9] = 0.4;
        current[9].choices = [piece, "+N"];
        expect(predict(9)).toEqual(current);
    } finally {
        mock.mockRestore();
    }
});

it("後手の成香は、と金に票が割れても正逆とも一致すれば印を外す", () => {
    const { cells, prob } = coloredSample(true);
    const current = board(1, "+l");
    current[0].choices = ["+l", "+p"];
    prob.fill(0, 0, 29);
    prob[23] = 0.45;
    prob[22] = 0.4;
    const mock = vi.spyOn(cnn, "infer");
    try {
        const scores = new Float32Array(58);
        scores[23] = scores[29 + 9] = 0.999;
        mock.mockReturnValue(scores);
        expect(reviewWars(current, prob, current, cells, model, new Map())[0].doubtful).toBe(false);
        scores[29 + 9] = 0.97;
        expect(reviewWars(current, prob, current, cells, model, new Map())).toEqual(current);
    } finally {
        mock.mockRestore();
    }
});

it.each([0, 14])(
    "成銀と迷う単独4位の成桂を正逆と位置ずらしで照合し印を残す (offset %i)",
    (side) => {
        const { cells, prob } = coloredSample(true);
        const silver = side ? "+s" : "+S",
            knight = side ? "+n" : "+N";
        const current = board(1, silver);
        current[0].choices = [silver, side ? "+l" : "+L", side ? "g" : "G"];
        prob.fill(0, 0, 29);
        prob[side + 11] = 0.48;
        prob[side + 9] = 0.12;
        prob[side + 4] = 0.08;
        prob[side + 10] = 0.06;
        const mock = vi.spyOn(cnn, "infer");
        try {
            let support = 1;
            mock.mockImplementation((_model, _data, count = 81) => {
                const result = new Float32Array(29 * count);
                for (let n = 0; n < count; n++)
                    result[n * 29 + 10 + (n % 2 ? 14 - side : side)] =
                        count === 2 ? 0.9995 : support;
                return result;
            });
            const check = () => reviewWars(current, prob, current, cells, model, new Map());
            expect(check()[0]).toEqual({
                piece: knight,
                choices: [knight, silver, current[0].choices[1]],
                doubtful: true,
            });
            support = 0.98;
            expect(check()).toEqual(current);
            support = 1;
            prob[side + 10] = 0.04;
            expect(check()).toEqual(current);
            prob[side + 10] = 0.06;
            prob[28] = 0.06;
            expect(check()).toEqual(current);
            prob[28] = 0.07;
            expect(check()).toEqual(current);
            prob[28] = 0;
            prob[side + 11] = 0.5;
            expect(check()).toEqual(current);
        } finally {
            mock.mockRestore();
        }
    },
);

it("香と成香が割れた赤字は、位置ずらしで不一致なら保留する", () => {
    const { cells, prob } = coloredSample(true);
    const current = board(1, "+L");
    prob.fill(0, 0, 29);
    prob[1] = 0.2;
    prob[9] = 0.32;
    const mock = vi.spyOn(cnn, "infer");
    try {
        let stable = false;
        mock.mockImplementation((_model, _data, count = 81) => {
            const result = new Float32Array(29 * count);
            for (let n = 0; n < count; n++)
                result[n * 29 + (n % 2 ? 23 : 9)] = count === 2 || stable || n % 2 === 0 ? 1 : 0.8;
            return result;
        });
        const check = () => reviewWars(current, prob, current, cells, model, new Map());
        expect(check()).toEqual(current);
        stable = true;
        expect(check()[0].doubtful).toBe(false);
        const lance = board(1, "L");
        lance[9] = { piece: "L", choices: ["L", "+L", "+P"], doubtful: true };
        lance[0] = { piece: "", choices: [""], doubtful: false };
        cells.copyWithin(9 * 3072, 0, 3072);
        prob.copyWithin(9 * 29, 0, 29);
        expect(reviewWars(lance, prob, lance, cells, model, new Map())[9]).toEqual({
            piece: "+L",
            choices: ["+L", "L", "+P"],
            doubtful: true,
        });
        prob[9] = 0.25;
        expect(check()).toEqual(current);
    } finally {
        mock.mockRestore();
    }
});
