import { type SimpleMessageId, t } from "@shogi/i18n";
import {
    isToolsCommandError,
    type ToolsErrorCode,
    type ValuesError,
    type ValuesErrorReason,
    valuesErrorOf,
} from "./api";

/** `invalidValues` は理由ごとの文にするので、ここには持たない。 */
const CODE_MESSAGES: Record<
    Exclude<ToolsErrorCode, "invalidValues">,
    { plain: SimpleMessageId } | { withDetail: (detail: string) => string }
> = {
    toolNotFound: { plain: "desktop.toolsError.toolNotFoundMessage" },
    toolUnavailable: { plain: "desktop.toolsError.toolUnavailableMessage" },
    validationFailed: { plain: "desktop.toolsError.validationFailedMessage" },
    validationUnavailable: { plain: "desktop.toolsError.validationUnavailableMessage" },
    overwriteNotConfirmed: {
        withDetail: (detail) => t("desktop.toolsError.overwriteNotConfirmedMessage", { detail }),
    },
    outputConflict: {
        withDetail: (detail) => t("desktop.toolsError.outputConflictMessage", { detail }),
    },
    outputInAppData: {
        withDetail: (detail) => t("desktop.toolsError.outputInAppDataMessage", { detail }),
    },
    nnueNotFound: { plain: "desktop.toolsError.nnueNotFoundMessage" },
    runnerUnavailable: { plain: "desktop.toolsError.runnerUnavailableMessage" },
    jobNotFound: { plain: "desktop.toolsError.jobNotFoundMessage" },
    jobActive: { plain: "desktop.toolsError.jobActiveMessage" },
    resumeUnavailable: { plain: "desktop.toolsError.resumeUnavailableMessage" },
    pathNotInJob: { plain: "desktop.toolsError.pathNotInJobMessage" },
    jobsStillRunning: { plain: "desktop.toolsError.jobsStillRunningMessage" },
    jobRecordUnreadable: {
        withDetail: (detail) => t("desktop.toolsError.jobRecordUnreadableMessage", { detail }),
    },
    outputNotSpecified: { plain: "desktop.toolsError.outputNotSpecifiedMessage" },
    notAMatchJob: { plain: "desktop.toolsError.notAMatchJobMessage" },
    stopFailed: { plain: "desktop.toolsError.stopFailedMessage" },
    appClosing: { plain: "desktop.toolsError.appClosingMessage" },
    io: {
        withDetail: (detail) => t("desktop.toolsError.ioMessage", { detail }),
    },
};

type ValueText = (arg: string, value: string) => string;

const notAllowed: ValueText = (arg) => t("desktop.toolsError.valueNotAllowedMessage", { arg });
const engineMissing: ValueText = (arg) => t("desktop.toolsError.valueEngineMessage", { arg });

const VALUE_MESSAGES: Partial<Record<ValuesErrorReason, ValueText>> = {
    not_absolute: (arg, value) => t("desktop.toolsError.valueNotAbsoluteMessage", { arg, value }),
    unknown_arg: notAllowed,
    not_allowed: notAllowed,
    unavailable: notAllowed,
    invalid_engine_reference: engineMissing,
    engine_unresolved: engineMissing,
};

export interface ErrorTextOptions {
    /** 引数の id を画面のラベルにする。渡さなければ CLI の名前で出す。 */
    argLabel?: (argId: string) => string;
}

function cliName(argId: string): string {
    return `--${argId.replaceAll("_", "-")}`;
}

function valuesErrorText(failure: ValuesError, options: ErrorTextOptions): string {
    const arg = options.argLabel?.(failure.arg) ?? cliName(failure.arg);
    const text = VALUE_MESSAGES[failure.reason];
    if (text) return text(arg, failure.message);
    return t("desktop.toolsError.valueInvalidMessage", { arg, value: failure.message });
}

/**
 * command の失敗を画面の文にする。`code` ごとの文を使い、知らない `code` と command 以外の失敗は
 * 元の文をそのまま出す。
 */
export function errorText(error: unknown, options: ErrorTextOptions = {}): string {
    if (isToolsCommandError(error)) {
        const values = valuesErrorOf(error);
        if (values) return valuesErrorText(values, options);
        const entry = error.code === "invalidValues" ? undefined : CODE_MESSAGES[error.code];
        if (entry && "plain" in entry) return t(entry.plain);
        if (entry) return entry.withDetail(error.detail ?? error.message);
        return error.message;
    }
    if (error instanceof Error) return error.message;
    return typeof error === "string" ? error : String(error);
}

/** `stopFailed` の `detail` が、頼めなかったジョブの id の配列ならそれを返す。 */
export function stopFailedJobIds(error: unknown): string[] | null {
    if (!isToolsCommandError(error) || error.code !== "stopFailed" || error.detail === null) {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(error.detail);
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
            return parsed;
        }
    } catch {
        // 1 件の停止の失敗では、detail は理由の文。
    }
    return null;
}
