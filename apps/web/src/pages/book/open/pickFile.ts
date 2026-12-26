export interface PickedFile {
    file: File;
    /** 次に選び直さずに開くための口。持てるブラウザだけ。 */
    handle?: FileSystemFileHandle;
}

type PickerWindow = Window & {
    showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
};

/** `<input type="file">` で 1 つ選ぶ。やめたら null。 */
export function pickWithInput(accept?: string): Promise<File | null> {
    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.hidden = true;
        if (accept) input.accept = accept;
        const finish = () => {
            resolve(input.files?.[0] ?? null);
            input.remove();
        };
        input.addEventListener("change", finish);
        input.addEventListener("cancel", finish);
        // 画面に無い input では、選んだ後に知らせが来ないブラウザがある。
        document.body.append(input);
        input.click();
    });
}

/**
 * 定跡ファイルを選ぶ。拡張子では絞らない。`.ybb` の種類を知らない端末では、
 * 絞ると選べなくなる。
 */
export async function pickBookFile(): Promise<PickedFile | null> {
    const { showOpenFilePicker } = window as PickerWindow;
    if (!showOpenFilePicker) {
        const file = await pickWithInput();
        return file && { file };
    }
    try {
        const [handle] = await showOpenFilePicker.call(window);
        return { file: await handle.getFile(), handle };
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return null;
        throw error;
    }
}
