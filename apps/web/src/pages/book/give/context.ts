import { createContext, use } from "react";

export interface PasteEditorState {
    text: string;
    /** 読めなかった理由。 */
    failure: string | null;
}

export interface Give {
    /** 貼り付け欄。閉じていれば null。 */
    editor: PasteEditorState | null;
    /** 貼り付け欄を、ボタンの下に重ねるか、画面の下から出すか、出さずに断るか。 */
    surface: "popover" | "sheet" | "none";
    /** クリップボードを読む。棋譜か局面が無ければ、貼り付け欄を開く。 */
    paste(): Promise<void>;
    edit(text: string): void;
    closeEditor(): void;
    receiveText(text: string): Promise<void>;
    receiveFile(file: File, handle?: FileSystemFileHandle): Promise<void>;
    chooseFile(): Promise<void>;
    chooseImage(): Promise<void>;
}

export const GiveContext = createContext<Give | null>(null);

/** 棋譜・局面・画像・定跡ファイルを渡す口。 */
export function useGive(): Give {
    const give = use(GiveContext);
    if (!give) throw new Error("useGive must be used inside GiveProvider");
    return give;
}
