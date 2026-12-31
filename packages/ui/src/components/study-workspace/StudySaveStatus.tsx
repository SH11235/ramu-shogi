/**
 * 保存の状態の表示。
 *
 * 画面上部に小さく出す（`StudySaveIndicator`）。利用者が何かしないと成果がクラウドに届かないとき・
 * 失われうるとき（`studySaveProblem`）も行は足さず、同じ場所を注意の色のボタンに替え、押すと理由と
 * 操作を出す（行を足すと、画面の高さから決めている盤の大きさが変わるため）。
 */

import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import {
    AlertIcon,
    ChevronDownIcon,
    CloudCheckIcon,
    CloudUploadIcon,
    DeviceIcon,
} from "./StudyIcons";

/**
 * 保存の状態。`@shogi/study-client` の `StudySaveStatus` をそのまま渡せる形にしている
 * （ui は study-client に依存しないので、使う項目だけを構造で受ける）。
 */
export interface StudyWorkspaceSaveStatus {
    state: "local" | "pending" | "synced" | "limit_exceeded" | "error";
    /** `local` / `error` の理由（`anonymous` / `signed_out` / `other_account` / `storage_*` / `deleted_remotely` / `rejected`）。 */
    reason: string | null;
    /** `limit_exceeded` のとき、超えた上限の名前。 */
    limit: string | null;
    /** 通信の失敗などで再送を待っている。 */
    retrying: boolean;
    /** 同じ送信が続けて失敗し、再送の間隔を空けている（サーバーが受け付けられない状態が続いている）。 */
    stalled?: boolean;
}

/** 上限の名前（サーバーの `LIMIT_EXCEEDED` の `limit`）を利用者向けの言葉にする。 */
const LIMIT_TEXT: Partial<Record<string, SimpleMessageId>> = {
    studiesPerUser: "study.saveStatus.studiesLimitLabel",
    nodesPerStudy: "study.saveStatus.nodesLimitLabel",
    lineLength: "study.saveStatus.lineLimitLabel",
    layersPerStudy: "study.saveStatus.layersLimitLabel",
    treeBytes: "study.saveStatus.treeSizeLimitLabel",
    aliasesPerLayer: "study.saveStatus.aliasesLimitLabel",
    layerResultsBytes: "study.saveStatus.resultSizeLimitLabel",
    commentBytes: "study.saveStatus.commentSizeLimitLabel",
    titleLength: "study.saveStatus.titleLengthLimitLabel",
};

interface IndicatorView {
    icon: ReactElement;
    text: string;
    /** 目立たせる（利用者の対応が要る）。 */
    attention: boolean;
}

function indicatorView(status: StudyWorkspaceSaveStatus): IndicatorView {
    switch (status.state) {
        case "synced":
            return {
                icon: <CloudCheckIcon />,
                text: t("study.saveStatus.cloudSavedLabel"),
                attention: false,
            };
        case "pending":
            if (status.stalled) {
                return {
                    icon: <AlertIcon />,
                    text: t("study.saveStatus.cloudUnsavedLabel"),
                    attention: true,
                };
            }
            return {
                icon: <CloudUploadIcon />,
                text: status.retrying
                    ? t("study.saveStatus.cloudRetryingLabel")
                    : t("study.saveStatus.cloudSavingLabel"),
                attention: false,
            };
        case "limit_exceeded":
            return {
                icon: <AlertIcon />,
                text: t("study.saveStatus.cloudLimitLabel"),
                attention: true,
            };
        case "error":
            return {
                icon: <AlertIcon />,
                text:
                    status.reason === "deleted_remotely"
                        ? t("study.saveStatus.deletedLabel")
                        : t("study.saveStatus.failedLabel"),
                attention: true,
            };
        default:
            return {
                icon: <DeviceIcon />,
                text: t("study.saveStatus.browserSavedLabel"),
                attention: false,
            };
    }
}

interface StudySaveIndicatorProps {
    status: StudyWorkspaceSaveStatus;
    /** ログインへ進む（未ログインのときの案内に使う）。 */
    onLogin?: () => void;
    /**
     * 保存先がこの端末だけの環境（ログインの仕組みが無い Desktop）。「この端末に保存済み」と出し、
     * ログインの案内は出さない。
     */
    localOnly?: boolean;
    /** 対応が要る保存の問題。渡すと、状態の文を、理由と操作を出すボタンにする。 */
    problem?: StudySaveProblem | null;
    /** 保存できていないコメントの書きかけがある。渡すと状態の代わりに出し、押すとその欄を開く。 */
    onOpenUnsavedComment?: () => void;
    className?: string;
}

