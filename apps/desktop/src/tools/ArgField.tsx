import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button, ChoiceGroup, Input, NativeSelect, Switch } from "@shogi/ui";
import { type ReactElement, useEffect, useId, useRef } from "react";
import { type PathPickRequest, useToolsRuntime } from "./client";
import { type ArgBlock, defaultText, isMultiValueArg } from "./formModel";
import { argText, argUnitLabel, dangerText } from "./toolCatalog";
import type { EngineChoice, ToolArg, ToolValue } from "./types";
import { engineChoiceLabel, engineReference } from "./useEngineChoices";

const PICK_KINDS: Record<string, PathPickRequest["kind"]> = {
    input_file: "open_file",
    input_path: "open_file",
    input_list: "open_file",
    input_dir: "open_dir",
    output_file: "save_file",
    output_prefix: "save_file",
    output_dir: "open_dir",
    temp_dir: "open_dir",
    nnue_file: "open_file",
    progress_coeff_file: "open_file",
    startpos_file: "open_file",
    params_file: "open_file",
    onnx_model: "open_file",
};

const CONTROL_CLASS = "h-9 text-sm";
const UNSET_CLASS = "bg-background";
const SET_CLASS = "bg-wafuu-washi";

function placeholderText(arg: ToolArg, required: boolean): string {
    const fallback = defaultText(arg);
    if (fallback !== null) return t("desktop.toolsForm.defaultPlaceholder", { value: fallback });
    return t(
        required ? "desktop.toolsForm.requiredPlaceholder" : "desktop.toolsForm.unsetPlaceholder",
    );
}

function PathInput({
    id,
    value,
    placeholder,
    disabled,
    invalid,
    ariaLabel,
    onChange,
}: {
    id?: string;
    value: string;
    placeholder: string;
    disabled: boolean;
    invalid: boolean;
    ariaLabel?: string;
    onChange: (value: string) => void;
}): ReactElement {
    const input = useRef<HTMLInputElement>(null);
    // 長いパスは末尾 (ファイル名) が読めるように、入力していない間は右端へ送って見せる。
    useEffect(() => {
        const element = input.current;
        if (element && document.activeElement !== element && value !== "") {
            element.scrollLeft = element.scrollWidth;
        }
    }, [value]);
    return (
        <Input
            ref={input}
            id={id}
            value={value}
            placeholder={placeholder}
            disabled={disabled}
            aria-invalid={invalid}
            aria-label={ariaLabel}
            spellCheck={false}
            onChange={(event) => onChange(event.target.value)}
            onBlur={(event) => {
                event.currentTarget.scrollLeft = event.currentTarget.scrollWidth;
            }}
            className={cn(
                CONTROL_CLASS,
                "min-w-0 flex-1 font-mono text-xs placeholder:font-sans placeholder:text-sm",
                value === "" ? UNSET_CLASS : SET_CLASS,
            )}
        />
    );
}

interface SingleControlProps {
    arg: ToolArg;
    id?: string;
    ariaLabel?: string;
    value: string;
    placeholder: string;
    disabled: boolean;
    invalid: boolean;
    engines: readonly EngineChoice[];
    label: string;
    onChange: (value: string) => void;
}

