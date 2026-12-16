import { useEffect, useRef, useState } from "react";
import type { ToolValues, ValidateReport } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { createValidationScheduler, type ValidationScheduler } from "./validationScheduler";

/** 入力が止まってから検証を呼ぶまでの間。 */
const VALIDATE_DELAY_MS = 400;

interface Request {
    key: string;
    values: ToolValues;
}

interface Settled {
    /** 最後に応答 (成功・失敗) が届いた要求の鍵。 */
    key: string | null;
    response: ValidateReport | null;
    /** `response` を得た要求の鍵。 */
    responseKey: string | null;
    error: string | null;
}

const UNSETTLED: Settled = { key: null, response: null, responseKey: null, error: null };

export interface ValidationState {
    /** 今の入力 (ツールと値) を表す鍵。確認を出した時点の入力と、送る直前の入力が同じかを比べるのに使う。 */
    key: string;
    /** 今の入力に対する結果を待っている間 true。その間は前の結果を表示しない。 */
    checking: boolean;
    /** `response` が今の入力に対するもので、検証の呼び出しも失敗していない。実行してよいのはこのときだけ。 */
    current: boolean;
    response: ValidateReport | null;
    error: string | null;
    /** 入力を変えずに、もう一度確かめる (ファイルの有無など、外の状態が変わったとき)。 */
    revalidate(): void;
}

/**
 * 入力が落ち着いてから `validate` を呼び、最後の入力に対する結果だけを持つ。
 * `enabled` が false の間 (引数定義を読む前など) は呼ばない。
 */
export function useValidation(
    toolId: string,
    values: ToolValues,
    enabled: boolean,
    /** 続きから・もう一度実行の、元のジョブ。続きからの検証は、元のジョブが残した印を外す前提で行われる。 */
    parentJobId: string | null = null,
): ValidationState {
    const { client } = useToolsRuntime();
    const [settled, setSettled] = useState<Settled>(UNSETTLED);
    const [round, setRound] = useState(0);
    const scheduler = useRef<ValidationScheduler<Request> | null>(null);
    const valuesKey = JSON.stringify(values);
    const key = JSON.stringify([toolId, round, valuesKey]);

    useEffect(() => {
        const created = createValidationScheduler<Request, ValidateReport>({
            delayMs: VALIDATE_DELAY_MS,
            run: (request) => client.validate(toolId, request.values, parentJobId),
            onResult: (response, request) =>
                setSettled({ key: request.key, response, responseKey: request.key, error: null }),
            onError: (error, request) =>
                setSettled((previous) => ({
                    ...previous,
                    key: request.key,
                    error: errorText(error),
                })),
        });
        scheduler.current = created;
        // 窓口やツールが替わったら、前の相手から得た結果を今の入力の結果として扱わない。
        setSettled(UNSETTLED);
        return () => {
            created.dispose();
            scheduler.current = null;
        };
    }, [client, toolId, parentJobId]);

    useEffect(() => {
        if (!enabled) return;
        // client と toolId は、検証の相手が替わったときに同じ値でも確かめ直すために依存に入れる。
        void client;
        void toolId;
        scheduler.current?.request({ key, values: JSON.parse(valuesKey) as ToolValues });
    }, [key, valuesKey, enabled, client, toolId]);

    const checking = enabled && settled.key !== key;
    return {
        key,
        checking,
        current: enabled && !checking && settled.error === null && settled.responseKey === key,
        response:
            enabled && settled.responseKey === key && !settled.error ? settled.response : null,
        error: !enabled || checking ? null : settled.error,
        revalidate: () => setRound((value) => value + 1),
    };
}
