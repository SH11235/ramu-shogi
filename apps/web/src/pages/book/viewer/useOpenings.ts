import type { OpenBook } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { walkLine } from "../positions";
import { SAMPLE_ID, SAMPLE_OPENINGS, type SampleOpening, sampleView } from "../sample";

/** 選べる戦型。戦型を決める前の初めの局面は null。 */
type Openings = readonly (SampleOpening | null)[];

const ALL: Openings = [null, ...SAMPLE_OPENINGS];

/** 定跡にある戦型。手元の定跡では、戦型の局面が載っているかを調べる。 */
export function useOpenings(book: OpenBook): Openings {
    const isSample = book.id === SAMPLE_ID;
    const [found, setFound] = useState<Openings>(isSample ? ALL : []);
    useEffect(() => {
        if (isSample) return;
        const controller = new AbortController();
        const { signal } = controller;
        const has = async (opening: SampleOpening | null) => {
            const at = walkLine(sampleView(opening).line).at(-1);
            return at !== undefined && (await book.position(at.sfen, signal)).known;
        };
        Promise.all(ALL.map(has)).then(
            (known) => !signal.aborted && setFound(ALL.filter((_, i) => known[i])),
            // 読めなくなったことは、手順の側が知らせる。
            () => undefined,
        );
        return () => controller.abort();
    }, [book, isSample]);
    return found;
}