/** 値 1 つ分の入力部品。複数の値を取る引数では、行ごとに 1 つ使う。 */
function SingleControl({
    arg,
    id,
    ariaLabel,
    value,
    placeholder,
    disabled,
    invalid,
    engines,
    label,
    onChange,
}: SingleControlProps): ReactElement {
    const { host } = useToolsRuntime();
    const selectClass = cn(CONTROL_CLASS, "py-0", value === "" ? UNSET_CLASS : SET_CLASS);

    if (arg.ui.role === "engine_executable") {
        return (
            <NativeSelect
                id={id}
                aria-label={ariaLabel}
                value={value}
                disabled={disabled}
                aria-invalid={invalid}
                onChange={(event) => onChange(event.target.value)}
                className={selectClass}
                wrapperClassName="max-w-72 flex-1"
            >
                <option value="">{placeholder}</option>
                {engines.map((choice) => (
                    <option
                        key={choice.id}
                        value={engineReference(choice.id)}
                        disabled={!choice.available}
                    >
                        {engineChoiceLabel(choice)}
                    </option>
                ))}
            </NativeSelect>
        );
    }

    if (arg.value.kind === "enum") {
        return (
            <NativeSelect
                id={id}
                aria-label={ariaLabel}
                value={value}
                disabled={disabled}
                aria-invalid={invalid}
                onChange={(event) => onChange(event.target.value)}
                className={selectClass}
                wrapperClassName="max-w-72 flex-1"
            >
                <option value="">{placeholder}</option>
                {arg.value.possible_values.map((option) => (
                    <option key={option.name} value={option.name}>
                        {option.name}
                    </option>
                ))}
            </NativeSelect>
        );
    }

    const pickKind = PICK_KINDS[arg.ui.role] ?? (arg.value.kind === "path" ? "open_file" : null);
    if (pickKind) {
        return (
            <>
                <PathInput
                    id={id}
                    ariaLabel={ariaLabel}
                    value={value}
                    placeholder={placeholder}
                    disabled={disabled}
                    invalid={invalid}
                    onChange={onChange}
                />
                <Button
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    aria-label={t("desktop.toolsForm.chooseLabel", { name: label })}
                    onClick={() => {
                        void host
                            .pickPath({
                                kind: pickKind,
                                extensions: arg.ui.file_kinds,
                                currentPath: value === "" ? null : value,
                            })
                            .then((picked) => {
                                if (picked !== null) onChange(picked);
                            });
                    }}
                >
                    {t("desktop.toolsForm.chooseButton")}
                </Button>
            </>
        );
    }

    const numeric = arg.value.kind === "int" || arg.value.kind === "float";
    return (
        <Input
            id={id}
            aria-label={ariaLabel}
            value={value}
            placeholder={placeholder}
            disabled={disabled}
            aria-invalid={invalid}
            inputMode={arg.value.kind === "int" ? "numeric" : numeric ? "decimal" : undefined}
            spellCheck={false}
            onChange={(event) => onChange(event.target.value)}
            className={cn(
                CONTROL_CLASS,
                "min-w-0 flex-1",
                numeric ? "max-w-60 font-mono tabular-nums" : "max-w-md",
                value === "" ? UNSET_CLASS : SET_CLASS,
            )}
        />
    );
}

export interface ArgFieldProps {
    toolName: string;
    arg: ToolArg;
    /** 入力中の値。未指定なら undefined。 */
    value: ToolValue | undefined;
    /** 送る `values` に鍵がある (= 自分で変えた) か。 */
    explicit: boolean;
    required: boolean;
    block: ArgBlock | null;
    /** 無効の理由に出す、相手の引数のラベル。 */
    blockOtherLabel: string | null;
    errors: readonly string[];
    /** 「元に戻せない操作」の節の引数か。 */
    irreversible: boolean;
    engines: readonly EngineChoice[];
    onChange: (value: ToolValue) => void;
    onReset: () => void;
    onAddItem: () => void;
    onSetItem: (index: number, item: string) => void;
    onRemoveItem: (index: number) => void;
}

function blockText(block: ArgBlock, other: string | null): string {
    switch (block.kind) {
        case "unsupported":
            return t("desktop.toolsForm.unsupportedReason");
        case "conflict":
            return t("desktop.toolsForm.conflictReason", { other: other ?? block.otherId });
        case "requires":
            return t("desktop.toolsForm.requiresReason", { other: other ?? block.otherId });
    }
}

/**
 * 引数 1 つ分の行。未指定の欄は白地に既定値を placeholder で見せ、自分で変えた行は
 * 左の墨の縦線と太字のラベルで示す (朱は主ボタンのために取っておく)。
 */
