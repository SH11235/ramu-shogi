import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";

/**
 * seat: 再読み込みすると保存済みのトークンで対局者の席へ戻れる
 * reload: 席へは戻れないが、再読み込みすれば見直せる
 * session: サーバーが席への復帰を拒んだ
 * finished: 切断している間に終局した。終局した部屋へは参加し直せないので、再読み込みでなく
 * 対局画面の終局後と同じくトップへ戻る導線を出す
 */
type ConnectionLostNoticeProps = { className?: string } & (
    | { reason: "seat" | "reload" | "session"; onExit?: never }
    | { reason: "finished"; onExit: () => void }
);

const MESSAGES: Record<ConnectionLostNoticeProps["reason"], SimpleMessageId> = {
    seat: "onlineGame.connectionLost.seatMessage",
    reload: "onlineGame.connectionLost.reloadMessage",
    session: "onlineGame.connectionLost.sessionMessage",
    finished: "onlineGame.connectionLost.finishedMessage",
};

/** 接続を失ったことの文。対局画面では、高さを固定した知らせの枠にこの文だけを出す */
export function connectionLostText(reason: ConnectionLostNoticeProps["reason"]): string {
    return t(MESSAGES[reason]);
}

const BUTTON_CLASS =
    "rounded-md bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground shadow-sm hover:bg-secondary/80 transition-colors";

export function ConnectionLostNotice(props: ConnectionLostNoticeProps): ReactElement {
    return (
        <div
            role="alert"
            className={cn(
                "flex flex-col gap-3 rounded-lg border border-border bg-card p-4",
                props.className,
            )}
        >
            <p className="text-sm text-wafuu-sumi">{connectionLostText(props.reason)}</p>
            {props.reason === "finished" ? (
                <button type="button" onClick={props.onExit} className={BUTTON_CLASS}>
                    {t("onlineGame.navigation.homeButton")}
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className={BUTTON_CLASS}
                >
                    {t("common.reloadButton")}
                </button>
            )}
        </div>
    );
}
