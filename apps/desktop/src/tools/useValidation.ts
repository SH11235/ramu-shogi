import { useEffect, useRef, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import type { ToolValues, ValidateResponse } from "./types";
import { createValidationScheduler, type ValidationScheduler } from "./validationScheduler";

/** 入力が止まってから検証を呼ぶまでの間。 */
const VALIDATE_DELAY_MS = 400;

export interface ValidationState {
    /** 今の入力に対する結果を待っている間 true。その間の `response` は前の入力のもの。 */
    checking: boolean;
    response: ValidateResponse | null;
    error: string | null;
}

/**
 * 入力が落ち着いてから `tools_validate` を呼び、最後の入力に対する結果だけを持つ。
 * `enabled` が false の間 (引数定義を読む前など) は呼ばない。
 */
export function useValidation(
    toolId: string,
    values: ToolValues,
    enabled: boolean,
): ValidationState {
    const { client } = useToolsRuntime();
    const [state, setState] = useState<ValidationState>({
        checking: false,
        response: null,
        error: null,
    });
    const scheduler = useRef<ValidationScheduler<ToolValues> | null>(null);
    const key = JSON.stringify(values);

    useEffect(() => {
        const created = createValidationScheduler<ToolValues, ValidateResponse>({
            delayMs: VALIDATE_DELAY_MS,
            run: (input) => client.tools_validate({ toolId, values: input }),
            onResult: (response) => setState({ checking: false, response, error: null }),
            onError: (error) =>
                setState((previous) => ({
                    checking: false,
                    response: previous.response,
                    error: errorDetail(error),
                })),
        });
        scheduler.current = created;
        return () => {
            created.dispose();
            scheduler.current = null;
        };
    }, [client, toolId]);

    useEffect(() => {
        if (!enabled) return;
        setState((previous) => ({ ...previous, checking: true }));
        scheduler.current?.request(JSON.parse(key) as ToolValues);
    }, [key, enabled]);

    return state;
}
