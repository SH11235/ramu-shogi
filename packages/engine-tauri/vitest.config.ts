import { defineConfig } from "vitest/config";
import { workspaceAliases } from "../../tooling/workspace-aliases.ts";

export default defineConfig({
    test: {
        environment: "node",
        globals: true,
    },
    resolve: { alias: workspaceAliases },
});
