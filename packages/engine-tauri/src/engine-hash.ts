import { invoke } from "@tauri-apps/api/core";

let cached: Promise<string> | undefined;
export function nativeEngineHash() {
    cached ??= invoke<string>("calculate_engine_hash").catch((error) => {
        cached = undefined;
        throw error;
    });
    return cached;
}
