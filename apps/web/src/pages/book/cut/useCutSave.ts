import type { CutRequest } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import { outputNames } from "../export/command";
import { chooseDestination } from "../export/saveFile";
import { useBookViewer } from "../viewer/context";

/** 切り出しの結果。`handle` が null なら、ブラウザのダウンロードで渡した。 */
export type CutOutcome =
    | { kind: "saved"; handle: FileSystemFileHandle | null; bytes: number }
    | { kind: "failed" };

/** 切り出して保存する。欄を閉じても続け、終わったら知らせる。 */
export function useCutSave(request: CutRequest) {
    const { book, actions } = useBookViewer();
    const [running, setRunning] = useState<AbortController | null>(null);
    const [settled, setSettled] = useState<{ key: string; outcome: CutOutcome } | null>(null);
    const key = JSON.stringify(request);
    const shown = useRef(false);
    useEffect(() => {
        shown.current = true;
        return () => {
            shown.current = false;
        };
    }, []);

    async function write(signal: AbortSignal): Promise<CutOutcome | null> {
        const destination = await chooseDestination(outputNames(book).cut);
        if (!destination) return null;
        const { handle } = destination;
        try {
            const file = await book.cut(request, signal);
            await destination.write(file, { signal });
            return { kind: "saved", handle, bytes: file.size };
        } catch (error) {
            await destination.discard();
            throw error;
        }
    }

    async function save() {
        const controller = new AbortController();
        const { signal } = controller;
        setSettled(null);
        setRunning(controller);
        const outcome = await write(signal).catch((): CutOutcome | null =>
            signal.aborted ? null : { kind: "failed" },
        );
        setRunning(null);
        if (!outcome) return;
        setSettled({ key, outcome });
        if (shown.current) return;
        const saved = outcome.kind === "saved";
        actions.notify({
            message: saved ? t("bookPage.export.saved") : t("bookPage.cut.notSaved"),
        });
    }

    return {
        running: running !== null,
        /** 条件か局面を替えたら、前の結果は当てはまらない。 */
        outcome: settled?.key === key ? settled.outcome : null,
        save,
        cancel: () => running?.abort(),
    };
}
