// 暖色の木目盤でも、黒文字と赤い成駒を区別できる配色に限る。
// 罫線と駒の縁を避け、盤全体の中央画素の色差と暗部の色比を測る。
export function hasBrownInk(cells: Float32Array, perimeterOnly = false) {
    let warmth = 0,
        dark = 0,
        brown = 0;
    for (let offset = 0; offset < cells.length; offset += 3072) {
        const i = offset / 3072;
        if (perimeterOnly && Math.abs((i % 9) - 4) <= 2 && Math.abs(Math.floor(i / 9) - 4) <= 2)
            continue;
        for (let y = 8; y < 24; y++) {
            for (let x = 8; x < 24; x++) {
                const p = offset + y * 32 + x;
                const r = cells[p],
                    g = cells[p + 1024],
                    b = cells[p + 2048];
                warmth += r - b;
                if (g <= 0.06 || g >= 0.28) continue;
                dark++;
                if (Math.abs(r - 1.25 * g) < 0.03 && Math.abs(b - 0.56 * g) < 0.03) brown++;
            }
        }
    }
    const tone = warmth / ((perimeterOnly ? 56 : 81) * 256);
    return tone > 0.5 && tone < 0.57 && brown >= 400 && brown >= dark * 0.65;
}

// 緑の成分が小さい20画素を文字の芯とみなす。赤い成駒は同じ明るさでも赤成分が大きい。
export function letterColor(cells: Float32Array, i: number) {
    const pixels: number[] = [];
    for (let y = 8; y < 24; y++) for (let x = 9; x < 23; x++) pixels.push(i * 3072 + y * 32 + x);
    pixels.sort((a, b) => cells[a + 1024] - cells[b + 1024]);
    let red = 0,
        green = 0,
        blue = 0;
    for (const p of pixels.slice(0, 20)) {
        red += cells[p];
        green += cells[p + 1024];
        blue += cells[p + 2048];
    }
    if (green <= 1.6 || green >= 5 || Math.abs(blue - 0.56 * green) >= 0.55) return;
    const difference = red - green;
    if (difference > 0.25 && difference < 1.5) return "black";
    if (difference > 3 && difference < 5.5) return "red";
}

export function darkLetter(cells: Float32Array, i: number) {
    return letterColor(cells, i) === "black";
}
