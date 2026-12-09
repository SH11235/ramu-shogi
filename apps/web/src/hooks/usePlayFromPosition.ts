import { t } from "@shogi/i18n";
import type { PlayFromPosition } from "@shogi/ui";
import { useNavigate } from "@tanstack/react-router";
import { alertDialog } from "../components/AppDialogs";
import { savePlayHandoff } from "../lib/playHandoff";

/**
 * 棋譜ビューア・観戦・研究ノートの「この局面から対局」。
 * 局面を `/play` へ引き継いで開く（対局は始めず、先後・相手・持ち時間を選べる状態で開く）。
 * 引き継げず `/play` へ移らなかったときは false を返す。
 */
export function usePlayFromPosition(): (position: PlayFromPosition) => boolean {
    const navigate = useNavigate();
    return (position) => {
        if (!savePlayHandoff(position)) {
            void alertDialog({
                title: t("app.playHandoff.errorTitle"),
                description: t("app.playHandoff.storageError"),
            });
            return false;
        }
        void navigate({ to: "/play" });
        return true;
    };
}
