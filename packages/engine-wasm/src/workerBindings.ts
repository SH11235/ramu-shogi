import { createEngineWorker } from "./engine.worker.base";

type Single = typeof import("../pkg/engine_wasm.js");
type Threaded = typeof import("../pkg-threaded/engine_wasm.js");

export function startWorker(wasm: Single | Threaded, defaultWasmModule: URL) {
    createEngineWorker({
        initWasm: wasm.default,
        applyMoves: wasm.apply_moves,
        disposeEngine: wasm.dispose,
        solveMate: wasm.solve_mate,
        initEngine: wasm.init,
        loadModel: wasm.load_model,
        allocNnueBuffer: wasm.alloc_nnue_buffer,
        loadModelFromPtr: wasm.load_model_from_ptr,
        freeNnueBuffer: wasm.free_nnue_buffer,
        configureLayerStacks: wasm.configure_layer_stacks,
        loadPosition: wasm.load_position,
        runSearch: wasm.search,
        setEventHandler: wasm.set_event_handler,
        setOption: wasm.set_option,
        stopEngine: wasm.stop,
        defaultWasmModule,
        ...("initThreadPool" in wasm
            ? {
                  initThreadPool: wasm.initThreadPool,
                  prepareAnalysis: wasm.prepare_analysis,
                  runAnalysis: wasm.run_analysis,
                  releaseAnalysis: wasm.release_analysis,
              }
            : {}),
    });
}