/** 保存の状態（1 行、控えめ）。未ログインのときは「ログインするとクラウドにも保存できます」を添える。 */
export function StudySaveIndicator({
    status,
    onLogin,
    localOnly = false,
    problem = null,
    onOpenUnsavedComment,
    className,
}: StudySaveIndicatorProps): ReactElement {
    const base = indicatorView(status);
    const view =
        localOnly && status.state === "local"
            ? { ...base, text: t("study.saveStatus.deviceSavedLabel") }
            : base;
    const loginText =
        localOnly || status.state !== "local"
            ? null
            : status.reason === "anonymous"
              ? t("study.saveStatus.anonymousTooltip")
              : status.reason === "signed_out"
                ? t("study.saveStatus.signedOutTooltip")
                : null;
    if (problem) {
        return (
            <StudyStatusDetails label={view.text} tone={problem.tone} className={className}>
                <p>{problem.text}</p>
                {problem.action && <ProblemButton action={problem.action} />}
            </StudyStatusDetails>
        );
    }
    // ノートそのものの保存の失敗を先に出す。
    if (onOpenUnsavedComment && !view.attention) {
        return (
            <button
                type="button"
                onClick={onOpenUnsavedComment}
                className={cn(STATUS_BUTTON_CLASS, "text-status-warning", className)}
            >
                <AlertIcon />
                {t("study.comment.unsavedLabel")}
            </button>
        );
    }
    return (
        <div
            className={cn(
                "flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-xs",
                view.attention ? "text-destructive" : "text-wafuu-sumi-light",
                className,
            )}
        >
            <output
                className="flex items-center gap-1"
                aria-label={t("study.saveStatus.statusLabel", { status: view.text })}
            >
                {view.icon}
                <span>{view.text}</span>
            </output>
            {loginText && <span aria-hidden="true">・</span>}
            {loginText &&
                (onLogin ? (
                    <button
                        type="button"
                        onClick={onLogin}
                        // 押せる範囲を上下に広げる。上は、すぐ上の段のボタンに重ならない分（4px）だけ。
                        className="relative rounded-sm text-wafuu-ai underline underline-offset-2 after:absolute after:inset-x-0 after:-bottom-2.5 after:-top-1 hover:text-wafuu-ai-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {loginText}
                    </button>
                ) : (
                    <span>{loginText}</span>
                ))}
        </div>
    );
}

const saveStripAction = (status: StudyWorkspaceSaveStatus, localOnly: boolean): string | null => {
    if (localOnly || status.state !== "local") return null;
    if (status.reason === "anonymous") return t("study.saveStatus.signInToSyncButton");
    if (status.reason === "signed_out") return t("study.saveStatus.signInToResumeButton");
    return null;
};

/**
 * スマートフォンで、保存先がこのブラウザだけのとき（未ログイン・ログインが切れた）に、表示の切り替えの
 * 下へ出す 1 行の帯。上部の小さな表示を置けない狭い画面でも、クラウドに保存されていないことと
 * ログインの入口を見落とさないようにする。クラウドに保存できている間は出さない。
 */
export function StudySaveStrip({
    status,
    onLogin,
    localOnly = false,
}: Pick<StudySaveIndicatorProps, "status" | "onLogin" | "localOnly">): ReactElement | null {
    const action = saveStripAction(status, localOnly);
    if (action === null) return null;
    return (
        <div className="flex h-6 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-wafuu-washi-warm text-xs text-wafuu-sumi-light">
            <output
                className="flex items-center gap-1"
                aria-label={t("study.saveStatus.browserOnlyStatusLabel")}
            >
                <DeviceIcon className="h-3.5 w-3.5" />
                <span>{t("study.saveStatus.browserOnlyLabel")}</span>
            </output>
            {onLogin ? (
                <button
                    type="button"
                    onClick={onLogin}
                    className="relative rounded-sm text-wafuu-ai underline underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1.5 hover:text-wafuu-ai-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {action}
                </button>
            ) : (
                <span>{action}</span>
            )}
        </div>
    );
}

/** 対応が要る保存の問題。 */
export interface StudySaveProblem {
    tone: "error" | "warning";
    text: string;
    action?: { label: string; run: () => void };
}

