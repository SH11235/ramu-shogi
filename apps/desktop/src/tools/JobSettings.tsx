import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import { Button, SECTION_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, type ReactNode, useState } from "react";
import type { ArgSpec, EngineChoice, ToolDescribe, ToolValues } from "./api";
import type { ToolValue } from "./client";
import { activeArgs, defaultText } from "./formModel";
import { type NnueNames, nnueDisplayText } from "./nnueNames";
import { PathText } from "./PathText";
import { PlainDialog } from "./PlainDialog";
import { argDefaultWord, argText, argUnitLabel } from "./toolCatalog";
import { engineReferenceLabel, useEngineChoices } from "./useEngineChoices";

const SUMMARY_LIMIT = 8;

function itemText(
    arg: ArgSpec | null,
    item: string,
    engines: readonly EngineChoice[],
    label: string | undefined,
    nnueNames: NnueNames,
): string {
    const nnue = nnueDisplayText(item, nnueNames);
    if (nnue !== null) return nnue;
    if (arg?.ui.role === "engine_executable") {
        const engine = engineReferenceLabel(item, engines);
        return label && label !== engine
            ? t("desktop.toolsJob.labeledEngineValue", { label, engine })
            : engine;
    }
    if (arg?.value.kind === "int" && /^-?\d+$/.test(item)) {
        // 単位を持つ数 (ミリ秒など) は、単位を添えないと別の量に読める。
        const unit = argUnitLabel(arg.ui.unit, Number(item));
        const figure = formatNumber(Number(item));
        return unit ? `${figure} ${unit}` : figure;
    }
    return item;
}

function ValueView({
    arg,
    value,
    engines,
    labels,
    nnueNames,
}: {
    arg: ArgSpec | null;
    value: ToolValue;
    engines: readonly EngineChoice[];
    labels: string[] | null;
    nnueNames: NnueNames;
}): ReactElement {
    if (typeof value === "boolean") {
        return (
            <span>
                {t(value ? "desktop.toolsJob.onValueLabel" : "desktop.toolsJob.offValueLabel")}
            </span>
        );
    }
    const items = (Array.isArray(value) ? value : [value]).map((item, index) =>
        itemText(arg, item, engines, labels?.[index], nnueNames),
    );
    const raw = Array.isArray(value) ? value : [value];
    const isPath =
        arg !== null &&
        // 評価関数の呼び名に置き換えた値は、パスとして省かずに読ませる。
        raw.every((item) => nnueDisplayText(item, nnueNames) === null) &&
        arg.ui.role !== "engine_executable" &&
        (arg.value.kind === "path" || /^(input|output)_/.test(arg.ui.role));
    if (isPath) {
        return (
            <span className="flex min-w-0 flex-col">
                {[...items.entries()].map(([index, item]) => (
                    <PathText key={index} path={item} className="leading-5" />
                ))}
            </span>
        );
    }
    if (arg?.id === "usi_options")
        return (
            <span className="flex flex-col wrap-anywhere">
                {[...items.entries()].map(([index, item]) => (
                    <span key={index}>{item}</span>
                ))}
            </span>
        );
    const numeric = arg?.value.kind === "int" || arg?.value.kind === "float";
    return (
        <span className={cn("break-words", numeric && "font-mono tabular-nums")}>
            {items.join(t("desktop.toolsFormat.listSeparator"))}
        </span>
    );
}

/** エンジンと同じ数の呼び名があるとき、その呼び名。 */
function pairedLabels(values: ToolValues, byId: Map<string, ArgSpec>): string[] | null {
    const labels = values.engine_labels;
    const engineId = [...byId.values()].find((arg) => arg.ui.role === "engine_executable")?.id;
    const engines = engineId ? values[engineId] : undefined;
    if (!Array.isArray(labels) || !Array.isArray(engines) || labels.length !== engines.length) {
        return null;
    }
    return labels;
}

/** 項目の名前。文言の表に無い引数は CLI の名前なので等幅で出す。 */
function ArgName({
    toolName,
    arg,
    fallback,
    className,
}: {
    toolName: string;
    arg: ArgSpec | null;
    fallback: string;
    className: string;
}): ReactElement {
    const text = arg ? argText(toolName, arg) : null;
    return (
        <dt className={cn(className, (!text || text.cli) && "font-mono")}>
            {text?.label ?? fallback}
        </dt>
    );
}

