import { defineConfig } from "vitest/config";
import { workspaceAliases } from "../../tooling/workspace-aliases.ts";

export default defineConfig({
    test: {
        globals: true,
    },
    resolve: { alias: workspaceAliases },
});