interface StudySaveProblemOptions {
    /** 止まっている送信をもう一度試す。 */
    onRetry?: () => void;
    /** このブラウザからもノートを消す（他の端末で削除されたとき）。 */
    onDiscard?: () => void;
    /** 保存先がこの端末だけの環境（Desktop）。保存に失敗したときの文言を「端末」にする。 */
    localOnly?: boolean;
}

/** 対応が要る保存の問題と、その場でできる操作。無ければ null。 */
export function studySaveProblem(
    status: StudyWorkspaceSaveStatus,
    { onRetry, onDiscard, localOnly = false }: StudySaveProblemOptions = {},
): StudySaveProblem | null {
    const retry = onRetry ? { label: t("study.saveStatus.retryButton"), run: onRetry } : undefined;
    if (status.state === "limit_exceeded") {
        const limitId = status.limit ? LIMIT_TEXT[status.limit] : undefined;
        return {
            tone: "warning",
            text: t("study.saveStatus.cloudLimitNotice", {
                limit: t(limitId ?? "study.saveStatus.genericLimitLabel"),
            }),
            action: retry,
        };
    }
    if (status.state === "pending" && status.stalled) {
        return { tone: "warning", text: t("study.saveStatus.cloudRetryNotice"), action: retry };
    }
    if (status.state === "local" && status.reason === "other_account") {
        return { tone: "warning", text: t("study.saveStatus.accountMismatchNotice") };
    }
    if (status.state !== "error") return null;
    switch (status.reason) {
        case "deleted_remotely":
            return {
                tone: "error",
                text: t("study.saveStatus.deletedRemotelyNotice"),
                action: onDiscard
                    ? { label: t("study.saveStatus.discardLocalButton"), run: onDiscard }
                    : undefined,
            };
        case "storage_quota":
            return {
                tone: "error",
                text: t("study.saveStatus.storageFullNotice", {
                    storage: localOnly ? "device" : "browser",
                }),
            };
        case "storage_unavailable":
            return {
                tone: "error",
                text: localOnly
                    ? t("study.saveStatus.deviceUnavailableNotice")
                    : t("study.saveStatus.browserUnavailableNotice"),
            };
        case "storage_failed":
            return {
                tone: "error",
                text: t("study.saveStatus.storageFailedNotice", {
                    storage: localOnly ? "device" : "browser",
                }),
            };
        default:
            return { tone: "error", text: t("study.saveStatus.cloudFailedNotice"), action: retry };
    }
}

const STATUS_BUTTON_CLASS =
    "relative inline-flex min-w-0 shrink-0 items-center gap-1 rounded-sm text-xs font-medium underline underline-offset-2 after:absolute after:inset-x-0 after:-bottom-2.5 after:-top-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** 出典・保存先の行に置く短い注意。押すと、行の高さを変えずに詳しい内容を重ねて出す。 */
export function StudyStatusDetails({
    label,
    tone,
    className,
    children,
}: {
    label: string;
    tone: StudySaveProblem["tone"];
    className?: string;
    children: ReactNode;
}): ReactElement {
    return (
        <Popover>
            <PopoverTrigger
                className={cn(
                    STATUS_BUTTON_CLASS,
                    tone === "error" ? "text-destructive" : "text-status-warning",
                    className,
                )}
            >
                <AlertIcon />
                {label}
                <ChevronDownIcon className="h-3 w-3" />
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="flex w-80 flex-col items-start gap-2 p-3 text-sm"
            >
                {children}
            </PopoverContent>
        </Popover>
    );
}

/** スマートフォンの「操作」の一覧の先頭に出す、対応が要る保存の問題。 */
export function StudySaveProblemBlock({
    problem,
    onAction,
    className,
}: {
    problem: StudySaveProblem;
    /** 操作の前に一覧を閉じる。 */
    onAction: (run: () => void) => void;
    className?: string;
}): ReactElement {
    const { action } = problem;
    return (
        <div
            className={cn(
                "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
                problem.tone === "error"
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-status-warning-border bg-status-warning-bg text-status-warning",
                className,
            )}
        >
            <AlertIcon />
            <p className="min-w-0 flex-1">{problem.text}</p>
            {action && <ProblemButton action={{ ...action, run: () => onAction(action.run) }} />}
        </div>
    );
}

function ProblemButton({
    action,
}: {
    action: NonNullable<StudySaveProblem["action"]>;
}): ReactElement {
    return (
        <button
            type="button"
            onClick={action.run}
            className="min-h-9 shrink-0 rounded-md border border-current px-3 py-1 text-xs font-medium transition-colors hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            {action.label}
        </button>
    );
}
