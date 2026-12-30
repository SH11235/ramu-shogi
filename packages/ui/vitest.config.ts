import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { wasmTestAliases, workspaceAliases } from "../../tooling/workspace-aliases.ts";

export default defineConfig({
    plugins: [
        babel({
            presets: [reactCompilerPreset()],
        }),
    ],
    test: {
        pool: "threads",
        environment: "happy-dom",
        globals: true,
        setupFiles: [
            "../../tooling/vitest-i18n-setup.ts",
            "../../tooling/vitest-match-media-setup.ts",
        ],
    },
    resolve: { alias: [...wasmTestAliases, ...workspaceAliases] },
});