export function ArgField({
    toolName,
    arg,
    value,
    explicit,
    required,
    block,
    blockOtherLabel,
    errors,
    irreversible,
    engines,
    onChange,
    onReset,
    onAddItem,
    onSetItem,
    onRemoveItem,
}: ArgFieldProps): ReactElement {
    const controlId = useId();
    const noteId = useId();
    const labelId = useId();
    const isBool = arg.value.kind === "bool";
    const LabelTag = isBool ? "span" : "label";
    const text = argText(toolName, arg);
    const disabled = block !== null;
    const invalid = errors.length > 0;
    const placeholder = placeholderText(arg, required);
    const unit = argUnitLabel(arg.ui.unit);
    const touched = value !== undefined;
    // 注記に出すのは、元に戻せない操作そのものの引数だけ。出力先の上書きは実際に上書きになるときに
    // 「実行前の確認」が、メモリの見積もりは値によって変わるので検証の注意が知らせる。
    const danger = irreversible ? arg.ui.dangers[0] : undefined;

    const note = block
        ? blockText(block, blockOtherLabel)
        : danger
          ? dangerText(danger)
          : (text.help ??
            (arg.ui.format_hint
                ? t("desktop.toolsForm.formatHintMessage", { example: arg.ui.format_hint })
                : null));

    let control: ReactElement;
    if (arg.value.kind === "flag") {
        control = (
            <Switch
                id={controlId}
                checked={value === true}
                disabled={disabled}
                aria-describedby={note ? noteId : undefined}
                onCheckedChange={(checked) => onChange(checked)}
                className="data-[state=checked]:bg-wafuu-sumi"
            />
        );
    } else if (arg.value.kind === "bool") {
        const fallback = defaultText(arg);
        control = (
            <fieldset aria-labelledby={labelId} className="min-w-0">
                <ChoiceGroup
                    size="sm"
                    disabled={disabled}
                    className="flex-nowrap"
                    options={[
                        {
                            value: "unset",
                            label:
                                fallback === null
                                    ? t("desktop.toolsForm.unsetChoiceLabel")
                                    : t("desktop.toolsForm.defaultPlaceholder", {
                                          value: fallback,
                                      }),
                        },
                        { value: "true", label: t("desktop.toolsForm.onChoiceLabel") },
                        { value: "false", label: t("desktop.toolsForm.offChoiceLabel") },
                    ]}
                    value={value === true ? "true" : value === false ? "false" : "unset"}
                    onChange={(next) => {
                        if (next === "unset") onReset();
                        else onChange(next === "true");
                    }}
                />
            </fieldset>
        );
    } else if (isMultiValueArg(arg)) {
        const items = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
        const rows = items.length > 0 ? items : [""];
        control = (
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                {[...rows.entries()].map(([index, item]) => (
                    <div key={index} className="flex min-w-0 items-center gap-2">
                        <SingleControl
                            arg={arg}
                            id={index === 0 ? controlId : undefined}
                            ariaLabel={
                                index === 0
                                    ? undefined
                                    : t("desktop.toolsForm.valueIndexLabel", {
                                          name: text.label,
                                          index: index + 1,
                                      })
                            }
                            value={item}
                            placeholder={placeholder}
                            disabled={disabled}
                            invalid={invalid}
                            engines={engines}
                            label={text.label}
                            onChange={(next) => onSetItem(index, next)}
                        />
                        {items.length > 0 && (
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={disabled}
                                aria-label={t("desktop.toolsForm.removeValueLabel", {
                                    name: text.label,
                                    index: index + 1,
                                })}
                                onClick={() => onRemoveItem(index)}
                            >
                                {t("desktop.toolsForm.removeValueButton")}
                            </Button>
                        )}
                    </div>
                ))}
                <div>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={disabled || rows.at(-1) === ""}
                        aria-label={t("desktop.toolsForm.addValueLabel", { name: text.label })}
                        onClick={onAddItem}
                    >
                        {t("desktop.toolsForm.addValueButton")}
                    </Button>
                </div>
            </div>
        );
    } else {
        control = (
            <>
                <SingleControl
                    arg={arg}
                    id={controlId}
                    value={typeof value === "string" ? value : ""}
                    placeholder={placeholder}
                    disabled={disabled}
                    invalid={invalid}
                    engines={engines}
                    label={text.label}
                    onChange={onChange}
                />
                {unit && <span className="shrink-0 text-xs text-wafuu-sumi-light">{unit}</span>}
            </>
        );
    }

    return (
        <div
            className={cn(
                "grid gap-x-3 gap-y-1 border-l-2 py-1 pl-2.5 sm:grid-cols-[13.75rem_minmax(0,1fr)_4.75rem]",
                explicit ? "border-l-wafuu-sumi" : "border-l-transparent",
            )}
        >
            <LabelTag
                {...(isBool ? { id: labelId } : { htmlFor: controlId })}
                className={cn(
                    "flex min-h-9 min-w-0 items-center self-start break-words",
                    text.cli ? "font-mono text-xs" : "text-sm",
                    explicit ? "font-semibold text-wafuu-sumi" : "text-wafuu-sumi-light",
                    disabled && "opacity-60",
                )}
            >
                {text.label}
            </LabelTag>
            <div
                className={cn(
                    "flex min-h-9 min-w-0 gap-2",
                    isMultiValueArg(arg) ? "items-start" : "items-center",
                )}
            >
                {control}
            </div>
            <div className="flex min-h-9 items-center self-start sm:justify-end">
                {touched && !disabled && arg.value.kind !== "bool" && (
                    <button
                        type="button"
                        className="whitespace-nowrap rounded-md text-xs text-wafuu-sumi-light underline-offset-2 hover:text-wafuu-sumi hover:underline"
                        aria-label={t("desktop.toolsForm.resetLabel", { name: text.label })}
                        onClick={onReset}
                    >
                        {t("desktop.toolsForm.resetButton")}
                    </button>
                )}
            </div>
            {(invalid || note) && (
                <div className="flex flex-col gap-0.5 pb-1 text-xs sm:col-span-2 sm:col-start-2">
                    {errors.map((message) => (
                        <p key={message} role="alert" className="text-destructive">
                            {message}
                        </p>
                    ))}
                    {!invalid && note && (
                        <p
                            id={noteId}
                            title={note}
                            className={cn(
                                "line-clamp-2",
                                danger && !block ? "text-status-warning" : "text-wafuu-sumi-light",
                            )}
                        >
                            {note}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
