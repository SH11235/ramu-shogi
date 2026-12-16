import type { NnueMeta } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { NativeSelect } from "@shogi/ui";
import type { ReactElement } from "react";
import { CONTROL_CLASS, SET_CLASS, UNSET_CLASS } from "./controlStyles";

/** Desktop が管理する評価関数から 1 つ選ぶ欄。 */
export function EvaluatorSelect({
    label,
    value,
    nnues,
    invalid,
    emptyLabel,
    onChange,
}: {
    label: string;
    value: string | null;
    nnues: readonly NnueMeta[];
    invalid: boolean;
    /** 選んでいないときの言葉 (「選んでください」「使わない」)。 */
    emptyLabel: string;
    onChange: (nnueId: string | null) => void;
}): ReactElement {
    const known = value === null || nnues.some((meta) => meta.id === value);
    return (
        <NativeSelect
            value={value ?? ""}
            aria-label={label}
            aria-invalid={invalid}
            onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
            className={cn(CONTROL_CLASS, "py-0", value === null ? UNSET_CLASS : SET_CLASS)}
            wrapperClassName="min-w-48 max-w-md flex-1"
        >
            <option value="">{emptyLabel}</option>
            {!known && value !== null && (
                <option value={value}>{t("desktop.toolsMatch.nnueMissingOption")}</option>
            )}
            {nnues.map((meta) => (
                <option key={meta.id} value={meta.id}>
                    {meta.displayName}
                </option>
            ))}
        </NativeSelect>
    );
}
