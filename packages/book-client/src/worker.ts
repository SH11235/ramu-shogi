import init, * as wasm from "../pkg/book_wasm.js";
import { freeBytes } from "./files";
import type { Message } from "./protocol";
import { createSession } from "./session";

/** DOM の型の定義は、Worker の中だけの口を持たない。 */
declare const FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };

const reader = new FileReaderSync();
const channel = new MessageChannel();
const ready = init({ module_or_path: new URL("../pkg/book_wasm_bg.wasm", import.meta.url) });
let memory: WebAssembly.Memory | undefined;
let resume: (() => void) | undefined;
channel.port1.onmessage = () => resume?.();

const session = createSession(
    wasm,
    {
        ready: ready.then((loaded) => {
            memory = loaded.memory;
        }),
        wasmBytes: () => memory?.buffer.byteLength ?? 0,
        read: (file, start, end) => reader.readAsArrayBuffer(file.slice(start, end)),
        // 入れ子の setTimeout は 4ms 待たされる。
        pause: () =>
            new Promise((resolve) => {
                resume = resolve;
                channel.port2.postMessage(null);
            }),
        directory: () => navigator.storage.getDirectory(),
        freeBytes: () => freeBytes(navigator.storage),
        fetch: (url) => fetch(url),
    },
    (reply) => self.postMessage(reply),
);

self.onmessage = ({ data }: MessageEvent<Message>) => session.receive(data);
