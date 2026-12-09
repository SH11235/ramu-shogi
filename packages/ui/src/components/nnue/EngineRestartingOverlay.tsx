import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Spinner } from "../spinner";

interface EngineRestartingOverlayProps {
    /** 表示するかどうか */
    visible: boolean;
}

/**
 * エンジン再起動中オーバーレイ
 */
export function EngineRestartingOverlay({
    visible,
}: EngineRestartingOverlayProps): ReactElement | null {
    if (!visible) return null;

    return (
        <div className="fixed inset-0 z-blocking flex flex-col items-center justify-center gap-4 bg-overlay">
            <div className="flex flex-col items-center gap-4 rounded-lg bg-card px-12 py-8 shadow-panel">
                <Spinner size="xl" label={t("engine.restart.spinnerLabel")} />
                <div className="text-base font-medium text-wafuu-sumi">
                    {t("engine.restart.progressMessage")}
                </div>
                <div className="text-sm text-wafuu-sumi-light">
                    {t("engine.restart.waitMessage")}
                </div>
            </div>
        </div>
    );
}
