import { type ReactNode, useEffect, useRef } from "react";
import { SimilarAskProvider } from "../similar/ask";
import { useBookViewer } from "../viewer/context";
import { GiveProvider } from "./GiveProvider";
import { isOpenRecord, receiveRecord } from "./receive";
import type { GivenRecord } from "./record";

/** 開いた定跡の画面の全体を包み、渡されたものをその定跡で開く。 */
export function ViewerGive({ children }: { children: ReactNode }) {
    const { book, view, layout, actions } = useBookViewer();

    const receiving = useRef<AbortController>(undefined);
    const cancel = () => receiving.current?.abort();
    useEffect(() => () => receiving.current?.abort(), []);

    async function openRecord(record: GivenRecord) {
        cancel();
        const controller = new AbortController();
        receiving.current = controller;
        const { signal } = controller;
        // 定跡を読めなくなっていても、棋譜の盤は出す。
        const received = await receiveRecord(book, record, signal).catch(() => null);
        if (signal.aborted) return;
        if (!received) return actions.open(record.line, "kifu", { names: record.names });
        actions.open(received.line, received.from, received.options);
        if (received.message) actions.notify({ message: received.message });
    }

    return (
        <GiveProvider
            target={{
                openRecord: (record) => void openRecord(record),
                openImage(image) {
                    cancel();
                    actions.openImage(image);
                },
                openBook(source) {
                    cancel();
                    void actions.openBook(source);
                },
                refuse: (message) => actions.notify({ message }),
                isOpen: (record) => isOpenRecord(view, record),
            }}
            surface={layout.kind === "phone" ? "sheet" : "popover"}
        >
            <SimilarAskProvider>{children}</SimilarAskProvider>
        </GiveProvider>
    );
}
