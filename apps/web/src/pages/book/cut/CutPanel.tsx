import { formatFileSize } from "@shogi/app-core";
import type { CutRequest } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { moveNameAt } from "../viewer/values";
import {
    type ChosenConditions,
    cutKey,
    initialConditions,
    largeShare,
    MARGINS,
    PLIES,
} from "./conditions";
import { useCut } from "./useCut";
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
    const notation = useMoveDisplayNotation();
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
                <span className="text-base">
                    {moveNameAt(line, line.indexOf(current), notation)}
                </span>
            </p>
        </div>
    );
}

/** いまの局面から先だけの小さな定跡を作る欄。 */
export function CutPanel() {
    const { book, state, view, layout, current, actions } = useBookViewer();
    const [conditions, setConditions] = useState(() => initialConditions(current.position.turn));
    const request: CutRequest = { line: view.line, ply: view.ply, ...conditions };
    const key = cutKey(request, state.additions.groups);
    const { size, counting, failure } = useCutSize(request, key);
    const { running, file, saved, ...cut } = useCut(request, key);
    const { margins, maxPlies } = conditions;
    // 盤の下に置く欄は低いので、起点を横に並べて問いを送らずに見せる。
    const short = layout.kind === "tall";

    const change = (next: Partial<ChosenConditions>) => setConditions({ ...conditions, ...next });

    async function start(action: () => Promise<void>, actionLabel: string) {
        const share =
            size && !file && largeShare(size, { positions: state.positions, bytes: book.bytes });
        const agreed =
            !share ||
            (await confirmDialog({
                title: t("bookPage.cut.percent", { n: share }),
                actionLabel,
                cancelLabel: t("bookPage.cut.cancel"),
            }));
        if (agreed) await action();
    }
    const steps = [
        {
            label: t(saved ? "bookPage.export.open" : "bookPage.cut.open"),
            action: cut.open,
            variant: "default",
        },
        { label: t("bookPage.open.saveFile"), action: cut.save, variant: "outline" },
    ] as const;

    const savedText = !saved
        ? null
        : cut.handle
          ? t("bookPage.export.savedAs", { name: cut.handle.name })
          : t("bookPage.export.saved");
    const problem = failure === "tooLarge" ? t("bookPage.cut.tooLarge") : cut.problem;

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
                                    n: size.positions,
                                    size: formatFileSize(size.bytes),
                                })}
                            </span>
                        )}
                        {counting && <Spinner size="sm" className="text-wafuu-sumi-light" />}
                        <span
                            role="status"
                            className="ml-auto text-right text-xs break-all text-wafuu-sumi-light"
                        >
                            {savedText ?? t("bookPage.cut.sameValues")}
                        </span>
                    </div>
                    {problem && (
                        <p role="alert" className="text-destructive">
                            {problem}
                        </p>
                    )}
                    {running ? (
                        <div className="flex h-10 items-center justify-between gap-3">
                            <Spinner size="sm" />
                            {/* 始めるボタンと同じ所に置くと、二度押しで止まってしまう。 */}
                            <Button variant="outline" onClick={cut.cancel}>
                                {t("bookPage.cut.cancel")}
                            </Button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-2 md:flex">
                            {steps.map(({ label, action, variant }) => (
                                <Button
                                    key={variant}
                                    variant={variant}
                                    disabled={counting || failure === "tooLarge"}
                                    data-usage-action="book.cut"
                                    onClick={() => void start(action, label)}
                                >
                                    {label}
                                </Button>
                            ))}
                        </div>
                    )}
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
