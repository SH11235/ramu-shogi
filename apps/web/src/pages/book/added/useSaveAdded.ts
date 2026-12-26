import { t } from "@shogi/i18n";
import { saveFailureText } from "../export/saveFailure";
import { saveAdded } from "../export/useAddedFile";
import { useBookViewer } from "../viewer/context";

/** 足した手をファイルに保存し、結果を知らせる。 */
export function useSaveAdded() {
    const { book, actions } = useBookViewer();
    return async () => {
        const saved = await saveAdded(book);
        if (!saved) return;
        const { name, result, confirm } = saved;
        if (result === "saved") {
            actions.notify({ message: t("bookPage.export.savedAs", { name }) });
        } else if (result === "downloaded") {
            actions.notify({
                message: t("bookPage.export.downloadStarted"),
                action: {
                    label: t("bookPage.export.confirmSaved"),
                    onSelect: () => void confirm?.(),
                },
                persistent: true,
            });
        } else {
            actions.notify({ message: saveFailureText(result) });
        }
    };
}
