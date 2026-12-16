import { useEffect, useState } from "react";
import type { NnuePaths } from "./api";
import { useToolsRuntime } from "./client";
import type { SavedEngineOptions } from "./matchModel";

export interface EvaluatorResources {
    nnuePaths: ReadonlyMap<string, NnuePaths>;
    engineOptions: ReadonlyMap<string, SavedEngineOptions>;
}

/**
 * 選んだ評価関数のファイルの場所と、登録済みのエンジンの保存済みオプションを読む。
 * 選ばれたときに 1 回ずつ読み、読めた分を持ち続ける。
 */
export function useEvaluatorResources(
    nnueIds: readonly string[],
    engineIds: readonly string[],
): EvaluatorResources {
    const { client, host } = useToolsRuntime();
    const [nnuePaths, setNnuePaths] = useState<ReadonlyMap<string, NnuePaths>>(new Map());
    const [engineOptions, setEngineOptions] = useState<ReadonlyMap<string, SavedEngineOptions>>(
        new Map(),
    );

    const wantedNnues = nnueIds.filter((id) => !nnuePaths.has(id)).join("\n");
    useEffect(() => {
        if (wantedNnues === "") return;
        let current = true;
        for (const nnueId of wantedNnues.split("\n")) {
            client.nnuePaths(nnueId).then(
                (paths) => {
                    if (current) setNnuePaths((previous) => new Map(previous).set(nnueId, paths));
                },
                () => {},
            );
        }
        return () => {
            current = false;
        };
    }, [client, wantedNnues]);

    const wantedEngines = engineIds.filter((id) => !engineOptions.has(id)).join("\n");
    useEffect(() => {
        if (wantedEngines === "") return;
        let current = true;
        for (const engineId of wantedEngines.split("\n")) {
            host.engineOptions(engineId).then(
                (saved) => {
                    if (current) {
                        setEngineOptions((previous) => new Map(previous).set(engineId, saved));
                    }
                },
                () => {},
            );
        }
        return () => {
            current = false;
        };
    }, [host, wantedEngines]);

    return { nnuePaths, engineOptions };
}
