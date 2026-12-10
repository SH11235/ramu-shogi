import type {
    EngineControllerErrorLog,
    EngineControllerEvent,
    EngineErrorDetails,
} from "@shogi/app-controller";
import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { getEngineErrorInfo } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useState } from "react";
import { Card } from "../../card";
import {
    formatEngineErrorEvent,
    formatEngineErrorMessage,
    formatEngineOperationError,
} from "../../engineOperationMessage";
import { formatEngineEventLog } from "../hooks/formatEngineEvent";
import { engineErrorGuidanceText } from "../utils/engineErrorGuidanceText";

function formatErrorLog({ message, notice, code, event }: EngineControllerErrorLog): string {
    if (event) return formatEngineErrorEvent(event);
    if (!notice) return formatEngineErrorMessage(message, code);
    const side =
        "side" in notice
            ? t(notice.side === "sente" ? "common.senteLabel" : "common.goteLabel")
            : "";
    switch (notice.kind) {
        case "unsubscribeFailed":
            return t("core.engineLog.unsubscribeFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
        case "disposeFailed":
            return t("core.engineLog.disposeFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
        case "analysisDisposeFailed":
            return t("core.engineLog.analysisDisposeFailed", {
                detail: formatEngineOperationError(notice.detail),
            });
        case "analysisDuringMatch":
            return t("core.engineLog.analysisDuringMatch");
        case "noEngine":
            return t("core.engineLog.noEngine");
        case "initializationFailed":
            return t("core.engineLog.initializationFailed", {
                detail: formatEngineOperationError(notice.detail),
            });
        case "loadPositionFailed":
            return t("core.engineLog.loadPositionFailed", {
                detail: formatEngineOperationError(notice.detail),
            });
        case "searchStartFailed":
            return t("core.engineLog.searchStartFailed", {
                detail: formatEngineOperationError(notice.detail),
            });
        case "skillLevelFailed":
            return t("core.engineLog.skillLevelFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
        case "applyThreadsFailed":
            return t("core.engineLog.applyThreadsFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
        case "retrying":
            return t("core.engineLog.retrying", { side });
        case "restarting":
            return t("core.engineLog.restarting", { side });
        case "reinitializeThreadsFailed":
            return t("core.engineLog.reinitializeThreadsFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
        case "retryFailed":
            return t("core.engineLog.retryFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
        case "restartFailed":
            return t("core.engineLog.restartFailed", {
                side,
                detail: formatEngineOperationError(notice.detail),
            });
    }
}

interface EngineLogsPanelProps {
    /** イベントログのリスト */
    eventLogs: EngineControllerEvent[];
    /** エラーログのリスト */
    errorLogs: EngineControllerErrorLog[];
    /** エンジンエラーの詳細情報 */
    engineErrorDetails?: Record<Player, EngineErrorDetails | null>;
    /** リトライコールバック */
    onRetry?: (side: Player) => void;
    /** リトライ中かどうか */
    isRetrying?: Record<Player, boolean>;
}

/** 個別エラー詳細表示コンポーネント */
function ErrorDetailSection({
    side,
    error,
    onRetry,
    isRetrying,
}: {
    side: Player;
    error: EngineErrorDetails;
    onRetry?: (side: Player) => void;
    isRetrying?: boolean;
}): ReactElement | null {
    const [showDetails, setShowDetails] = useState(false);
    const errorInfo = getEngineErrorInfo(error.errorCode);
    const guidance = engineErrorGuidanceText(errorInfo.kind);

    return (
        <div className="mb-2 rounded-md bg-background p-3">
            {/* ヘッダー: 側面とメインメッセージ */}
            <div className="mb-2 flex items-center gap-2">
                <span
                    className={cn(
                        "rounded px-2 py-0.5 text-xs font-semibold",
                        side === "sente"
                            ? "bg-foreground text-background"
                            : "bg-muted text-wafuu-sumi",
                    )}
                >
                    {side === "sente" ? t("common.senteLabel") : t("common.goteLabel")}
                </span>
                <span className="text-sm font-semibold">{guidance.message}</span>
            </div>

            {/* 考えられる原因 */}
            <div className="mb-2">
                <div className="mb-1 text-xs text-wafuu-sumi-light">
                    {t("match.engineLogs.causesHeading")}
                </div>
                <ul className="list-disc pl-4 text-xs">
                    {guidance.causes.map((cause) => (
                        <li key={cause} className="mb-0.5">
                            {cause}
                        </li>
                    ))}
                </ul>
            </div>

            {/* 対処法 */}
            <div className="mb-3">
                <div className="mb-1 text-xs text-wafuu-sumi-light">
                    {t("match.engineLogs.solutionsHeading")}
                </div>
                <ul className="list-disc pl-4 text-xs">
                    {guidance.solutions.map((solution) => (
                        <li key={solution} className="mb-0.5">
                            {solution}
                        </li>
                    ))}
                </ul>
            </div>

            {/* アクションボタン */}
            <div className="flex items-center gap-2">
                {errorInfo.canRetry && onRetry && (
                    <button
                        type="button"
                        onClick={() => onRetry(side)}
                        disabled={isRetrying}
                        className={cn(
                            "rounded-md px-4 py-2 text-sm font-medium text-primary-foreground",
                            isRetrying
                                ? "cursor-not-allowed bg-muted opacity-60"
                                : "cursor-pointer bg-primary",
                        )}
                    >
                        {isRetrying
                            ? t("match.engineLogs.retryingButton")
                            : t("common.retryButton")}
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => setShowDetails(!showDetails)}
                    className="rounded-md border border-border bg-transparent px-3 py-2 text-xs text-wafuu-sumi-light hover:text-wafuu-sumi"
                >
                    {showDetails
                        ? t("match.engineLogs.hideDetailsButton")
                        : t("match.engineLogs.showDetailsButton")}
                </button>
            </div>

            {/* 技術的な詳細（折りたたみ） */}
            {showDetails && (
                <div className="mt-3 rounded bg-muted p-2 text-xs font-mono">
                    <div>
                        {t("match.engineLogs.errorCodeValue", {
                            value: error.errorCode ?? "UNKNOWN",
                        })}
                    </div>
                    {error.errorMessage && (
                        <div>
                            {t("match.engineLogs.errorMessageValue", {
                                value: formatEngineErrorMessage(
                                    error.errorMessage,
                                    error.errorCode,
                                ),
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export function EngineLogsPanel({
    eventLogs,
    errorLogs,
    engineErrorDetails,
    onRetry,
    isRetrying,
}: EngineLogsPanelProps): ReactElement {
    const hasActiveError =
        engineErrorDetails?.sente?.hasError || engineErrorDetails?.gote?.hasError;

    return (
        <Card
            elevation="floating"
            className={cn("w-full p-3", hasActiveError && "border-2 border-destructive")}
        >
            <div className="mb-1.5 font-bold">{t("match.engineLogs.heading")}</div>

            {hasActiveError && (
                <div className="mb-2 rounded-md border border-destructive bg-destructive/10 p-3">
                    <div className="mb-3 flex items-center gap-2 text-base font-semibold text-destructive">
                        <span className="text-lg">⚠️</span>
                        {t("match.engineLogs.errorHeading")}
                    </div>

                    {(["sente", "gote"] as const).map((side) => {
                        const error = engineErrorDetails?.[side];
                        if (!error?.hasError) return null;
                        return (
                            <ErrorDetailSection
                                key={side}
                                side={side}
                                error={error}
                                onRetry={onRetry}
                                isRetrying={isRetrying?.[side]}
                            />
                        );
                    })}
                </div>
            )}

            <ul className="flex max-h-[160px] flex-col gap-1 overflow-auto">
                {eventLogs.map((log) => (
                    <li key={log.id} className="font-mono text-xs">
                        {formatEngineEventLog(log)}
                    </li>
                ))}
            </ul>
            {errorLogs.length ? (
                <div className="mt-2 text-xs text-destructive">{formatErrorLog(errorLogs[0])}</div>
            ) : null}
        </Card>
    );
}
