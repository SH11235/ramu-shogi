import { createContext, use } from "react";

export interface PasteEditorState {
    text: string;
    /** 読めなかった理由。 */
    failure: string | null;
}

export interface Give {
    /** 貼り付け欄。閉じていれば null。 */
    editor: PasteEditorState | null;
    /** 貼り付け欄の字を、開かずに、並べている盤に写すか。閉じていく欄の言葉が替わらないように、閉じても残す。 */
    places: boolean;
    /** 貼り付け欄を、ボタンの下に重ねるか、画面の下から出すか。 */
    surface: "popover" | "sheet";
    /** 貼り付け欄を開く。クリップボードを読めて、棋譜か局面なら、欄に入れておく。 */
    paste(): Promise<void>;
    /** クリップボードの局面を、並べている盤に写す。読めなければ、貼り付け欄を開く。 */
    pastePosition(): Promise<void>;
    edit(text: string): void;
    /** 貼り付け欄の字を読んで、開くか盤に写す。 */
    submit(): Promise<void>;
    closeEditor(): void;
    receiveText(text: string): Promise<void>;
    receiveFile(file: File, handle?: Promise<FileSystemFileHandle | undefined>): Promise<void>;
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
