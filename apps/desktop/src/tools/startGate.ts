import type { ToolsClient } from "./client";

const pending = new WeakSet<ToolsClient>();

/**
 * ジョブの起動の要求を、同じ窓口に対して同時に 1 つだけにする。取れたら解放の関数を返し、
 * 取れなければ null を返す。フォームを開き直しても前の要求の応答を待つように、画面の部品の外で持つ。
 */
export function acquireStart(client: ToolsClient): (() => void) | null {
    if (pending.has(client)) return null;
    pending.add(client);
    let released = false;
    return () => {
        if (released) return;
        released = true;
        pending.delete(client);
    };
}
