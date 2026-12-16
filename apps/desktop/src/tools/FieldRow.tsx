import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";
import { argFieldId } from "./ArgField";

/**
 * 専用の画面が自分で持つ欄の行。引数定義から作る行 (`ArgField`) と同じ列の割り方にして、
 * 1 つの節に混ぜて並べてもラベルと入力の左端がそろうようにする。
 */
export function FieldRow({
    argId,
    label,
    explicit,
    alignTop = false,
    note,
    errors = [],
    children,
}: {
    /** 検証のエラーからこの行へ移るための、代表の引数の id。 */
    argId?: string;
    label: string;
    /** 値を入れてあるか (左の縦線と太字のラベルで示す)。 */
    explicit: boolean;
    alignTop?: boolean;
    note?: ReactNode;
    errors?: readonly string[];
    children: ReactNode;
}): ReactElement {
    return (
        <div
            id={argId ? argFieldId(argId) : undefined}
            className={cn(
                "grid scroll-mt-4 gap-x-3 gap-y-1 border-l-2 py-1 pl-2.5 sm:grid-cols-[13.75rem_minmax(0,1fr)]",
                explicit ? "border-l-wafuu-sumi" : "border-l-transparent",
            )}
        >
            <span
                className={cn(
                    "flex min-h-9 min-w-0 items-center self-start break-words text-sm",
                    explicit ? "font-semibold text-wafuu-sumi" : "text-wafuu-sumi-light",
                )}
            >
                {label}
            </span>
            <div
                className={cn(
                    "flex min-h-9 min-w-0 flex-wrap gap-2",
                    alignTop ? "items-start" : "items-center",
                )}
            >
                {children}
            </div>
            {(errors.length > 0 || note) && (
                <div className="flex flex-col gap-0.5 pb-1 text-xs sm:col-start-2">
                    {errors.map((error) => (
                        <p key={error} role="alert" className="text-destructive">
                            {error}
                        </p>
                    ))}
                    {note && <div className="text-wafuu-sumi-light">{note}</div>}
                </div>
            )}
        </div>
    );
}
