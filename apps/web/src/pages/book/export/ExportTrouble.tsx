import { parseStudySfen } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { pickBookFile } from "../open/pickFile";
import { plyForTurn } from "../view";
import { useBookViewer } from "../viewer/context";
import { ExportFrame } from "./ExportFrame";
import { type ExportFailure, failureView } from "./failure";

/** 書き出し直しても直らない失敗。何が起きたかと、次の一手を 1 つ出す。 */
export function ExportTrouble({ failure }: { failure: ExportFailure }) {
    const { book, layout, actions } = useBookViewer();
    const { position } = failure;
    const { text, recovery } = failureView(failure);

    function showPosition(sfen: string) {
        const startPly = plyForTurn(0, parseStudySfen(sfen).turn);
        actions.open({ start: sfen, startPly, moves: [] }, "book");
        // 盤と欄が並ばない幅では、欄を閉じないと盤が見えない。
        if (layout.kind === "phone") actions.setPanel("moves");
    }

    async function chooseAgain() {
        const picked = await pickBookFile();
        if (!picked) return;
        await actions.openBook({ kind: "recent", id: book.id, ...picked }, { keepView: true });
    }

    const step =
        recovery === "reload"
            ? { label: t("bookPage.viewer.reload"), onSelect: () => location.reload() }
            : recovery === "chooseAgain"
              ? { label: t("bookPage.export.chooseAgain"), onSelect: () => void chooseAgain() }
              : position !== undefined && {
                    label: t("bookPage.export.showPosition"),
                    onSelect: () => showPosition(position),
                };
    return (
        <ExportFrame alert text={t(text)}>
            {step && (
                <Button className="max-md:flex-1" onClick={step.onSelect}>
                    {step.label}
                </Button>
            )}
        </ExportFrame>
    );
}
