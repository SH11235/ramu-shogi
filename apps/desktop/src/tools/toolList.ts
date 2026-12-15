import { useEffect, useRef, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import { TOOL_ORDER } from "./toolCatalog";
import type { ToolSummary, ToolsSettings } from "./types";

/**
 * 同じ名前のツールが同梱と外部の両方にあるとき、設定で選んだ側を 1 つだけ並べる (既定は同梱)。
 * 選んだ側が使えなければ、使えるほうを出す。並びは目的の表の順で、表に無い名前は後ろへ送る。
 */
export function resolveTools(
    tools: readonly ToolSummary[],
    settings: Pick<ToolsSettings, "prefer_external"> | null,
): ToolSummary[] {
    const names = [...new Set(tools.map((tool) => tool.name))];
    const rank = (name: string) => {
        const index = TOOL_ORDER.indexOf(name);
        return index < 0 ? TOOL_ORDER.length : index;
    };
    return names
        .sort((a, b) => rank(a) - rank(b))
        .map((name) => {
            const candidates = tools.filter((tool) => tool.name === name);
            const wanted = settings?.prefer_external.includes(name) ? "external" : "bundled";
            return (
                candidates.find((tool) => tool.source === wanted && tool.available) ??
                candidates.find((tool) => tool.available) ??
                candidates.find((tool) => tool.source === wanted) ??
                candidates[0]
            );
        });
}

interface ToolListState {
    tools: ToolSummary[];
    all: ToolSummary[];
    settings: ToolsSettings | null;
    error: string | null;
}

export interface ToolList extends ToolListState {
    /** 設定を変えた後に読み直す。 */
    reload(): void;
}

/** 入口に並べるツールと、ツールの設定。 */
export function useToolList(): ToolList {
    const { client } = useToolsRuntime();
    const [state, setState] = useState<ToolListState>({
        tools: [],
        all: [],
        settings: null,
        error: null,
    });
    const reload = useRef<() => void>(() => {});

    useEffect(() => {
        let current = true;
        const load = () => {
            Promise.all([client.tools_list(), client.tools_settings_get()]).then(
                ([all, settings]) => {
                    if (!current) return;
                    setState({ tools: resolveTools(all, settings), all, settings, error: null });
                },
                (error: unknown) => {
                    if (current)
                        setState((previous) => ({ ...previous, error: errorDetail(error) }));
                },
            );
        };
        reload.current = load;
        load();
        return () => {
            current = false;
        };
    }, [client]);

    return { ...state, reload: () => reload.current() };
}
