import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
    plugins: [
        babel({
            presets: [reactCompilerPreset()],
        }),
    ],
    test: {
        pool: "threads",
        projects: [
            {
                extends: true,
                test: { name: "ui-ts", include: ["**/*.test.ts"], environment: "node" },
            },
            {
                extends: true,
                test: { name: "ui-tsx", include: ["**/*.test.tsx"], environment: "happy-dom" },
            },
        ],
        globals: true,
    },
    resolve: {
        alias: {
            "@shogi/app-core": new URL("../app-core/src/index.ts", import.meta.url).pathname,
            "@shogi/engine-wasm/pkg/engine_wasm.js": new URL(
                "./src/__mocks__/engine-wasm.ts",
                import.meta.url,
            ).pathname,
        },
    },
});
