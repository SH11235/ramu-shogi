import * as wasm from "../pkg-threaded/engine_wasm.js";
import { startWorker } from "./workerBindings";

startWorker(wasm, new URL("../pkg-threaded/engine_wasm_bg.wasm", import.meta.url));
