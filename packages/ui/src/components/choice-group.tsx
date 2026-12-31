/**
 * いくつかの中から 1 つを選ぶボタンの並び。
 * 見出しは呼び出し側の fieldset / legend で付ける（見出しの置き方が画面ごとに違うため）。
 */

import { cn } from "@shogi/design-system";
import { cva } from "class-variance-authority";
import type { ComponentProps, ReactElement, ReactNode } from "react";

export const choiceButtonVariants = cva(
    "rounded-md border text-wafuu-sumi transition-colors disabled:opacity-50",
    {
        // size より後に selected を置く（選んだ項目の太字を、size の font-medium で打ち消さないため）。
        variants: {
            size: {
                sm: "px-3 py-1.5 text-sm",
                md: "min-h-10 px-2.5 text-sm font-medium md:min-h-9 [@media(max-height:760px)]:md:min-h-8",
                lg: "inline-flex min-h-11 items-center justify-center gap-2 px-2.5 text-sm font-medium",
                card: "flex flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left",
            },
            // 選んでいる項目は墨で示す。朱・藍は先手・後手の色に取っておくので、選択には使わない。
            selected: {
                true: "border-wafuu-sumi bg-wafuu-washi-warm font-semibold ring-1 ring-inset ring-wafuu-sumi",
                false: "border-border bg-background hover:bg-wafuu-washi-warm",
            },
        },
    },
);

interface ChoiceInputProps
    extends Omit<ComponentProps<"input">, "type" | "children" | "className"> {
    type: "radio" | "checkbox";
    children: ReactNode;
    checked: boolean;
}

export function ChoiceInput({ children, checked, ...props }: ChoiceInputProps): ReactElement {
    return (
        <label className="relative inline-flex self-center">
            <input
                {...props}
                checked={checked}
                className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
            />
            {/* 太字の文を見えないまま重ね、選び直しても隣のボタンが動かないようにする */}
            <span
                data-text={typeof children === "string" ? children : undefined}
                className={cn(
                    choiceButtonVariants({ selected: checked, size: "md" }),
                    "inline-flex flex-col items-center justify-center whitespace-nowrap after:invisible after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-text)] peer-focus-visible:focus-ring peer-disabled:opacity-50",
                    !checked && "peer-enabled:peer-hover:bg-wafuu-washi-warm",
                )}
            >
                {children}
            </span>
        </label>
    );
}

const layoutClasses = {
    wrap: "flex flex-wrap gap-1.5",
    // 文字の長さが変わっても、ほかの項目の場所と段の数を変えない。
    fill: "grid grid-flow-col auto-cols-fr gap-1.5",
    stack: "flex flex-col gap-1.5",
} as const;

interface ChoiceOption<T extends string | number> {
    value: T;
    label: ReactNode;
    /** 見た目の文言と読み上げを変えるとき。 */
    ariaLabel?: string;
}

interface ChoiceGroupProps<T extends string | number> {
    options: readonly ChoiceOption<T>[];
    value: T | null;
    disabled?: boolean;
    onChange: (value: T) => void;
    size?: "sm" | "md" | "lg" | "card";
    layout?: keyof typeof layoutClasses;
    className?: string;
    optionClassName?: string;
    /** 選ぶと太字になる分の幅を先に取り、選び直しても隣のボタンを動かさない。 */
    steadyWidth?: boolean;
}

export function ChoiceGroup<T extends string | number>({
    options,
    value,
    onChange,
    disabled,
    size = "md",
    layout = "wrap",
    className,
    optionClassName,
    steadyWidth = false,
}: ChoiceGroupProps<T>): ReactElement {
    return (
        <div className={cn(layoutClasses[layout], className)}>
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        disabled={disabled}
                        aria-pressed={selected}
                        aria-label={option.ariaLabel}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            choiceButtonVariants({ selected, size }),
                            layout === "fill" && "min-w-0",
                            optionClassName,
                        )}
                    >
                        {steadyWidth ? (
                            <span className="inline-grid justify-items-center">
                                <span className="col-start-1 row-start-1">{option.label}</span>
                                <span
                                    aria-hidden="true"
                                    className="invisible col-start-1 row-start-1 font-semibold"
                                >
                                    {option.label}
                                </span>
                            </span>
                        ) : (
                            option.label
                        )}
                    </button>
                );
            })}
        </div>
    );
}
