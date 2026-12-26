import { t } from "@shogi/i18n";
import { useEffect, useEffectEvent, useState } from "react";
import { useGive } from "./context";

type HandleItem = DataTransferItem & {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
};

/** ファイルを落とす間だけ、画面の全体で受ける。 */
export function DropLayer() {
    const { receiveFile } = useGive();
    const [active, setActive] = useState(false);

    const drop = useEffectEvent(async ({ items }: DataTransfer) => {
        const item: HandleItem | undefined = [...items].find(({ kind }) => kind === "file");
        // 落とされたものは、この呼び出しの間にしか取り出せない。
        const file = item?.getAsFile();
        const handle = item?.getAsFileSystemHandle?.().catch(() => null);
        if (!file) return;
        const found = await handle;
        const kept = found?.kind === "file" ? (found as FileSystemFileHandle) : undefined;
        await receiveFile(file, kept);
    });

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        /** 画面から出たのか、要素をまたいだだけかを見分ける。 */
        let entered: EventTarget | null = null;
        const listen = (type: "dragenter" | "dragover" | "dragleave" | "drop") =>
            window.addEventListener(
                type,
                (event) => {
                    const { dataTransfer, target } = event;
                    if (!dataTransfer?.types.includes("Files")) return;
                    // 受けると示さないと、ブラウザが落とされたファイルの表示へ移ってしまう。
                    event.preventDefault();
                    if (type === "dragenter") {
                        entered = target;
                        setActive(true);
                    }
                    if (type === "drop" || (type === "dragleave" && target === entered)) {
                        setActive(false);
                    }
                    if (type === "drop") void drop(dataTransfer);
                },
                { signal },
            );
        for (const type of ["dragenter", "dragover", "dragleave", "drop"] as const) listen(type);
        return () => controller.abort();
    }, []);

    if (!active) return null;
    return (
        <div className="fixed inset-0 z-modal flex items-center justify-center bg-overlay">
            <p className="rounded-md bg-background px-6 py-4 text-base font-medium text-wafuu-sumi shadow-panel">
                {t("bookPage.give.dropHere")}
            </p>
        </div>
    );
}
