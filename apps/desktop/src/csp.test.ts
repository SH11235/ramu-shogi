import { expect, it } from "vitest";
import release from "../../../.github/workflows/release-desktop.yml?raw";
import manifest from "../../web/nnue/manifest.json";
import config from "../src-tauri/tauri.conf.json";

it("配布版の接続先を同一オリジン、IPC、評価関数の配布元に限る", () => {
    const source = release.match(/VITE_NNUE_MANIFEST_URL:\s*(\S+)/)?.[1] ?? "";
    const origin = new URL(source).origin;
    expect(origin).toBe("https://ramu-shogi.sh11235.com");
    for (const preset of manifest.presets) {
        expect(new URL(preset.url).origin).toBe(origin);
        if (preset.progressCoefficients)
            expect(new URL(preset.progressCoefficients.url).origin).toBe(origin);
    }
    const directives = config.app.security.csp.split(";").map((rule) => rule.trim().split(/\s+/));
    expect(directives.filter(([name]) => name === "connect-src")).toEqual([
        ["connect-src", "'self'", "ipc:", "http://ipc.localhost", origin],
    ]);
});
