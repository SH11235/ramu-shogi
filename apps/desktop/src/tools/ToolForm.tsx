import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { SECTION_TITLE_CLASS, Switch } from "@shogi/ui";
import { type ReactElement, type ReactNode, useId, useState } from "react";
import { ArgField } from "./ArgField";
import {
    addDraftItem,
    argBlock,
    type FormDraft,
    formSections,
    isRequiredNow,
    modifiedCount,
    type RestoreIssue,
    removeDraftItem,
    resetDraftValue,
    setDraftFlag,
    setDraftItem,
    setDraftValue,
} from "./formModel";
import type { IssuesByArg } from "./issueText";
import { argLabel, argShownWith, sectionTitle } from "./toolCatalog";
import type { EngineChoice, ToolArg, ToolValues } from "./types";

interface ToolFormProps {
    toolName: string;
    args: readonly ToolArg[];
    draft: FormDraft;
    /** `draft` から作った、送る値。変えた項目の印と排他の判定に使う。 */
    values: ToolValues;
    errors: IssuesByArg["byArg"];
    /** 前の設定から戻せなかった値 (欄ごと)。 */
    restoreIssues: readonly RestoreIssue[];
    engines: readonly EngineChoice[];
    /** 節の並びの先頭に置く、そのツールに固有の節。 */
    leading?: ReactNode;
    /** 「詳細」のほかに出さない引数 (専用の画面が自分の部品で扱うもの)。 */
    omit?: ReadonlySet<string>;
    /** `changedId` は、利用者が今さわった引数。 */
    onDraftChange: (draft: FormDraft, changedId: string) => void;
}

function Section({
    title,
    aside,
    children,
}: {
    title: string;
    aside?: ReactNode;
    children: ReactNode;
}): ReactElement {
    return (
        <section className="flex flex-col">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-border pb-1.5">
                <h2 className={SECTION_TITLE_CLASS}>{title}</h2>
                {aside}
            </div>
            <div className="flex flex-col pt-1.5">{children}</div>
        </section>
    );
}

/**
 * 引数定義から作るフォーム。節ごとに並べ、`advanced` は畳み、元に戻せない操作は末尾に集める。
 * 値は呼ぶ側が持つ (ジョブの記録から値を引き継いで開けるようにするため)。
 */
