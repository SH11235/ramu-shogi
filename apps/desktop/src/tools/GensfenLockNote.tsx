import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui";
import { type ReactElement, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";

/** 出力先に前の実行の印が残っていて始められなかったときに、ツールが出す文 (標準エラーと検証のエラー)。 */
const LOCKED_LOG_TEXT = "is locked by another gensfen process";

export function hasLockedLog(stderrTail: string): boolean {
    return stderrTail.includes(LOCKED_LOG_TEXT);
}

/**
 * 教師の生成の出力先に、前の実行の印が残っていて始められなかったときの案内。続きからの実行では
 * ふつう自動で外れるので、外れなかったときにだけ出す。手で消すのは、ほかに同じ出力先で動いている
 * 生成が無いと確かめた後の、最後の手段として伝える。
 */
export function GensfenLockNote({
    jobId,
    outDir,
}: {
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
                {t("desktop.toolsGensfen.lockLeftTitle")}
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
