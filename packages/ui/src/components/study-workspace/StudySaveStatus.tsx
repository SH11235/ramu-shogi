/**
 * 保存の状態の表示。
 *
 * ふだんは画面上部に小さく出すだけ（`StudySaveIndicator`）。利用者が何かしないと成果が
 * クラウドに届かないとき・失われうるときだけ、帯で目立たせる（`StudySaveNotice`）。
 */

import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { AlertIcon, CloudCheckIcon, CloudUploadIcon, DeviceIcon } from "./StudyIcons";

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
    className?: string;
}

/** 保存の状態（1 行、控えめ）。未ログインのときは「ログインするとクラウドにも保存できます」を添える。 */
export function StudySaveIndicator({
    status,
    onLogin,
    localOnly = false,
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
 * ログインの入口を見落とさないようにする。クラウドに保存できている間と、帯の案内（`StudySaveNotice`）を
 * 出すときは出さない。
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

interface StudySaveNoticeProps {
    status: StudyWorkspaceSaveStatus;
    /** 止まっている送信をもう一度試す。 */
    onRetry?: () => void;
    /** このブラウザからもノートを消す（他の端末で削除されたとき）。 */
    onDiscard?: () => void;
    /** 保存先がこの端末だけの環境（Desktop）。保存に失敗したときの文言を「端末」にする。 */
    localOnly?: boolean;
}

/** 対応が要る保存の問題を帯で出す。問題が無ければ何も出さない。 */
export function StudySaveNotice({
    status,
    onRetry,
    onDiscard,
    localOnly = false,
}: StudySaveNoticeProps): ReactElement | null {
    const notice = ((): { text: string; action?: ReactNode; tone: "error" | "warning" } | null => {
        const retry = onRetry ? (
            <NoticeButton onClick={onRetry}>{t("study.saveStatus.retryButton")}</NoticeButton>
        ) : undefined;
        if (status.state === "limit_exceeded") {
            const limitId = status.limit ? LIMIT_TEXT[status.limit] : undefined;
            const what = t(limitId ?? "study.saveStatus.genericLimitLabel");
            return {
                tone: "warning",
                text: t("study.saveStatus.cloudLimitNotice", { limit: what }),
                action: retry,
            };
        }
        if (status.state === "pending" && status.stalled) {
            return {
                tone: "warning",
                text: t("study.saveStatus.cloudRetryNotice"),
                action: retry,
            };
        }
        if (status.state === "local" && status.reason === "other_account") {
            return {
                tone: "warning",
                text: t("study.saveStatus.accountMismatchNotice"),
            };
        }
        if (status.state !== "error") return null;
        switch (status.reason) {
            case "deleted_remotely":
                return {
                    tone: "error",
                    text: t("study.saveStatus.deletedRemotelyNotice"),
                    action: onDiscard ? (
                        <NoticeButton onClick={onDiscard}>
                            {t("study.saveStatus.discardLocalButton")}
                        </NoticeButton>
                    ) : undefined,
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
                return {
                    tone: "error",
                    text: t("study.saveStatus.cloudFailedNotice"),
                    action: retry,
                };
        }
    })();
    if (!notice) return null;
    return (
        <div
            role={notice.tone === "error" ? "alert" : "status"}
            className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm",
                notice.tone === "error"
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-status-warning-border bg-status-warning-bg text-status-warning",
            )}
        >
            <AlertIcon />
            <p className="min-w-0 flex-1">{notice.text}</p>
            {notice.action}
        </div>
    );
}

function NoticeButton({
    onClick,
    children,
}: {
    onClick: () => void;
    children: ReactNode;
}): ReactElement {
    return (
        <button
            type="button"
            onClick={onClick}
            className="shrink-0 rounded-md border border-current px-3 py-1 text-xs font-medium transition-colors hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            {children}
        </button>
    );
}
