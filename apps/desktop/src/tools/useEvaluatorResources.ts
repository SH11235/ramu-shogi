import { useEffect, useState } from "react";
import type { NnuePaths } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import type { SavedEngineOptions } from "./matchModel";

export interface EvaluatorResources {
    nnuePaths: ReadonlyMap<string, NnuePaths>;
    engineOptions: ReadonlyMap<string, SavedEngineOptions>;
    /** 読めなかった評価関数の id → 理由。 */
    nnueErrors: ReadonlyMap<string, string>;
    /** 読めなかったエンジンの id → 理由。 */
    engineErrors: ReadonlyMap<string, string>;
    /** 読めなかった分を読み直す。 */
    retry(): void;
}

type Loaded<T> = ReadonlyMap<string, { value: T } | { error: string }>;

function split<T>(loaded: Loaded<T>): [Map<string, T>, Map<string, string>] {
    const values = new Map<string, T>();
    const errors = new Map<string, string>();
    for (const [id, entry] of loaded) {
        if ("value" in entry) values.set(id, entry.value);
        else errors.set(id, entry.error);
    }
    return [values, errors];
}

/**
 * 選んだ評価関数のファイルの場所と、登録済みのエンジンの保存済みオプションを読む。
 * 選ばれたときに 1 回ずつ読み、読めた分を持ち続ける。読めなかったものは理由を持ち、
 * 「確かめています」のままにしない。
 */
export function useEvaluatorResources(
    nnueIds: readonly string[],
    engineIds: readonly string[],
): EvaluatorResources {
    const { client, host } = useToolsRuntime();
    const [nnues, setNnues] = useState<Loaded<NnuePaths>>(new Map());
    const [engines, setEngines] = useState<Loaded<SavedEngineOptions>>(new Map());

    const wantedNnues = [...new Set(nnueIds)].filter((id) => !nnues.has(id)).join("\n");
    useEffect(() => {
        if (wantedNnues === "") return;
        let current = true;
        for (const nnueId of wantedNnues.split("\n")) {
            client.nnuePaths(nnueId).then(
                (value) => {
                    if (current) setNnues((previous) => new Map(previous).set(nnueId, { value }));
                },
                (error: unknown) => {
                    if (!current) return;
                    setNnues((previous) =>
                        new Map(previous).set(nnueId, { error: errorText(error) }),
                    );
                },
            );
        }
        return () => {
            current = false;
        };
    }, [client, wantedNnues]);

    const wantedEngines = [...new Set(engineIds)].filter((id) => !engines.has(id)).join("\n");
    useEffect(() => {
        if (wantedEngines === "") return;
        let current = true;
        for (const engineId of wantedEngines.split("\n")) {
            host.engineOptions(engineId).then(
                (value) => {
                    if (current) {
                        setEngines((previous) => new Map(previous).set(engineId, { value }));
                    }
                },
                (error: unknown) => {
                    if (!current) return;
                    setEngines((previous) =>
                        new Map(previous).set(engineId, { error: errorText(error) }),
                    );
                },
            );
        }
        return () => {
            current = false;
        };
    }, [host, wantedEngines]);

    const [nnuePaths, nnueErrors] = split(nnues);
    const [engineOptions, engineErrors] = split(engines);
    const dropErrors = <T>(loaded: Loaded<T>): Loaded<T> =>
        new Map([...loaded].filter(([, entry]) => "value" in entry));
    return {
        nnuePaths,
        engineOptions,
        nnueErrors,
        engineErrors,
        retry: () => {
            setNnues(dropErrors);
            setEngines(dropErrors);
        },
    };
}
