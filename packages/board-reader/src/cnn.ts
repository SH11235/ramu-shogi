import { createTrunk } from "./accelerate";

const fast = new WeakMap<Model, ReturnType<typeof createTrunk>>();
export function accelerate(model: Model, module: WebAssembly.Module) {
    fast.set(model, createTrunk(module, model));
}
export type Model = ReturnType<typeof parseModel>;
type Layer = Model[number];
// 形式: "BCNN" | u32 層の数 | 層ごとに u8 種類(0=畳み込み 3x3,1=全結合) u8 pool u8 relu u8 予備 u32 in u32 out | 倍率 f32[out] | 偏り f32[out] | 重み i8[...]
export function parseModel(buf: ArrayBuffer) {
    return parseLayers(buf, 6);
}

export function parseRyoko(buf: ArrayBuffer) {
    const layers = parseLayers(buf, 2);
    const [hidden, output] = layers;
    if (
        hidden.type !== 1 ||
        hidden.ci !== 1024 ||
        hidden.co !== 96 ||
        hidden.relu !== 1 ||
        output.type !== 1 ||
        output.ci !== 96 ||
        output.relu !== 0
    )
        throw Error("Invalid Ryoko classifier");
    return layers;
}

function parseLayers(buf: ArrayBuffer, count: number) {
    const dv = new DataView(buf);
    if (dv.getUint32(0) !== 0x42434e4e || dv.getUint32(4, true) !== count)
        throw new Error("Invalid board model");
    let p = 8;
    const n = dv.getUint32(4, true),
        layers = [];
    for (let i = 0; i < n; i++) {
        const type = dv.getUint8(p),
            pool = dv.getUint8(p + 1),
            relu = dv.getUint8(p + 2),
            ci = dv.getUint32(p + 4, true),
            co = dv.getUint32(p + 8, true);
        p += 12;
        const scale = new Float32Array(buf.slice(p, p + 4 * co));
        p += 4 * co;
        const bias = new Float32Array(buf.slice(p, p + 4 * co));
        p += 4 * co;
        const k = type === 0 ? 9 : 1,
            q = new Int8Array(buf, p, ci * co * k),
            w = new Float32Array(q.length);
        p += Math.ceil(q.length / 4) * 4;
        for (let o = 0; o < co; o++)
            for (let j = 0; j < ci * k; j++) w[o * ci * k + j] = q[o * ci * k + j] * scale[o];
        layers.push({ type, pool, relu, ci, co, w, bias });
    }
    if (p !== buf.byteLength || layers.at(-1)?.co !== 29)
        throw new Error("Invalid board model size");
    return layers;
}
function conv3(x: Float32Array, s: number, L: Layer) {
    const { ci, co, w, bias, relu } = L,
        t = s + 2,
        pad = new Float32Array(ci * t * t),
        out = new Float32Array(co * s * s);
    for (let c = 0; c < ci; c++)
        for (let y = 0; y < s; y++)
            pad.set(x.subarray((c * s + y) * s, (c * s + y + 1) * s), (c * t + y + 1) * t + 1);
    for (let o = 0; o < co; o++) {
        const O = out.subarray(o * s * s, (o + 1) * s * s);
        O.fill(bias[o]);
        for (let c = 0; c < ci; c++) {
            const k = (o * ci + c) * 9,
                a = w[k],
                b = w[k + 1],
                d = w[k + 2],
                e = w[k + 3],
                f = w[k + 4],
                g = w[k + 5],
                h = w[k + 6],
                i = w[k + 7],
                j = w[k + 8];
            let q = c * t * t,
                r = 0;
            for (let y = 0; y < s; y++, q += 2)
                for (let X = 0; X < s; X++, q++, r++)
                    O[r] +=
                        a * pad[q] +
                        b * pad[q + 1] +
                        d * pad[q + 2] +
                        e * pad[q + t] +
                        f * pad[q + t + 1] +
                        g * pad[q + t + 2] +
                        h * pad[q + 2 * t] +
                        i * pad[q + 2 * t + 1] +
                        j * pad[q + 2 * t + 2];
        }
        if (relu) for (let r = 0; r < O.length; r++) if (O[r] < 0) O[r] = 0;
    }
    return out;
}
function pool2(x: Float32Array, s: number, c: number) {
    const h = s >> 1,
        out = new Float32Array(c * h * h);
    for (let k = 0; k < c; k++)
        for (let y = 0; y < h; y++)
            for (let X = 0; X < h; X++) {
                const q = (k * s + 2 * y) * s + 2 * X;
                out[(k * h + y) * h + X] = Math.max(x[q], x[q + 1], x[q + s], x[q + s + 1]);
            }
    return out;
}
function classify(layers: Model, features: Float32Array, result: Float32Array, offset: number) {
    let x = features;
    for (const L of layers) {
        const o = new Float32Array(L.co);
        for (let i = 0; i < L.co; i++) {
            let v = L.bias[i];
            const k = i * L.ci;
            for (let j = 0; j < L.ci; j++) v += L.w[k + j] * x[j];
            o[i] = L.relu && v < 0 ? 0 : v;
        }
        x = o;
    }
    const mx = Math.max(...x);
    let sum = 0;
    for (let i = 0; i < 29; i++) {
        const e = Math.exp(x[i] - mx);
        result[offset + i] = e;
        sum += e;
    }
    for (let i = 0; i < 29; i++) result[offset + i] /= sum;
}

// 盤を最初に読むときだけ、同じ畳み込み結果を両方の分類器で使う。
export function infer(
    layers: Model,
    cells: Float32Array,
    n = 81,
    ryoko?: { layers: Model; probabilities: Float32Array },
) {
    const res = new Float32Array(n * 29),
        sz = 3 * 32 * 32;
    const optimized = fast.get(layers);
    const head = layers.slice(4);
    for (let m = 0; m < n; m++) {
        const x = optimized ? optimized(cells, m * sz) : referenceFeatures(layers, cells, m * sz);
        classify(head, x, res, m * 29);
        if (ryoko) classify(ryoko.layers, x, ryoko.probabilities, m * 29);
    }
    return res;
}

function referenceFeatures(layers: Model, cells: Float32Array, offset: number) {
    let x: Float32Array = new Float32Array(3072),
        s = 32;
    for (let i = 0; i < x.length; i++) x[i] = cells[offset + i] - 0.5;
    for (const L of layers.slice(0, 4)) {
        x = conv3(x, s, L);
        if (L.pool) {
            x = pool2(x, s, L.co);
            s >>= 1;
        }
    }
    return x;
}
