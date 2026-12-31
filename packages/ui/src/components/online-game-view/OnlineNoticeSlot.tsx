import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { connectionLostText } from "../connection-lost-notice";
import type { GameConnection } from "./useOnlineGameRoom";

interface NoticeSource {
    connection: GameConnection;
    /** 終局した後は、自分の接続の案内を出さない */
    isGameOver: boolean;
    /** 画面を開いたときの局面を読み込めなかった */
    loadFailed: boolean;
    /** サーバーに拒否された操作の案内 */
    commandNotice: string | null;
    checkmateRejected: boolean;
    /** 自分の待ったの申請が、相手の応答を待っている */
    takebackPending: boolean;
    takebackOutcome: "declined" | "noResponse" | null;
    onCancelTakeback: () => void;
    onExit?: () => void;
}

interface Notice {
    text: string;
    /** 利用者の対処が要る知らせ */
    urgent: boolean;
    action?: { label: string; onClick: () => void };
}

/** 枠は 1 つなので、重なったら対処しないと先へ進めないものから 1 つだけ選ぶ */
function selectNotice({
    connection,
    isGameOver,
    loadFailed,
    commandNotice,
    checkmateRejected,
    takebackPending,
    takebackOutcome,
    onCancelTakeback,
    onExit,
}: NoticeSource): Notice | null {
    if (!isGameOver) {
        const reload = {
            label: t("common.reloadButton"),
            onClick: () => window.location.reload(),
        };
        if (connection.state === "rejected") {
            // 戻り先を渡されていなければ、終局していても再読み込みで画面を出し直してもらう
            return connection.finished && onExit
                ? {
                      text: connectionLostText("finished"),
                      urgent: true,
                      action: { label: t("onlineGame.navigation.homeButton"), onClick: onExit },
                  }
                : {
                      text: connectionLostText(connection.finished ? "reload" : "session"),
                      urgent: true,
                      action: reload,
                  };
        }
        if (connection.state === "lost") {
            return {
                text: connectionLostText(connection.canResume ? "seat" : "reload"),
                urgent: true,
                action: reload,
            };
        }
        if (connection.state === "reconnecting") {
            return { text: t("onlineGame.connection.reconnectingMessage"), urgent: false };
        }
    }
    if (loadFailed) return { text: t("onlineGame.match.positionLoadError"), urgent: true };
    if (commandNotice) return { text: commandNotice, urgent: true };
    if (checkmateRejected) {
        return { text: t("onlineGame.notice.checkmateNotConfirmed"), urgent: true };
    }
    if (takebackPending) {
        return {
            text: t("onlineGame.notice.takebackRequestedMessage"),
            urgent: false,
            action: {
                label: t("onlineGame.takeback.withdrawButton"),
                onClick: onCancelTakeback,
            },
        };
    }
    if (takebackOutcome) {
        return {
            text: t(
                takebackOutcome === "declined"
                    ? "onlineGame.notice.takebackDeclinedMessage"
                    : "onlineGame.notice.takebackNoResponseMessage",
            ),
            urgent: false,
        };
    }
    return null;
}

/**
 * 操作の上に置く、高さを固定した枠。知らせが無い間は children（手送り・解析の帯）を出し、知らせの
 * 出し入れで盤も操作も動かさない。
 */
export function OnlineNoticeSlot({
    layout,
    className,
    children,
    ...source
}: NoticeSource & {
    /** row は高さ 40px の 1 行、grid は盤の横の狭い列（文の下にボタン） */
    layout: "row" | "grid";
    className?: string;
    children?: ReactNode;
}): ReactElement {
    const notice = selectNotice(source);
    const text = notice && (
        <p
            className={cn(
                "flex min-h-0 min-w-0 flex-1 items-center rounded-md bg-muted px-2 text-xs leading-4 [word-break:auto-phrase]",
                notice.urgent ? "text-destructive" : "text-wafuu-sumi",
            )}
        >
            {notice.text}
        </p>
    );
    return (
        <div
            data-notice-slot=""
            className={cn("flex w-full shrink-0 gap-1", layout === "grid" && "flex-col", className)}
        >
            {/* 読み上げは、要素が先にあって中身が変わったときに働く。空の間は並びの間隔も取らせない */}
            <div role="status" className="flex min-h-0 min-w-0 flex-1 empty:absolute">
                {!notice?.urgent && text}
            </div>
            {notice?.urgent && (
                // 別の知らせに替わったら要素ごと作り直し、差し込みとして読み上げさせる
                <div key={notice.text} role="alert" className="flex min-h-0 min-w-0 flex-1">
                    {text}
                </div>
            )}
            {notice?.action && (
                <button
                    type="button"
                    onClick={notice.action.onClick}
                    className={cn(
                        "shrink-0 whitespace-nowrap rounded-md border border-border bg-background px-3 text-xs font-medium text-wafuu-sumi hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        layout === "grid" && "h-9",
                    )}
                >
                    {notice.action.label}
                </button>
            )}
            {!notice && children && <div className="min-h-0 min-w-0 flex-1">{children}</div>}
        </div>
    );
}
