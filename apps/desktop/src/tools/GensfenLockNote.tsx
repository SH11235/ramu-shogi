import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui";
import { type ReactElement, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";

/** 出力先の lock が残っていて始められなかったときに、ツールが標準エラーに出す文。 */
const LOCKED_LOG_TEXT = "is locked by another gensfen process";

export function hasLockedLog(stderrTail: string): boolean {
    return stderrTail.includes(LOCKED_LOG_TEXT);
}

/**
 * 教師の生成の出力先に lock が残ったときの案内。lock を外す操作は置かず、何が起きていて、
 * 利用者が何を確かめて何を消せばよいかを文で言う。
 */
export function GensfenLockNote({
    certain,
    jobId,
    outDir,
}: {
    /** 残っていると分かっている (lock で始められなかった記録がある) か、かもしれないか。 */
    certain: boolean;
    /** 出力先を開くのに使う、そのフォルダを出力に持つジョブ。 */
    jobId: string | null;
    outDir: string | null;
}): ReactElement {
    const { client } = useToolsRuntime();
    const [revealError, setRevealError] = useState<string | null>(null);
    return (
        <div
            role="note"
            className="flex flex-col items-start gap-2 border-l-2 border-l-status-warning pl-3"
        >
            <p className="text-sm font-semibold text-status-warning">
                {t(
                    certain
                        ? "desktop.toolsGensfen.lockLeftTitle"
                        : "desktop.toolsGensfen.lockMaybeTitle",
                )}
            </p>
            <p className="text-sm text-wafuu-sumi">{t("desktop.toolsGensfen.lockMessage")}</p>
            {jobId !== null && outDir !== null && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                        setRevealError(null);
                        client
                            .revealPath(jobId, "artifact", outDir)
                            .catch((error: unknown) => setRevealError(errorText(error)));
                    }}
                >
                    {t("desktop.toolsGensfen.openOutDirButton")}
                </Button>
            )}
            {revealError && (
                <p role="alert" className="text-xs text-destructive">
                    {t("desktop.toolsJob.revealError", { detail: revealError })}
                </p>
            )}
        </div>
    );
}
