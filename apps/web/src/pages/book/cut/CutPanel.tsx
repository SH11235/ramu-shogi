import { formatFileSize } from "@shogi/app-core";
import type { CutRequest } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import { pickBookFile } from "../open/pickFile";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { moveNameAt } from "../viewer/values";
import { type ChosenConditions, initialConditions, largeShare, MARGINS, PLIES } from "./conditions";
import { type CutOutcome, useCutSave } from "./useCutSave";
import { useCutSize } from "./useCutSize";

const marginLabel = (margin: number | null) =>
    margin === null
        ? t("bookPage.cut.all")
        : margin === 0
          ? t("bookPage.cut.best")
          : t("bookPage.cut.within", { n: margin });

const pliesLabel = (plies: number | null) =>
    plies === null ? t("bookPage.cut.toEnd") : String(plies);

interface QuestionProps<T extends number | null> {
    title: string;
    choices: readonly T[];
    labelOf: (choice: T) => string;
    value: T;
    disabled: boolean;
    onChange: (choice: T) => void;
}

function Question<T extends number | null>({
    title,
    choices,
    labelOf,
    value,
    disabled,
    onChange,
}: QuestionProps<T>) {
    return (
        <fieldset>
            <legend className="mb-1.5 font-medium">{title}</legend>
            <ChoiceGroup
                size="lg"
                layout="fill"
                disabled={disabled}
                options={choices.map((choice, i) => ({ value: i, label: labelOf(choice) }))}
                value={choices.indexOf(value)}
                onChange={(i) => onChange(choices[i])}
            />
        </fieldset>
    );
}

/** 切り出しの起点。 */
function Origin() {
    const { current, line, view } = useBookViewer();
    const { ply, move, sfen } = current;
    return (
        <div className="flex items-center gap-3">
            <BookMiniBoard
                sfen={sfen}
                cellSize={12}
                marked={new Set(move === null ? [] : [move.slice(2, 4)])}
                flipBoard={view.flipped}
            />
            <p className="flex flex-col gap-0.5">
                <span className="text-xs text-wafuu-sumi-light">
                    {t("bookPage.export.ply", { n: ply })}
                </span>
                <span className="text-base">{moveNameAt(line, line.indexOf(current))}</span>
            </p>
        </div>
    );
}

/** 保存できた定跡を、いまの手順のまま開く。 */
function OpenSaved({ handle, bytes }: Extract<CutOutcome, { kind: "saved" }>) {
    const { actions } = useBookViewer();

    async function openSaved() {
        const file = await handle?.getFile().catch(() => null);
        const picked = file && handle ? { file, handle } : await pickBookFile();
        if (!picked) return;
        // 違うファイルを選んだときは、いまの手順がその定跡に載っているとは限らない。
        const keepView = picked.file.size === bytes;
        actions.setPanel("moves");
        await actions.openBook({ kind: "file", ...picked }, { keepView });
    }
    return (
        <Button variant="outline" onClick={() => void openSaved()}>
            {handle ? t("bookPage.export.open") : t("bookPage.export.choose")}
        </Button>
    );
}

/** いまの局面から先だけの小さな定跡を作る欄。 */
export function CutPanel() {
    const { book, state, view, layout, current, actions } = useBookViewer();
    const [conditions, setConditions] = useState(() => initialConditions(current.position.turn));
    const request: CutRequest = { line: view.line, ply: view.ply, ...conditions };
    const { size, counting, failure } = useCutSize(request);
    const { running, outcome, save, cancel } = useCutSave(request);
    const { margins, maxPlies } = conditions;
    // 盤の下に置く欄は低いので、起点を横に並べて問いを送らずに見せる。
    const short = layout.kind === "tall";

    const change = (next: Partial<ChosenConditions>) => setConditions({ ...conditions, ...next });

    async function start() {
        const share = size && largeShare(size, { positions: state.positions, bytes: book.bytes });
        const agreed =
            !share ||
            (await confirmDialog({
                title: t("bookPage.cut.percent", { n: share }),
                actionLabel: t("bookPage.cut.save"),
                cancelLabel: t("bookPage.cut.cancel"),
            }));
        if (agreed) await save();
    }

    const problem =
        failure === "tooLarge"
            ? t("bookPage.cut.tooLarge")
            : outcome?.kind === "failed"
              ? t("bookPage.cut.notSaved")
              : null;

    return (
        <Panel
            title={t("bookPage.cut.title")}
            onClose={() => actions.setPanel("moves")}
            footer={
                <div className="flex flex-col gap-2">
                    <div aria-busy={counting} className="flex min-h-6 items-center gap-2">
                        {size && (
                            <span className={cn("text-base", counting && "text-wafuu-sumi-light")}>
                                {t("bookPage.cut.size", {
                                    n: formatNumber(size.positions),
                                    size: formatFileSize(size.bytes),
                                })}
                            </span>
                        )}
                        {counting && <Spinner size="sm" className="text-wafuu-sumi-light" />}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        {running ? (
                            <>
                                <Spinner size="sm" />
                                <Button variant="outline" onClick={cancel}>
                                    {t("bookPage.cut.cancel")}
                                </Button>
                            </>
                        ) : (
                            <Button
                                className="w-full md:w-auto"
                                disabled={counting || failure === "tooLarge"}
                                data-usage-action="book.cut"
                                onClick={() => void start()}
                            >
                                {t("bookPage.cut.save")}
                            </Button>
                        )}
                        {outcome?.kind === "saved" && <OpenSaved {...outcome} />}
                        {problem && (
                            <p role="alert" className="text-destructive">
                                {problem}
                            </p>
                        )}
                    </div>
                </div>
            }
        >
            <div className={cn("flex", short ? "items-start gap-6 pt-2" : "flex-col gap-5 py-3")}>
                <Origin />
                <div className={cn("flex min-w-0 flex-1 flex-col", short ? "gap-2" : "gap-5")}>
                    <Question
                        title={t("bookPage.cut.sente")}
                        choices={MARGINS}
                        labelOf={marginLabel}
                        value={margins.sente}
                        disabled={running}
                        onChange={(sente) => change({ margins: { ...margins, sente } })}
                    />
                    <Question
                        title={t("bookPage.cut.gote")}
                        choices={MARGINS}
                        labelOf={marginLabel}
                        value={margins.gote}
                        disabled={running}
                        onChange={(gote) => change({ margins: { ...margins, gote } })}
                    />
                    <Question
                        title={t("bookPage.cut.plies")}
                        choices={PLIES}
                        labelOf={pliesLabel}
                        value={maxPlies}
                        disabled={running}
                        onChange={(chosen) => change({ maxPlies: chosen })}
                    />
                </div>
            </div>
        </Panel>
    );
}