/** 自分で変えた項目だけをラベルと値で並べる。全項目は「全部の設定」で開く。 */
export function JobSettings({
    toolName,
    values,
    description,
    actions,
    title,
    nnueNames,
}: {
    /** 評価関数の id → 呼び名。値の中の評価関数のファイルを、呼び名で出す。 */
    nnueNames: NnueNames;
    /** 見出し。省くと「設定」。 */
    title?: string;
    toolName: string;
    values: ToolValues;
    description: ToolDescribe | null;
    actions?: ReactNode;
}): ReactElement {
    const [showAll, setShowAll] = useState(false);
    const engines = useEngineChoices();
    const args = description ? activeArgs(description) : [];
    const byId = new Map(args.map((arg) => [arg.id, arg]));
    // 呼び名はエンジンの行に添えて出すので、別の行にしない (同じエンジンを 2 回使う対局を見分けるため)。
    const labels = pairedLabels(values, byId);
    // 番号つきの USI オプション (評価関数のパスなど) は長いので、要約には出さず「全部の設定」で見せる。
    const entries = Object.entries(values).filter(
        ([id]) =>
            !description?.capabilities.resume.args.includes(id) &&
            !(labels && id === "engine_labels") &&
            byId.get(id)?.ui.role !== "indexed_usi_option" &&
            byId.get(id)?.ui.role !== "progress_coeff_file",
    );
    const shown = entries.slice(0, SUMMARY_LIMIT);

    return (
        <section className="flex flex-col gap-2.5">
            <h2 className={SECTION_TITLE_CLASS}>{title ?? t("desktop.toolsJob.settingsTitle")}</h2>
            {shown.length > 0 && (
                <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm text-wafuu-sumi">
                    {shown.map(([id, value]) => {
                        const arg = byId.get(id) ?? null;
                        return (
                            <div
                                key={id}
                                className={id === "usi_options" ? "col-span-2" : "contents"}
                            >
                                <ArgName
                                    toolName={toolName}
                                    arg={arg}
                                    fallback={id}
                                    className="max-w-36 wrap-anywhere text-xs leading-5 text-wafuu-sumi-light"
                                />
                                <dd className="min-w-0">
                                    <ValueView
                                        arg={arg}
                                        value={value}
                                        engines={engines}
                                        labels={labels}
                                        nnueNames={nnueNames}
                                    />
                                </dd>
                            </div>
                        );
                    })}
                </dl>
            )}
            <p className="text-xs text-wafuu-sumi-light">
                {entries.length > 0
                    ? t("desktop.toolsJob.settingsChangedMessage", { count: entries.length })
                    : t("desktop.toolsJob.settingsNoneMessage")}
            </p>
            <div className="flex flex-wrap gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    disabled={!description}
                    onClick={() => setShowAll(true)}
                >
                    {t("desktop.toolsJob.allSettingsButton")}
                </Button>
                {actions}
            </div>
            <PlainDialog
                open={showAll}
                onOpenChange={setShowAll}
                title={t("desktop.toolsJob.allSettingsButton")}
                className="flex w-[min(640px,calc(100%-24px))] flex-col gap-4"
            >
                {description && (
                    <p className="font-mono text-xs text-wafuu-sumi-light">
                        {description.build.commit
                            ? t("desktop.toolsJob.toolVersionMessage", {
                                  name: description.tool,
                                  commit: description.build.commit.slice(0, 8),
                              })
                            : description.tool}
                    </p>
                )}
                <dl className="flex flex-col border-t border-border text-sm">
                    {args.map((arg) => {
                        const value = values[arg.id];
                        const fallback = argDefaultWord(toolName, arg) ?? defaultText(arg);
                        return (
                            <div
                                key={arg.id}
                                className={cn(
                                    "grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 border-b border-l-2 border-border px-2.5 py-1.5",
                                    value === undefined
                                        ? "border-l-transparent"
                                        : "border-l-wafuu-sumi",
                                )}
                            >
                                <ArgName
                                    toolName={toolName}
                                    arg={arg}
                                    fallback={arg.id}
                                    className={cn(
                                        "min-w-0 break-words",
                                        value === undefined
                                            ? "text-wafuu-sumi-light"
                                            : "font-semibold text-wafuu-sumi",
                                    )}
                                />
                                <dd className="min-w-0 text-wafuu-sumi">
                                    {value === undefined ? (
                                        <span className="text-wafuu-sumi-light">
                                            {fallback === null
                                                ? t("desktop.toolsJob.unsetValueLabel")
                                                : t("desktop.toolsJob.defaultValueLabel", {
                                                      value: fallback,
                                                  })}
                                        </span>
                                    ) : (
                                        <ValueView
                                            arg={arg}
                                            value={value}
                                            engines={engines}
                                            labels={labels}
                                            nnueNames={nnueNames}
                                        />
                                    )}
                                </dd>
                            </div>
                        );
                    })}
                </dl>
            </PlainDialog>
        </section>
    );
}
