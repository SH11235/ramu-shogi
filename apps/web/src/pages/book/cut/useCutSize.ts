import { type CutRequest, type CutSize, isBookError } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { useBookViewer } from "../viewer/context";

/** 選び替えている間、条件ごとに数え始めないように待つ。 */
const DELAY = 200;

interface Counted {
    key: string;
    size: CutSize | null;
    failure: "tooLarge" | "failed" | null;
}

interface CutCount {
    /** 数え終わるまでは、前の条件の数。 */
    size: CutSize | null;
    counting: boolean;
    failure: Counted["failure"];
}

/** 切り出す定跡の大きさ。条件か局面が変わるたびに、前の要求を止めて数え直す。 */
export function useCutSize(request: CutRequest): CutCount {
    const { book, state } = useBookViewer();
    const [counted, setCounted] = useState<Counted | null>(null);
    // 足した手も切り出しに入る。
    const key = JSON.stringify([request, state.additions.groups.map(({ id }) => id)]);
    const count = useEffectEvent((signal: AbortSignal) => book.cutSize(request, signal));
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        const timer = setTimeout(() => {
            count(signal).then(
                (size) => {
                    if (!signal.aborted) setCounted({ key, size, failure: null });
                },
                (error: unknown) => {
                    if (signal.aborted) return;
                    const tooLarge = isBookError(error) && error.code === "tooLarge";
                    setCounted({ key, size: null, failure: tooLarge ? "tooLarge" : "failed" });
                },
            );
        }, DELAY);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [key]);
    const current = counted?.key === key;
    return {
        size: counted?.size ?? null,
        counting: !current,
        failure: current ? counted.failure : null,
    };
}
