import { prepareEngine } from "@shogi/app-controller";
import { createDefaultNnueSelection, DEFAULT_PRESET_KEY } from "@shogi/app-core";
import type { EngineClient } from "@shogi/engine-client";
import { useLocalStorage } from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import { useNnueManager } from "@shogi/ui/components/shogi-match/hooks/useNnueManager";
import {
    DEFAULT_ANALYSIS_SETTINGS,
    type EngineOption,
    normalizeAnalysisSettings,
} from "@shogi/ui/components/shogi-match/types";
import { resolveStudyThreads } from "@shogi/ui/components/shogi-match/utils/threadOptions";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { bookEvaluator } from "./evaluator";
import {
    type BookReader,
    createBookReader,
    MULTI_PV,
    NOTHING_READ,
    type ReaderState,
    type ReadTarget,
} from "./reader";

interface Options {
    engine: EngineOption;
    manifestUrl: string;
    target: ReadTarget;
    /** true の間は、局面が替わるとその局面を続けて読む。 */
    reading: boolean;
    /** 読めずに止まった。 */
    onTrouble: () => void;
}

/** いまの局面を読む。画面から外れるとエンジンを手放す。 */
export function useBookReader({
    engine,
    manifestUrl,
    target,
    reading,
    onTrouble,
}: Options): ReaderState {
    const [state, setState] = useState(NOTHING_READ);
    const reader = useRef<BookReader>(undefined);

    // 評価関数・スレッド数・置換表は、研究ノートの「読む」と同じ保存先を使う。
    const { waitForNnueSelection, resolveNnue, nnueList, isNnueListLoading } = useNnueManager({
        defaultNnueSelection: createDefaultNnueSelection(DEFAULT_PRESET_KEY),
        manifestUrl,
        restartEngineForNnue: () => Promise.resolve(),
    });
    const [settings] = useLocalStorage("shogi-analysis-settings", DEFAULT_ANALYSIS_SETTINGS);

    const prepare = useEffectEvent(async (client: EngineClient) => {
        const { analysis } = await waitForNnueSelection(["analysis"]);
        const nnue = await resolveNnue(bookEvaluator(analysis, nnueList));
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
        if (next.trouble && !state.trouble) onTrouble();
    });
    const follow = useEffectEvent(() => {
        if (!reading) {
            reader.current?.pause();
            return;
        }
        const current =
            reader.current ??
            createBookReader({
                createClient: engine.createClient,
                prepare: (client) => prepare(client),
                onState: (next) => onState(next),
            });
        reader.current = current;
        current.read(target);
    });
    useEffect(() => {
        // 端末にある評価関数の一覧が届くまでは、どれを使うか決められない。
        if (!isNnueListLoading) follow();
    }, [reading, target.sfen, isNnueListLoading]);
    useEffect(
        () => () => {
            void reader.current?.dispose();
            reader.current = undefined;
        },
        [],
    );
    return state;
}
