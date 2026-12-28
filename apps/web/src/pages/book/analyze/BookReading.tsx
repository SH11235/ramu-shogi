import { useEffect, useEffectEvent, useState } from "react";
import { createWebEngineOptions } from "../../../platform/wasm-engine-client";
import { useBookViewer } from "../viewer/context";
import { NOTHING_READ, type ReaderState } from "./reader";
import type { AnalysisSwitch } from "./useAnalysisSwitch";
import { useBookReader } from "./useBookReader";

interface BookReadingProps {
    analysis: AnalysisSwitch;
    /** 上位に入らなくても、値を出す手。 */
    wants: readonly string[];
    /** 読んだ結果。外れるときに、何も読んでいない状態へ戻す。 */
    onState: (state: ReaderState) => void;
    /** 検討に使う AI を、まだ選んでいない。 */
    onUndecided: () => void;
}

/** 検討の間だけ置いて、いまの局面を読ませる。表とツリーのどちらで見ていても、読みを続ける。 */
export function BookReading({ analysis, wants, onState, onUndecided }: BookReadingProps) {
    const { view, current } = useBookViewer();
    const [engine] = useState(() => createWebEngineOptions()[0]);
    const { readings, ready, trouble, dialog } = useBookReader({
        engine,
        target: { line: view.line, ply: current.ply, sfen: current.sfen, wants },
        analysis,
        onUndecided,
    });
    const report = useEffectEvent(onState);
    useEffect(() => report({ readings, ready, trouble }), [readings, ready, trouble]);
    useEffect(() => () => report(NOTHING_READ), []);
    return dialog;
}