export function ToolForm({
    toolName,
    args,
    draft,
    values,
    errors,
    restoreIssues,
    engines,
    leading,
    omit,
    onDraftChange,
}: ToolFormProps): ReactElement {
    const [modifiedOnly, setModifiedOnly] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const switchId = useId();
    const advancedId = useId();
    const listed = omit ? args.filter((arg) => !omit.has(arg.id)) : args;
    const sections = formSections(listed);
    const byId = new Map(args.map((arg) => [arg.id, arg]));
    const modified = modifiedCount(values, listed);
    const restoreById = new Map(restoreIssues.map((issue) => [issue.argId, issue]));
    const needsAttention = (arg: ToolArg) => errors.has(arg.id) || restoreById.has(arg.id);
    // 親のスイッチを入れたときだけ意味を持つ項目 (SPRT の仮説など) は、親を入れるまで並べない。
    const dependencyHidden = (arg: ToolArg) => {
        const parent = argShownWith(toolName, arg.id);
        return (
            parent !== null &&
            values[parent] === undefined &&
            values[arg.id] === undefined &&
            !needsAttention(arg)
        );
    };
    const shown = (list: readonly ToolArg[]) =>
        list.filter(
            (arg) =>
                !dependencyHidden(arg) &&
                (!modifiedOnly || values[arg.id] !== undefined || needsAttention(arg)),
        );

    const dangerIds = new Set(sections.danger.map((arg) => arg.id));
    const field = (arg: ToolArg): ReactElement => {
        const block = argBlock(arg, values, args);
        const other = block && block.kind !== "unsupported" ? byId.get(block.otherId) : undefined;
        return (
            <ArgField
                key={arg.id}
                toolName={toolName}
                arg={arg}
                value={draft[arg.id]}
                explicit={values[arg.id] !== undefined}
                required={isRequiredNow(arg, values)}
                block={block}
                blockOtherLabel={other ? argLabel(toolName, other) : null}
                errors={errors.get(arg.id) ?? []}
                restoreIssue={restoreById.get(arg.id)?.text ?? null}
                irreversible={dangerIds.has(arg.id)}
                engines={engines}
                onChange={(value) =>
                    onDraftChange(
                        arg.value.kind === "flag" && typeof value === "boolean"
                            ? setDraftFlag(draft, arg.id, value)
                            : setDraftValue(draft, arg.id, value),
                        arg.id,
                    )
                }
                onReset={() => onDraftChange(resetDraftValue(draft, arg.id), arg.id)}
                onAddItem={() => onDraftChange(addDraftItem(draft, arg.id), arg.id)}
                onSetItem={(index, item) =>
                    onDraftChange(setDraftItem(draft, arg.id, index, item), arg.id)
                }
                onRemoveItem={(index) =>
                    onDraftChange(removeDraftItem(draft, arg.id, index), arg.id)
                }
            />
        );
    };

    const modifiedSwitch = (
        <div className="flex items-center gap-2 pb-0.5">
            <label htmlFor={switchId} className="text-xs text-wafuu-sumi-light">
                {t("desktop.toolsForm.modifiedOnlyLabel", { count: modified })}
            </label>
            <Switch
                id={switchId}
                checked={modifiedOnly}
                onCheckedChange={setModifiedOnly}
                className="data-[state=checked]:bg-wafuu-sumi"
            />
        </div>
    );

    const advanced = shown(sections.advanced);
    const advancedModified = modifiedCount(values, sections.advanced);
    const advancedHasError = sections.advanced.some(needsAttention);
    const advancedListed = sections.advanced.filter((arg) => !dependencyHidden(arg));
    const advancedExpanded = advancedOpen || modifiedOnly || advancedHasError;
    const mainSections = sections.main
        .map((section) => ({ ...section, args: shown(section.args) }))
        .filter((section) => section.args.length > 0);
    const danger = shown(sections.danger);
    const nothingShown =
        modifiedOnly && mainSections.length === 0 && advanced.length === 0 && danger.length === 0;

    return (
        <div className="flex min-w-0 flex-col gap-6">
            {leading}
            {mainSections.map((section, index) => (
                <Section
                    key={section.id}
                    title={sectionTitle(section.id)}
                    aside={index === 0 ? modifiedSwitch : undefined}
                >
                    {section.args.map(field)}
                </Section>
            ))}
            {mainSections.length === 0 && !leading && (
                <div className="flex justify-end border-b border-border pb-1.5">
                    {modifiedSwitch}
                </div>
            )}
            {nothingShown && (
                <p className="text-sm text-wafuu-sumi-light">
                    {t("desktop.toolsForm.modifiedEmptyMessage")}
                </p>
            )}
            {advanced.length > 0 && (
                <section className="flex flex-col">
                    <button
                        type="button"
                        aria-expanded={advancedExpanded}
                        aria-controls={advancedId}
                        disabled={modifiedOnly || advancedHasError}
                        onClick={() => setAdvancedOpen((open) => !open)}
                        className="flex min-h-11 items-center gap-2 border-y border-border px-1 text-left text-sm font-medium text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm/60 focus-visible:focus-ring-inset"
                    >
                        <svg
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            className={cn(
                                "h-3.5 w-3.5 shrink-0 transition-transform",
                                advancedExpanded && "rotate-90",
                            )}
                        >
                            <path d="m6 3.5 4.5 4.5L6 12.5" />
                        </svg>
                        {t("desktop.toolsForm.advancedToggleButton", {
                            count: advancedListed.length,
                            modified: advancedModified,
                        })}
                    </button>
                    {advancedExpanded && (
                        <div id={advancedId} className="flex flex-col pt-1.5">
                            {advanced.map(field)}
                        </div>
                    )}
                </section>
            )}
            {danger.length > 0 && (
                <Section title={sectionTitle("danger")}>{danger.map(field)}</Section>
            )}
        </div>
    );
}
