import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";

interface BookChoiceProps<T extends string | number> {
    options: readonly { value: T; label: ReactNode }[];
    value: T;
    disabled?: boolean;
    onChange: (value: T) => void;
    className?: string;
    optionClassName?: string;
}

/**
 * どれか 1 つを選ぶ、つながった切り替え。研究ノートの読み方の切り替えと同じ見た目にする。
 * 見出しは呼び出し側で付ける。
 */
export function BookChoice<T extends string | number>({
    options,
    value,
    disabled,
    onChange,
    className,
    optionClassName,
}: BookChoiceProps<T>) {
    return (
        <div
            className={cn(
                // 枠を border で引くと、押せる高さが枠の分だけ 40px より低くなる。選んだ側の地の色に隠れない上に重ねる。
                "relative flex h-10 min-w-0 overflow-hidden rounded-md bg-wafuu-washi text-sm after:pointer-events-none after:absolute after:inset-0 after:rounded-md after:border after:border-border",
                className,
            )}
        >
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    disabled={disabled}
                    aria-pressed={option.value === value}
                    // マウスで押した所にフォーカスが残ると、続けて押した Space が、画面のキー操作でなくこのボタンに効く。
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onChange(option.value)}
                    className={cn(
                        "relative inline-flex min-w-10 flex-1 items-center justify-center whitespace-nowrap px-2.5 focus-visible:focus-ring-inset enabled:cursor-pointer disabled:opacity-50",
                        option.value === value
                            ? "bg-secondary font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-1 after:h-0.5 after:rounded-full after:bg-current"
                            : // 薄い字にすると、押せない物に見える。
                              "text-foreground",
                        optionClassName,
                    )}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}
