import type { Model } from "./cnn";

interface Kernel {
    memory: WebAssembly.Memory;
    workspace(): number;
    trunk(x: number, weights: number): void;
}

// One instance per model. The feature view is consumed synchronously before the next call.
export function createTrunk(module: WebAssembly.Module, layers: Model) {
    const shape = [
        [3, 16, 1],
        [16, 32, 1],
        [32, 48, 0],
        [48, 64, 1],
    ];
    const trunk = layers.slice(0, 4);
    if (
        trunk.length !== 4 ||
        trunk.some(
            ({ type, ci, co, pool, relu }, i) =>
                type !== 0 ||
                relu !== 1 ||
                ci !== shape[i][0] ||
                co !== shape[i][1] ||
                pool !== shape[i][2],
        )
    )
        throw Error("Unsupported CNN shape");
    const kernel = new WebAssembly.Instance(module).exports as unknown as Kernel;
    const size = kernel.workspace();
    const weights = trunk.reduce((n, l) => n + l.bias.length + l.w.length, 0);
    const addr = kernel.memory.grow(Math.ceil(((size + weights) * 4) / 65536)) * 65536;
    const floats = new Float32Array(kernel.memory.buffer, addr);
    let ptr = size;
    for (const layer of trunk) {
        floats.set(layer.bias, ptr);
        ptr += layer.bias.length;
        floats.set(layer.w, ptr);
        ptr += layer.w.length;
    }
    const features = floats.subarray(0, 1024);
    return (input: Float32Array, offset: number) => {
        for (let i = 0; i < 3072; i++) floats[i] = input[offset + i] - 0.5;
        kernel.trunk(addr, addr + size * 4);
        return features;
    };
}
