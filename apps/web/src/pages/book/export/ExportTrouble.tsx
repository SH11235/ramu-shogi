import { parseStudySfen } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { Button } from "@shogi/ui/primitives/button";
import { pickBookFile } from "../open/pickFile";
import { plyForTurn } from "../view";
import { useBookViewer } from "../viewer/context";
import { type ExportFailure, type ExportRecovery, failureView } from "./failure";

type TroubleRecovery = Exclude<ExportRecovery, "elsewhere" | "again">;

const recoveryOf = ({ code, position }: ExportFailure): ExportRecovery => {
    const { recovery } = failureView({ code });
    // 局面が分からなければ、原因になりうる足した手を見てもらう。
    return recovery === "showPosition" && position === undefined ? "showAdded" : recovery;
};

/** 作る場所を替えても直らない失敗。 */
export const isTrouble = (failure: ExportFailure) =>
    !["elsewhere", "again"].includes(recoveryOf(failure));

const NO_MARKS: ReadonlySet<string> = new Set();

/** 何が起きたかと、次の一手を 1 つ出す。 */
export function ExportTrouble({ failure }: { failure: ExportFailure }) {
    const { book, layout, view, actions } = useBookViewer();
    const { position } = failure;

    function showPosition() {
        if (position === undefined) return;
        const startPly = plyForTurn(0, parseStudySfen(position).turn);
        actions.open({ start: position, startPly, moves: [] }, "book");
        // 盤と欄が並ばない幅では、欄を閉じないと盤が見えない。
        if (layout.kind === "phone") actions.setPanel("moves");
    }

    async function chooseAgain() {
        const picked = await pickBookFile();
        if (!picked) return;
        await actions.openBook({ kind: "recent", id: book.id, ...picked }, { keepView: true });
    }

    const steps: Record<TroubleRecovery, { label: string; onSelect: () => void }> = {
        showPosition: { label: t("bookPage.export.showPosition"), onSelect: showPosition },
        showAdded: {
            label: t("bookPage.export.showAdded"),
            onSelect: () => actions.setPanel("added"),
        },
        chooseAgain: {
            label: t("bookPage.export.chooseAgain"),
            onSelect: () => void chooseAgain(),
        },
        reload: { label: t("bookPage.viewer.reload"), onSelect: () => location.reload() },
    };
    const step = steps[recoveryOf(failure) as TroubleRecovery];
    return (
        <div className="flex flex-col items-start gap-3 border-t border-border pt-4">
            <p role="alert">{t(failureView(failure).text)}</p>
            {position !== undefined && (
                <BookMiniBoard
                    sfen={position}
                    cellSize={16}
                    marked={NO_MARKS}
                    flipBoard={view.flipped}
                />
            )}
            <Button onClick={step.onSelect}>{step.label}</Button>
        </div>
    );
}
