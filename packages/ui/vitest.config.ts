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
        environment: "happy-dom",
        globals: true,
        setupFiles: ["../../tooling/vitest-i18n-setup.ts"],
    },
    resolve: {
        alias: {
            "@shogi/app-core": new URL("../app-core/src/index.ts", import.meta.url).pathname,
            // setupFiles (tooling/) から読むので、ここで場所を指す
            "@shogi/i18n/testing": new URL("../i18n/src/testing.ts", import.meta.url).pathname,
            "@shogi/engine-wasm/pkg/engine_wasm.js": new URL(
                "./src/__mocks__/engine-wasm.ts",
                import.meta.url,
            ).pathname,
        },
    },
});
