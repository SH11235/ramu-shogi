import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { SECTION_TITLE_CLASS, Switch } from "@shogi/ui";
import { type ReactElement, type ReactNode, useId, useState } from "react";
import { ArgField } from "./ArgField";
import type { ArgSpec, EngineChoice, ToolValues } from "./api";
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

interface ToolFormProps {
    toolName: string;
    args: readonly ArgSpec[];
    /** 排他・前提の相手を探す、そのツールの引数の全部。省くと `args`。専用の欄が持つ引数も相手になる。 */
    allArgs?: readonly ArgSpec[];
    draft: FormDraft;
    /** `draft` から作った、送る値。変えた項目の印と排他の判定に使う。 */
    values: ToolValues;
    errors: IssuesByArg["byArg"];
    /** 前の設定から戻せなかった値 (欄ごと)。 */
    restoreIssues: readonly RestoreIssue[];
    engines: readonly EngineChoice[];
    /** 節の並びの先頭に置く、そのツールに固有の節。 */
    leading?: ReactNode;
    /** 引数の id → その設定で何が起きるかの 1 行。 */
    caveats?: Readonly<Record<string, string | undefined>>;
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

interface ArgFieldContext {
    toolName: string;
    /** 排他・前提の相手を探す、そのツールの引数の全部。 */
    allArgs: readonly ArgSpec[];
    draft: FormDraft;
    values: ToolValues;
    errors: IssuesByArg["byArg"];
    engines: readonly EngineChoice[];
    restoreIssue?: string | null;
    irreversible?: boolean;
    caveat?: string | null;
    onDraftChange: (draft: FormDraft, changedId: string) => void;
}

function argField(arg: ArgSpec, context: ArgFieldContext): ReactElement {
    const { toolName, allArgs, draft, values, onDraftChange } = context;
    const block = argBlock(arg, values, allArgs);
    const other =
        block && block.kind !== "unsupported"
            ? allArgs.find((candidate) => candidate.id === block.otherId)
            : undefined;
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
            errors={context.errors.get(arg.id) ?? []}
            restoreIssue={context.restoreIssue ?? null}
            irreversible={context.irreversible ?? false}
            caveat={context.caveat}
            engines={context.engines}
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
            onRemoveItem={(index) => onDraftChange(removeDraftItem(draft, arg.id, index), arg.id)}
        />
    );
}

/** 専用の画面の節に、引数定義から作る行を並べる。 */
export function ArgRows({
    args,
    caveats,
    ...context
}: Omit<ArgFieldContext, "caveat" | "restoreIssue" | "irreversible"> & {
    args: readonly ArgSpec[];
    /** 引数の id → その設定で何が起きるかの 1 行。 */
    caveats?: Readonly<Record<string, string | undefined>>;
}): ReactElement {
    return <>{args.map((arg) => argField(arg, { ...context, caveat: caveats?.[arg.id] }))}</>;
}

/**
 * 引数定義から作るフォーム。節ごとに並べ、`advanced` は畳み、元に戻せない操作は末尾に集める。
 * 値は呼ぶ側が持つ (ジョブの記録から値を引き継いで開けるようにするため)。
 */
export function ToolForm({
    toolName,
    args,
    allArgs,
    draft,
    values,
    errors,
    restoreIssues,
    engines,
    leading,
    caveats,
    onDraftChange,
}: ToolFormProps): ReactElement {
    const [modifiedOnly, setModifiedOnly] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const switchId = useId();
    const advancedId = useId();
    const listed = args;
    const sections = formSections(listed);
    const modified = modifiedCount(values, listed);
    const restoreById = new Map(restoreIssues.map((issue) => [issue.argId, issue]));
    const needsAttention = (arg: ArgSpec) => errors.has(arg.id) || restoreById.has(arg.id);
    // 親のスイッチを入れたときだけ意味を持つ項目 (SPRT の仮説など) は、親を入れるまで並べない。
    const dependencyHidden = (arg: ArgSpec) => {
        const parent = argShownWith(toolName, arg.id);
        return (
            parent !== null &&
            values[parent] === undefined &&
            values[arg.id] === undefined &&
            !needsAttention(arg)
        );
    };
    const shown = (list: readonly ArgSpec[]) =>
        list.filter(
            (arg) =>
                !dependencyHidden(arg) &&
                (!modifiedOnly || values[arg.id] !== undefined || needsAttention(arg)),
        );

    const dangerIds = new Set(sections.danger.map((arg) => arg.id));
    const field = (arg: ArgSpec): ReactElement =>
        argField(arg, {
            toolName,
            allArgs: allArgs ?? args,
            draft,
            values,
            errors,
            engines,
            restoreIssue: restoreById.get(arg.id)?.text ?? null,
            irreversible: dangerIds.has(arg.id),
            caveat: caveats?.[arg.id],
            onDraftChange,
        });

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
