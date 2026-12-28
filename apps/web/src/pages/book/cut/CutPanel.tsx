import { formatFileSize } from "@shogi/app-core";
import type { CutRequest } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { BookChoice } from "@shogi/ui/components/book/BookChoice";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useState } from "react";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { moveNameAt } from "../viewer/values";
import { type ChosenConditions, cutKey, initialConditions, MARGINS, PLIES } from "./conditions";
import { type CutTarget, useCut } from "./useCut";

/** `named` なら、何との差かも書く。書かないときは、見出しに書く。 */
const marginLabel = (named: boolean) => (margin: number | null) => {
    if (margin === null) return t("bookPage.cut.all");
    if (margin === 0) return t("bookPage.cut.best");
    return named
        ? t("bookPage.cut.withinBest", { n: margin })
        : t("bookPage.cut.within", { n: margin });
};

const pliesLabel = (plies: number | null) =>
    plies === null ? t("bookPage.cut.toEnd") : t("bookPage.cut.ahead", { n: plies });

/** legend は、float を付けると枠の見出しでなくなり、ほかの子と並べられる。 */
const LEGEND = "float-left";

interface QuestionProps<T extends number | null> {
    title: string;
    /** 見出しの下に並ぶ問い。狭い幅でも、名前を左に置く。 */
    nested?: boolean;
    choices: readonly T[];
    labelOf: (choice: T) => string;
    value: T;
    disabled: boolean;
    onChange: (choice: T) => void;
}

function Question<T extends number | null>({
    title,
    nested = false,
    choices,
    labelOf,
    value,
    disabled,
    onChange,
}: QuestionProps<T>) {
    return (
        <fieldset
            className={cn(
                "flex gap-1.5 md:flex-row md:items-center",
                nested ? "items-center" : "flex-col",
            )}
        >
            <legend className={cn(LEGEND, "shrink-0 md:w-24", nested ? "w-11" : "font-medium")}>
                {title}
            </legend>
            <BookChoice
                className={cn("h-11 md:flex-1 md:shrink", nested ? "flex-1" : "shrink-0")}
                optionClassName="flex-auto px-1.5"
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
    const { view, layout } = useBookViewer();
    const { ply, move, sfen } = target.at;
    return (
        <div className="flex items-center gap-3">
            {/* スマホでは、この欄が盤を隠す。 */}
            {layout.kind === "phone" && (
                <BookMiniBoard
                    sfen={sfen}
                    cellSize={12}
                    marked={new Set(move === null ? [] : [move.slice(2, 4)])}
                    flipBoard={view.flipped}
                />
            )}
            <p className="text-base font-medium">
                {target.move === ""
                    ? t("bookPage.cut.startPly", { n: ply })
                    : t("bookPage.cut.startMove", { n: ply, move: target.move })}
            </p>
        </div>
    );
}

/** いまの局面から先だけの小さな定跡を作る欄。 */
export function CutPanel() {
    const { book, state, view, layout, line, current, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [conditions, setConditions] = useState(() =>
        initialConditions({ positions: state.positions, bytes: book.bytes }),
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
    const named = layout.kind === "middle";

    const change = (next: Partial<ChosenConditions>) => setConditions({ ...conditions, ...next });

    // 書き出しと同じく、保存するまでは保存を、保存した後は開くのを主役にする。
    const saved = cut.handle !== null || cut.downloaded;
    const steps = [
        {
            id: "save",
            label: t("bookPage.cut.save"),
            action: cut.save,
            variant: saved ? "outline" : "default",
        },
        {
            id: "open",
            label: t(saved ? "bookPage.export.open" : "bookPage.cut.open"),
            action: cut.open,
            variant: saved ? "default" : "outline",
        },
    ] as const;
    const prunes = margins.sente !== null || margins.gote !== null;

    // 数え始めたばかりなら、前の条件の大きさを残しておく。
    const size = result ?? (found === 0 ? last : null);
    const counting = result === null;
    const status = cut.handle
        ? t("bookPage.export.savedAs", { name: cut.handle.name })
        : cut.downloaded
          ? t("bookPage.export.downloadStarted")
          : cut.ready && t("bookPage.cut.pressAgain");

    return (
        <Panel title={t("bookPage.cut.title")} onClose={actions.closePanel}>
            <div className="flex flex-col gap-4 py-3 md:max-w-lg">
                <Origin target={target} />
                <fieldset className="flex flex-col gap-2">
                    <legend className={cn(LEGEND, "flex flex-wrap items-baseline gap-x-3")}>
                        <span className="font-medium">{t("bookPage.cut.follow")}</span>
                        {!named && <span className="text-xs">{t("bookPage.cut.difference")}</span>}
                    </legend>
                    <Question
                        title={t("bookPage.cut.sente")}
                        nested
                        choices={MARGINS}
                        labelOf={marginLabel(named)}
                        value={margins.sente}
                        disabled={running}
                        onChange={(sente) => change({ margins: { ...margins, sente } })}
                    />
                    <Question
                        title={t("bookPage.cut.gote")}
                        nested
                        choices={MARGINS}
                        labelOf={marginLabel(named)}
                        value={margins.gote}
                        disabled={running}
                        onChange={(gote) => change({ margins: { ...margins, gote } })}
                    />
                    <p className={cn("text-xs text-wafuu-sumi-light", !prunes && "invisible")}>
                        {t("bookPage.cut.rest")}
                    </p>
                </fieldset>
                <Question
                    title={t("bookPage.cut.plies")}
                    choices={PLIES}
                    labelOf={pliesLabel}
                    value={maxPlies}
                    disabled={running}
                    onChange={(chosen) => change({ maxPlies: chosen })}
                />
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                    {problem ? (
                        <p
                            role="alert"
                            className="flex min-h-7 items-center text-destructive [word-break:auto-phrase]"
                        >
                            {problem.text}
                        </p>
                    ) : (
                        <div
                            aria-busy={counting}
                            className="flex min-h-7 flex-wrap items-center gap-x-3"
                        >
                            <span
                                className={cn(
                                    "text-base",
                                    result ? "font-medium" : "text-wafuu-sumi-light",
                                )}
                            >
                                {size
                                    ? t("bookPage.cut.size", {
                                          n: size.positions,
                                          size: formatFileSize(size.file.size),
                                          type: `.${book.format}`,
                                      })
                                    : found > 0 && t("bookPage.cut.counted", { n: found })}
                            </span>
                            {(counting || running) && (
                                <Spinner size="sm" className="shrink-0 text-wafuu-sumi-light" />
                            )}
                            <span role="status" className="wrap-anywhere text-wafuu-sumi-light">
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
                        <div className="flex gap-2">
                            {steps.map(({ id, label, action, variant }) => (
                                <Button
                                    key={id}
                                    variant={variant}
                                    className="max-md:flex-1"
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
            </div>
        </Panel>
    );
}
