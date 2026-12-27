import { prepareEngine } from "@shogi/app-controller";
import type { NnueSelection } from "@shogi/app-core";
import type { EngineClient } from "@shogi/engine-client";
import { useLocalStorage } from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import {
    DEFAULT_ANALYSIS_SETTINGS,
    type EngineOption,
    normalizeAnalysisSettings,
} from "@shogi/ui/components/shogi-match/types";
import { isSameNnueSelection } from "@shogi/ui/components/shogi-match/utils/nnueSelectionUtils";
import { resolveStudyThreads } from "@shogi/ui/components/shogi-match/utils/threadOptions";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
    type BookReader,
    createBookReader,
    MULTI_PV,
    NOTHING_READ,
    type ReaderState,
    type ReadTarget,
} from "./reader";
import type { AnalysisSwitch } from "./useAnalysisSwitch";
import { useEvaluator } from "./useEvaluator";

interface Options {
    engine: EngineOption;
    target: ReadTarget;
    /** `reading` の間は、局面が替わるとその局面を続けて読む。 */
    analysis: Pick<AnalysisSwitch, "reading" | "start" | "stop" | "fail">;
    /** どの評価関数を使うかを、まだ選んでいない。 */
    onUndecided: () => void;
}

const untilVisible = () =>
    new Promise<void>((resolve) => {
        if (!document.hidden) return resolve();
        document.addEventListener("visibilitychange", () => resolve(), { once: true });
    });

/** いまの局面を読む。画面から外れるとエンジンを手放す。`dialog` は、評価関数が要るときに尋ねる。 */
export function useBookReader({ engine, target, analysis, onUndecided }: Options) {
    const { reading } = analysis;
    const [state, setState] = useState<ReaderState>(NOTHING_READ);
    const reader = useRef<BookReader>(undefined);
    const { manager, listed, current, ensure, dialog } = useEvaluator();
    /** 端末にそろい、いま読むのに使うもの。 */
    const [evaluator, setEvaluator] = useState<NnueSelection | null>(null);
    // 別のものを選んだか、端末から消したら、そろえ直す。
    if (evaluator && !(current && isSameNnueSelection(current, evaluator))) setEvaluator(null);
    const used = useRef<NnueSelection>(null);
    // スレッド数と置換表も、研究ノートの「読む」と同じ設定を使う。
    const [settings] = useLocalStorage("shogi-analysis-settings", DEFAULT_ANALYSIS_SETTINGS);

    const settle = useEffectEvent(async (signal: AbortSignal) => {
        setState((before) => ({ ...before, trouble: null }));
        const found = await ensure(signal);
        if (signal.aborted) return;
        if (found === "declined") return analysis.stop();
        if (found === "undecided") {
            analysis.stop();
            return onUndecided();
        }
        if (found === "failed") {
            setState((before) => ({ ...before, trouble: "noEvaluator" }));
            return analysis.fail();
        }
        if (used.current && !isSameNnueSelection(used.current, found)) {
            // 前の評価関数で読んだ値と混ぜない。
            void reader.current?.dispose();
            reader.current = undefined;
            setState(NOTHING_READ);
        }
        used.current = found;
        setEvaluator(found);
        // ダウンロードの間に画面を離れると、検討は止まっている。戻ってきたら始める。
        await untilVisible();
        if (!signal.aborted) analysis.start();
    });
    const settles = reading && listed && evaluator === null;
    useEffect(() => {
        if (!settles) return;
        const controller = new AbortController();
        void settle(controller.signal);
        return () => {
            // 画面を離れただけなら、ダウンロードは続ける。
            if (!document.hidden) controller.abort();
        };
    }, [settles]);

    const prepare = useEffectEvent(async (client: EngineClient) => {
        const nnue = await manager.resolveNnue(evaluator as NnueSelection);
        const { studyThreads } = normalizeAnalysisSettings(settings);
        await prepareEngine(client, {
            init: { threads: resolveStudyThreads(studyThreads, engine.maxThreads) },
            nnue,
            multiPv: MULTI_PV,
            hashMb: engine.deepReadHashMb,
        });
    });
    const onState = useEffectEvent((next: ReaderState) => {
        setState(next);
        if (!next.trouble || state.trouble) return;
        setEvaluator(null);
        analysis.fail();
    });
    const reads = reading && evaluator !== null;
    const follow = useEffectEvent(() => {
        if (!reads) {
            reader.current?.pause();
            return;
        }
        reader.current ??= createBookReader({
            createClient: engine.createClient,
            prepare: (client) => prepare(client),
            onState: (next) => onState(next),
        });
        reader.current.read(target);
    });
    useEffect(() => follow(), [reads, target.sfen, target.wants.join(" ")]);
    useEffect(
        () => () => {
            void reader.current?.dispose();
            reader.current = undefined;
        },
        [],
    );
    return { ...state, dialog };
}
