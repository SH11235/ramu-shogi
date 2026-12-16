import { cn } from "@shogi/design-system";
import { formatNumber } from "@shogi/i18n";
import { Input } from "@shogi/ui";
import { type ReactElement, useState } from "react";
import { CONTROL_CLASS, SET_CLASS, UNSET_CLASS } from "./controlStyles";

/** 整数だけを 3 桁区切りにする。小数や書きかけの値は、入れたままの形で見せる。 */
export function groupedDigits(value: string): string {
    return /^\d{4,}$/.test(value) ? formatNumber(Number(value)) : value;
}

/**
 * 数の入力。入力している間は素の数字、焦点が外れている間は 3 桁区切りで見せる
 * (大きな数の桁を読み違えないように)。送る値は区切りの無い数字のまま。
 */
export function NumberField({
    id,
    value,
    label,
    placeholder,
    decimal = false,
    disabled = false,
    invalid = false,
    className,
    onChange,
}: {
    id?: string;
    value: string;
    label?: string;
    placeholder?: string;
    decimal?: boolean;
    disabled?: boolean;
    invalid?: boolean;
    className?: string;
    onChange: (value: string) => void;
}): ReactElement {
    const [focused, setFocused] = useState(false);
    return (
        <Input
            id={id}
            value={focused ? value : groupedDigits(value)}
            aria-label={label}
            aria-invalid={invalid}
            placeholder={placeholder}
            disabled={disabled}
            inputMode={decimal ? "decimal" : "numeric"}
            spellCheck={false}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(event) => onChange(event.target.value)}
            className={cn(
                CONTROL_CLASS,
                "font-mono tabular-nums placeholder:font-sans",
                value === "" ? UNSET_CLASS : SET_CLASS,
                className ?? "w-36",
            )}
        />
    );
}
