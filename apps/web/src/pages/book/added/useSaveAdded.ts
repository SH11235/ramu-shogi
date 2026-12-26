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
        const { name, result } = saved;
        actions.notify({
            message:
                result === "saved"
                    ? t("bookPage.export.savedAs", { name })
                    : saveFailureText(result),
        });
    };
}
