import type { ToolsClient } from "./client";
import { errorDetail } from "./format";
import type { LogCursor, LogStream } from "./types";

const CHUNK_BYTES = 64 * 1024;
/** 画面に持つ文字数の上限。超えた分は先頭から捨てる (全文はログの場所で読める)。 */
const MAX_BUFFER_CHARS = 256 * 1024;

export interface LogView {
    text: string;
    truncated: boolean;
    error: string | null;
    loaded: boolean;
}

export const EMPTY_LOG: LogView = { text: "", truncated: false, error: null, loaded: false };

export interface LogReader {
    /** 続きを読む。読んでいる最中に呼ばれた分は、終わった後に 1 回だけ読み直す。 */
    read(): void;
    dispose(): void;
}

/**
 * 1 つのジョブの 1 つのストリームの末尾を読み足していく。読んだ位置と溜めた文字を一緒に持ち、
 * 最初の読み (位置なし) は置き換え、続きは足す。ジョブが終わっても読んだ位置は持ち越す
 * (位置を捨てて末尾を取り直すと、表示済みの末尾が 2 回並ぶ)。
 */
export function createLogReader(options: {
    client: ToolsClient;
    jobId: string;
    stream: LogStream;
    onChange: (view: LogView) => void;
}): LogReader {
    const { client, jobId, stream, onChange } = options;
    let cursor: LogCursor | null = null;
    let view = EMPTY_LOG;
    let busy = false;
    let again = false;
    let disposed = false;

    const run = async () => {
        busy = true;
        try {
            const chunk = await client.tools_job_log({
                jobId,
                stream,
                cursor,
                maxBytes: CHUNK_BYTES,
            });
            if (disposed) return;
            const first = cursor === null;
            cursor = chunk.next_cursor;
            view = {
                text: ((first ? "" : view.text) + chunk.text).slice(-MAX_BUFFER_CHARS),
                truncated: view.truncated || chunk.truncated,
                error: null,
                loaded: true,
            };
            onChange(view);
            // 1 回で読み切れなかった分は、次の知らせを待たずに続けて読む。
            if (new TextEncoder().encode(chunk.text).length >= CHUNK_BYTES) again = true;
        } catch (error) {
            if (disposed) return;
            view = { ...view, error: errorDetail(error), loaded: true };
            onChange(view);
        } finally {
            busy = false;
            if (again && !disposed) {
                again = false;
                void run();
            }
        }
    };

    return {
        read() {
            if (disposed) return;
            if (busy) again = true;
            else void run();
        },
        dispose() {
            disposed = true;
        },
    };
}
