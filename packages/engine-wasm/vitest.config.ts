import { configDefaults, defineConfig } from "vitest/config";
import { wasmTestAliases, workspaceAliases } from "../../tooling/workspace-aliases.ts";

export default defineConfig({
    test: {
        environment: "node",
        globals: true,
        // exclude は既定値を置き換えるので、node_modules を外す既定値も書く。書かないと、リンクされた
        // app-core のテストまでここで重ねて走る
        exclude: [...configDefaults.exclude, "dist/**"],
    },
    resolve: { alias: [...wasmTestAliases, ...workspaceAliases] },
});
