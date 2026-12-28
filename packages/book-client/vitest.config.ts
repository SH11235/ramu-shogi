import { existsSync, readFileSync } from "node:fs";
import { configDefaults, defineConfig } from "vitest/config";

const wasm = new URL("./pkg/book_wasm_bg.wasm", import.meta.url);
const sample = new URL("../../apps/web/public/book/sample.ybb.gz", import.meta.url);
const built = existsSync(wasm);
// Wasm はビルドで作る。CI でこの試験を走らせるのはビルドの後だけなので、無ければ失敗させる。
const skipped = built || process.env.CI ? [] : ["**/*.wasm.test.ts"];
if (skipped.length > 0) console.warn(`pkg/ が無いので飛ばす: ${skipped.join(", ")}`);

export default defineConfig({
    test: {
        environment: "node",
        exclude: [...configDefaults.exclude, ...skipped],
        provide: {
            wasm: built ? readFileSync(wasm).toString("base64") : "",
            sample: readFileSync(sample).toString("base64"),
        },
    },
});
