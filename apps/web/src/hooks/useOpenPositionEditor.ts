import { t } from "@shogi/i18n";
import { useNavigate } from "@tanstack/react-router";
import { alertDialog } from "../components/AppDialogs";
import { requestPositionEditor } from "../lib/playHandoff";

/**
 * 研究ノートの「局面を並べて作る」。`/play` を開始局面の編集を開いた状態で開く。並べた局面は、編集の
 * 「研究ノートで調べる」でノートになる。
 */
export function useOpenPositionEditor(): () => void {
    const navigate = useNavigate();
    return () => {
        if (requestPositionEditor()) {
            void navigate({ to: "/play" });
            return;
        }
        void alertDialog({
            title: t("app.positionEditor.openErrorTitle"),
            description: t("app.playHandoff.storageError"),
        });
    };
}
