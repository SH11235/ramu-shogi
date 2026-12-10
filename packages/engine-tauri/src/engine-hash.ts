import { invokeCommand } from "./invoke-command";

let cached: Promise<string> | undefined;
export function nativeEngineHash() {
    cached ??= invokeCommand<string>("calculate_engine_hash").catch((error) => {
        cached = undefined;
        throw error;
    });
    return cached;
}
