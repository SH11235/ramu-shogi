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
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { moveNameAt } from "../viewer/values";
import { type ChosenConditions, cutKey, initialConditions, MARGINS, PLIES } from "./conditions";
import { type CutTarget, useCut } from "./useCut";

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
function Origin({ target }: { target: CutTarget }) {
    const { view } = useBookViewer();
    const { ply, move, sfen } = target.at;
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
                <span className="text-base">{target.move}</span>
            </p>
        </div>
    );
}

/** いまの局面から先だけの小さな定跡を作る欄。 */
export function CutPanel() {
    const { book, state, view, layout, line, current, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [conditions, setConditions] = useState(() =>
        initialConditions(current.position.turn, {
            positions: state.positions,
            bytes: book.bytes,
        }),
    );
    const request: CutRequest = { line: view.line, ply: view.ply, ...conditions };
    const { target, result, found, last, problem, running, ...cut } = useCut({
        key: cutKey(request, state.additions.groups),
        request,
        view,
        at: current,
        move: moveNameAt(line, line.indexOf(current), notation),
    });
    const { margins, maxPlies } = conditions;
    // 盤の下に置く欄は低いので、起点を横に並べて問いを送らずに見せる。
    const short = layout.kind === "tall";

    const change = (next: Partial<ChosenConditions>) => setConditions({ ...conditions, ...next });

    const steps = [
        {
            label: t(cut.handle || cut.downloaded ? "bookPage.export.open" : "bookPage.cut.open"),
            action: cut.open,
            variant: "default",
        },
        {
            label: t("bookPage.open.saveFile"),
            action: cut.save,
            variant: "outline",
        },
    ] as const;

    // 数え始めたばかりなら、前の条件の大きさを残しておく。
    const size = result ?? (found === 0 ? last : null);
    const counting = result === null;
    const status = cut.handle
        ? t("bookPage.export.savedAs", { name: cut.handle.name })
        : cut.downloaded
          ? t("bookPage.export.downloadStarted")
          : cut.ready || (running && result)
            ? t("bookPage.cut.made")
            : t("bookPage.cut.sameValues");

    return (
        <Panel
            title={t("bookPage.cut.title")}
            onClose={() => actions.setPanel("moves")}
            footer={
                <div className="flex flex-col gap-2">
                    {problem ? (
                        <p role="alert" className="flex min-h-6 items-center text-destructive">
                            {problem.text}
                        </p>
                    ) : (
                        <div aria-busy={counting} className="flex min-h-6 items-center gap-2">
                            <span
                                className={cn(
                                    "shrink-0 text-base",
                                    size !== result && "text-wafuu-sumi-light",
                                )}
                            >
                                {size
                                    ? t("bookPage.cut.size", {
                                          n: size.positions,
                                          size: formatFileSize(size.file.size),
                                      })
                                    : found > 0 && t("bookPage.cut.counted", { n: found })}
                            </span>
                            {(counting || running) && (
                                <Spinner size="sm" className="shrink-0 text-wafuu-sumi-light" />
                            )}
                            <span
                                role="status"
                                className="ml-auto text-right text-xs text-balance wrap-anywhere text-wafuu-sumi-light [word-break:auto-phrase]"
                            >
                                {status}
                            </span>
                        </div>
                    )}
                    {running && cut.cancel ? (
                        // 始めるボタンと同じ所に置くと、二度押しで止まってしまう。
                        <Button variant="outline" className="ml-auto" onClick={cut.cancel}>
                            {t("bookPage.cut.cancel")}
                        </Button>
                    ) : problem?.next === "reload" ? (
                        <Button className="md:self-start" onClick={() => location.reload()}>
                            {t("bookPage.viewer.reload")}
                        </Button>
                    ) : (
                        <div className="grid grid-cols-2 gap-2 md:flex">
                            {steps.map(({ label, action, variant }) => (
                                <Button
                                    key={variant}
                                    variant={variant}
                                    disabled={running || problem?.next === "narrow"}
                                    data-usage-action="book.cut"
                                    onClick={() => void action(label)}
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
                <Origin target={target} />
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
