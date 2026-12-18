import * as wasm from "../pkg-dense-threaded/engine_wasm.js";
import { startWorker } from "./workerBindings";

startWorker(wasm, new URL("../pkg-dense-threaded/engine_wasm_bg.wasm", import.meta.url));
