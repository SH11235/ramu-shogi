export function createDenseWorker(kind: "single" | "threaded"): Worker {
    if (kind === "threaded") {
        return new Worker(new URL("./engine.worker.dense.threaded.js", import.meta.url), {
            type: "module",
        });
    }
    return new Worker(new URL("./engine.worker.dense.single.js", import.meta.url), {
        type: "module",
    });
}

export function createDenseMiniWorker(kind: "single" | "threaded"): Worker {
    if (kind === "threaded") {
        return new Worker(new URL("./engine.worker.dense-mini.threaded.js", import.meta.url), {
            type: "module",
        });
    }
    return new Worker(new URL("./engine.worker.dense-mini.single.js", import.meta.url), {
        type: "module",
    });
}
