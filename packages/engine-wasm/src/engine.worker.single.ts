import * as wasm from "../pkg/engine_wasm.js";
import { startWorker } from "./workerBindings";

startWorker(wasm, new URL("../pkg/engine_wasm_bg.wasm", import.meta.url));
