import { formatNumber, t } from "@shogi/i18n";
import { BookScore } from "@shogi/ui/components/book/BookText";
import { useMediaQuery } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useState } from "react";
import { SAMPLE_ID } from "../sample";
import { useBookViewer } from "../viewer/context";
import { addedRows } from "./addedRows";
import { CommandSteps, SavedNote } from "./CommandSteps";
import { outputNames } from "./command";
import { ExportFrame } from "./ExportFrame";
import { ExportPlaces } from "./ExportPlaces";
import { ExportTrouble, isTrouble } from "./ExportTrouble";
import { type ExportFailure, failureView } from "./failure";
import { choosePlace, type ExportPlace } from "./places";
import { StoredBooksButton } from "./StoredBooksButton";
import { useAddedFile } from "./useAddedFile";
import { useEstimate } from "./useEstimate";

const SHOWN_ROWS = 3;

/** 新しい定跡に入る足した手。 */
function AddedMoves() {
    const { groups, moves } = useBookViewer().state.additions;
    const notation = useMoveDisplayNotation();
    if (moves === 0) return null;
    const shown = addedRows(groups, notation, SHOWN_ROWS);
    return (
        <ul className="border-t border-border">
            {shown.map(({ key, at, move, value }) => (
                <li
                    key={key}
                    className="flex min-h-14 items-center justify-between gap-3 border-b border-border"
                >
                    <span className="flex min-w-0 flex-col">
                        <span className="text-xs text-wafuu-sumi-light">{at}</span>
                        <span className="text-base">{move}</span>
                    </span>
                    {value !== null && <BookScore value={value} />}
                </li>
            ))}
            {moves > shown.length && (
                <li className="flex min-h-10 items-center text-wafuu-sumi-light">
                    {t("bookPage.export.more", { n: formatNumber(moves - shown.length) })}
                </li>
            )}
        </ul>
    );
}

interface ExportStartProps {
    /** 書き出しが失敗した理由。 */
    failure: ExportFailure | null;
    onStart: () => void;
}

/** 書き出しを始める前と、失敗した後。 */
export function ExportStart({ failure, onStart }: ExportStartProps) {
    const { book, state, layout } = useBookViewer();
    const { groups, moves } = state.additions;
    const estimated = useEstimate(book, groups);
    const added = useAddedFile(book);
    const handheld = useMediaQuery("(pointer: coarse)");
    const [chosen, setChosen] = useState<ExportPlace | null>(null);

    const estimate = estimated?.estimate ?? null;
    const result = estimate?.positions ?? null;
    const problems = [failure, estimated?.failure ?? null].filter((found) => found !== null);
    const trouble = problems.find(isTrouble);
    if (trouble) {
        return (
            <ExportFrame result={result} moves={moves}>
                <ExportTrouble failure={trouble} />
            </ExportFrame>
        );
    }

    const blocked = problems.find((found) => failureView(found).recovery === "elsewhere") ?? null;
    const choice = choosePlace({
        handheld,
        sample: book.id === SAMPLE_ID,
        addedMoves: moves,
        failure: blocked,
        chosen,
    });
    const names = outputNames(book);

    const footers: Record<ExportPlace, ReactNode> = {
        browser: (
            <>
                {failure && !blocked && (
                    <p role="alert" className="mb-2">
                        {t(failureView(failure).text)}
                    </p>
                )}
                <Button
                    // 足した手が無いのに書き出すことは少ない。押すよう勧める色にしない。
                    variant={moves === 0 ? "outline" : "default"}
                    className="w-full md:w-auto"
                    disabled={!choice.browserEnabled}
                    data-usage-action="book.export"
                    onClick={onStart}
                >
                    {failure
                        ? t("bookPage.export.again")
                        : moves === 0
                          ? t("bookPage.export.startValues")
                          : t("bookPage.export.start")}
                </Button>
            </>
        ),
        save: (
            <div className="flex flex-wrap items-center gap-x-3">
                <Button className="w-full md:w-auto" onClick={added.save}>
                    {t("bookPage.export.saveAdded")}
                </Button>
                <SavedNote added={added} />
            </div>
        ),
        command: null,
    };

    // 低い欄でも、できない理由が送らずに見えるようにする。
    const last = blocked !== null && layout.kind !== "tall";
    return (
        <ExportFrame
            result={result}
            moves={moves}
            warnsUnscored
            added={!last && <AddedMoves />}
            footer={footers[choice.selected]}
        >
            <div>
                <ExportPlaces
                    choice={choice}
                    estimate={estimate}
                    waiting={!estimated}
                    failure={blocked}
                    remedy={blocked?.code === "tooLittleStorage" && <StoredBooksButton />}
                    onSelect={setChosen}
                />
                {choice.selected === "command" && (
                    <CommandSteps
                        base={book.name}
                        merged={names.merged}
                        added={moves > 0 ? added : null}
                    />
                )}
            </div>
            {last && <AddedMoves />}
        </ExportFrame>
    );
}
