import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import type { ArgSpec, ToolsErrorCode, ToolValues } from "./api";
import { isToolsCommandError } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import {
    type ConfirmTargets,
    confirmTargets,
    needsConfirm,
    type RunBlock,
    runBlock,
} from "./preflight";
import { acquireStart } from "./startGate";
import { useValidation, type ValidationState } from "./useValidation";

export interface JobLauncher {
    validation: ValidationState;
    /** 「実行する」を押せない理由。押せるなら null。 */
    block: RunBlock | null;
    startError: string | null;
    /** 開始を断った command の失敗の code。command 以外の失敗と、断られていない間は null。 */
    startErrorCode: ToolsErrorCode | null;
    /** 開始を断った理由が、記録を読めないジョブにあるときの、そのジョブの id。 */
    unreadableJobId: string | null;
    /** 「実行する」の後にもう 1 回確かめている対象。確かめていなければ null。 */
    confirming: ConfirmTargets | null;
    requestRun(): void;
    confirmRun(): void;
    cancelConfirm(): void;
}

/**
 * 設定の画面の「実行する」。今の入力に対する検証が通っているときだけ起動し、
 * 確かめた入力と送る入力が同じであることを、確認を出すときと送る直前の両方で見る。
 */
export function useJobLauncher(options: {
    toolId: string;
    values: ToolValues;
    /** 引数定義を読み終えて、検証を呼べるか。 */
    enabled: boolean;
    args: readonly ArgSpec[];
    pristine: boolean;
    /** 検証の外で見つけた、実行を止める問題の種類。無ければ null。 */
    blocked: "restore" | "required" | "errors" | null;
    title: string;
    nnueIds: readonly string[];
    parentJobId: string | null;
    /** `values` に足した保存済みのオプション。ジョブの記録に残す。 */
    savedEngineOptions?: Record<string, string[]>;
    onStarted: (jobId: string) => void;
}): JobLauncher {
    const { client } = useToolsRuntime();
    const { toolId, values } = options;
    const validation = useValidation(toolId, values, options.enabled, options.parentJobId);
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<string | null>(null);
    const [startErrorCode, setStartErrorCode] = useState<ToolsErrorCode | null>(null);
    const [unreadableJobId, setUnreadableJobId] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<{ key: string; targets: ConfirmTargets } | null>(null);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const block = runBlock({
        validation,
        pristine: options.pristine,
        blocked: options.blocked,
        starting,
    });

    const start = (confirmedOverwrites: string[], key: string) => {
        if (block !== null || key !== validation.key) return;
        const release = acquireStart(client);
        if (!release) {
            setStartError(t("desktop.toolsPreflight.startPendingMessage"));
            return;
        }
        setStarting(true);
        setStartError(null);
        setStartErrorCode(null);
        setUnreadableJobId(null);
        client
            .startJob({
                toolId,
                values,
                title: options.title,
                confirmedOverwrites,
                uses: {
                    nnueIds: [...options.nnueIds],
                    ...(options.savedEngineOptions && {
                        savedEngineOptions: options.savedEngineOptions,
                    }),
                },
                parentJobId: options.parentJobId,
            })
            .then(
                (started) => {
                    release();
                    // 開き直した画面を、前の画面が出した要求の応答で勝手に移さない。
                    if (mounted.current) options.onStarted(started.job_id);
                },
                (error: unknown) => {
                    release();
                    if (!mounted.current) return;
                    setStartErrorCode(isToolsCommandError(error) ? error.code : null);
                    setUnreadableJobId(
                        isToolsCommandError(error) && error.code === "jobRecordUnreadable"
                            ? error.detail
                            : null,
                    );
                    setStartError(
                        isToolsCommandError(error) && error.code === "overwriteNotConfirmed"
                            ? t("desktop.toolsPreflight.overwriteChangedMessage")
                            : t("desktop.toolsPreflight.startError", {
                                  detail: errorText(error),
                              }),
                    );
                    setStarting(false);
                    setConfirm(null);
                    // 検証の後に出力ができた、などで断られたときに、今の状態で確認を作り直す。
                    validation.revalidate();
                },
            );
    };

    const confirming = confirm !== null && confirm.key === validation.key ? confirm : null;
    return {
        validation,
        block,
        startError,
        startErrorCode,
        unreadableJobId,
        confirming: confirming?.targets ?? null,
        requestRun: () => {
            if (block !== null) return;
            const targets = confirmTargets(
                validation.response?.validation.plan ?? null,
                values,
                options.args,
            );
            if (needsConfirm(targets)) setConfirm({ key: validation.key, targets });
            else start([], validation.key);
        },
        confirmRun: () => {
            if (confirming) start(confirming.targets.paths, confirming.key);
        },
        cancelConfirm: () => setConfirm(null),
    };
}
