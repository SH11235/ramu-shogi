import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { type ReactNode, useEffect, useRef } from "react";
import { focusMoves } from "../moves/focusMoves";
import { placementOf, withBoard } from "../place/placement";
import { walkLine } from "../positions";
import { SimilarAskProvider } from "../similar/ask";
import { lineEnd } from "../view";
import { useBookViewer } from "../viewer/context";
import { GiveProvider } from "./GiveProvider";
import { receiveRecord } from "./receive";
import type { GivenPosition, GivenRecord } from "./record";
import { cutText } from "./useConclusion";

/** 開いた定跡の画面の全体を包み、渡されたものをその定跡で開く。 */
export function ViewerGive({ children }: { children: ReactNode }) {
    const { book, view, layout, actions, setPlacing } = useBookViewer();
    const notation = useMoveDisplayNotation();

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
        // 貼り付け欄が閉じると、フォーカスは開いたボタンへ戻り、押していないボタンに枠が付く。
        focusMoves();
        const { line, names, cut } = record;
        if (!received) return actions.open(line, "kifu", { names, cut });
        actions.open(received.line, received.from, received.options);
    }

    function place({ position, stopped }: GivenPosition) {
        setPlacing((now) => ({ ...withBoard(now, placementOf(position)), held: null }));
        if (!stopped) return;
        const { line } = stopped;
        const record = { view: { opened: stopped }, line: walkLine(line) };
        actions.notify({ message: cutText(record, lineEnd(line) + 1, notation) });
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
                place: view.panel === "place" ? place : undefined,
                refuse: (message) => actions.notify({ message }),
            }}
            surface={layout.kind === "phone" ? "sheet" : "popover"}
        >
            <SimilarAskProvider>{children}</SimilarAskProvider>
        </GiveProvider>
    );
}
