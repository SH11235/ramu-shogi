import { downloadBlobFile } from "@shogi/ui/components/study-workspace/studyFile";

type SavableHandle = FileSystemFileHandle & {
    /** 持たないブラウザがある。 */
    remove?: () => Promise<void>;
};

type SaveWindow = Window & {
    showSaveFilePicker?: (options: { suggestedName: string }) => Promise<SavableHandle>;
};

export interface Destination {
    /** 保存先。ブラウザのダウンロードで渡すときは、場所も保存できたかも分からないので null。 */
    handle: FileSystemFileHandle | null;
    write(file: File, onProgress?: (percent: number) => void): Promise<void>;
    /** 書かずに終わる。選んだときにできた空のファイルを残さない。 */
    discard(): Promise<void>;
}

async function writeTo(handle: SavableHandle, file: File, onProgress?: (percent: number) => void) {
    let written = 0;
    let shown = 0;
    const counter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            written += chunk.length;
            controller.enqueue(chunk);
            const percent = Math.floor((100 * written) / Math.max(1, file.size));
            if (percent > shown) onProgress?.(percent);
            shown = Math.max(shown, percent);
        },
    });
    const output = await handle.createWritable();
    await file.stream().pipeThrough(counter).pipeTo(output);
}

/** いま保存先を尋ねられるか。選ぶ画面は、押した直後にしか出せない。 */
export const canChooseDestination = () =>
    !(window as SaveWindow).showSaveFilePicker || navigator.userActivation?.isActive !== false;

/**
 * 保存先を決める。やめたら null。
 * 前からあったファイルを選ぶと空になるので、書くものが決まってから呼び、選んだ後は書き切る。
 */
export async function chooseDestination(name: string): Promise<Destination | null> {
    const { showSaveFilePicker } = window as SaveWindow;
    if (!showSaveFilePicker) {
        return {
            handle: null,
            write: async (file) => downloadBlobFile({ fileName: name, blob: file }),
            discard: async () => undefined,
        };
    }
    let handle: SavableHandle;
    try {
        handle = await showSaveFilePicker.call(window, { suggestedName: name });
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return null;
        throw error;
    }
    // ページを閉じると、選んだファイルが空のまま残る。
    const writing = new AbortController();
    window.addEventListener("beforeunload", (event) => event.preventDefault(), {
        signal: writing.signal,
    });
    return {
        handle,
        async write(file, onProgress) {
            await writeTo(handle, file, onProgress);
            writing.abort();
        },
        async discard() {
            writing.abort();
            // 中身があれば、選んだ後に書かれたもの。
            const empty = await handle.getFile().then(
                ({ size }) => size === 0,
                () => false,
            );
            if (empty) await handle.remove?.().catch(() => undefined);
        },
    };
}
