import { hasBrownInk } from "./ink";

// 盤を正面に補正した 9×9 升の中央。上下より暗い横長の帯と、その中の白い文字を探す。
// 黒い駒や木目だけ、暗色テーマだけでは案内と判定しない。
export function hasNotice(cells: Float32Array) {
    let top = 0,
        bottom = 0,
        band = 0,
        dark = 0,
        white = 0,
        columns = 0;
    for (let col = 1; col <= 7; col++) {
        let center = 0;
        for (const row of [1, 2, 4, 5, 6, 7]) {
            const offset = (row * 9 + col) * 3072;
            let sum = 0;
            for (let j = 0; j < 1024; j += 2) {
                const p = offset + j;
                const r = cells[p],
                    g = cells[p + 1024],
                    b = cells[p + 2048];
                const value = (r + g + b) / 3;
                sum += value;
                if (row === 4 || row === 5) {
                    if (value < 0.47) dark++;
                    if (Math.min(r, g, b) > 0.74) white++;
                }
            }
            if (row < 4) top += sum;
            else if (row > 5) bottom += sum;
            else center += sum;
        }
        if (center < 0.46 * 1024) columns++;
        band += center;
    }
    const size = 7 * 1024;
    return (
        columns >= 6 &&
        Math.min(top, bottom) - band > 0.16 * size &&
        dark > 0.68 * size &&
        white > 0.009 * size
    );
}

// 木目盤の中央に広がる演出は、通常の盤・駒に比べて青成分が強い。
// 単一の選択マスや盤全体の色調変化は除外する。
export function hasEffect(cells: Float32Array) {
    let center = 0,
        outside = 0,
        affected = 0;
    for (let i = 0; i < 81; i++) {
        let count = 0;
        for (let p = i * 3072; p < i * 3072 + 1024; p += 2) {
            const g = cells[p + 1024];
            if (g > 0.4 && cells[p + 2048] > 0.69 * g) count++;
        }
        if (Math.abs((i % 9) - 4) <= 2 && Math.abs(Math.floor(i / 9) - 4) <= 2) {
            center += count;
            if (count >= 12) affected++;
        } else outside += count;
    }
    return center >= 200 && affected >= 4 && center > outside * 2 && hasBrownInk(cells, true);
}
