/** `pkg/` が作られていない環境の型。生成された型があれば、そちらが使われる。 */
declare module "*/pkg/book_wasm.js" {
    type Wasm = import("./wasm").BookWasm;
    export const Book: Wasm["Book"];
    export const Similar: Wasm["Similar"];
    export const Placed: Wasm["Placed"];
    export const cut: Wasm["cut"];
    export const estimate_export: Wasm["estimate_export"];
    export const reserve: Wasm["reserve"];
    export const export_book: Wasm["export_book"];
    export const sort_db: Wasm["sort_db"];
    export const write_added: Wasm["write_added"];
    export const read_added: Wasm["read_added"];
    export function initSync(input: { module: BufferSource }): unknown;
    export default function init(input: {
        module_or_path: URL;
    }): Promise<{ memory: WebAssembly.Memory }>;
}
