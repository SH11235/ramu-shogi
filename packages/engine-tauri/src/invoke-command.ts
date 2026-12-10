import { toEngineCommandError } from "@shogi/engine-client";
import { type InvokeArgs, invoke } from "@tauri-apps/api/core";

/**
 * ネイティブのコマンドを呼ぶ。コード付きの失敗 (`{ code, message, detail }`) は、画面がコードから
 * 表示言語の文を作れるよう Error にして投げ直す。
 */
export async function invokeCommand<T>(command: string, args?: InvokeArgs): Promise<T> {
    try {
        return await invoke<T>(command, args);
    } catch (reason) {
        throw toEngineCommandError(reason);
    }
}
