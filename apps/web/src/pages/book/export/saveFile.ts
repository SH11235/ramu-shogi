import { downloadBlobFile } from "@shogi/ui/components/study-workspace/studyFile";

type SavableHandle = FileSystemFileHandle & {
    /** 持たないブラウザがある。 */
    remove?: () => Promise<void>;
};

type SaveWindow = Window & {
    showSaveFilePicker?: (options: { suggestedName: string }) => Promise<SavableHandle>;
};

interface WriteOptions {
    signal?: AbortSignal;
    onProgress?: (percent: number) => void;
}

export interface Destination {
    /** 保存先。ブラウザのダウンロードで渡すときは、場所も保存できたかも分からないので null。 */
    handle: FileSystemFileHandle | null;
    write(file: File, options?: WriteOptions): Promise<void>;
    /** 書かずに終わる。選んだときにできた空のファイルを残さない。 */
    discard(): Promise<void>;
}

async function writeTo(handle: SavableHandle, file: File, { signal, onProgress }: WriteOptions) {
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
    await file.stream().pipeThrough(counter).pipeTo(output, { signal });
}

/**
 * 保存先を決める。やめたら null。
 * 選ぶ画面は押した直後にしか出せないので、中身を作る前に呼ぶ。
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
    return {
        handle,
        write: (file, options = {}) => writeTo(handle, file, options),
        async discard() {
            // 選ぶ画面は、前からあったファイルも空にしてから渡す。中身があれば、その後に書かれたもの。
            const empty = await handle.getFile().then(
                ({ size }) => size === 0,
                () => false,
            );
            if (empty) await handle.remove?.().catch(() => undefined);
        },
    };
}
