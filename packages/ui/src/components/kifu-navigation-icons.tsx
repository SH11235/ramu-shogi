import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";
import { type IconProps, StrokeIcon } from "./stroke-icon";

/** 最初の局面へ。 */
export function FirstIcon({ className }: IconProps): ReactElement {
    return (
        <StrokeIcon className={className}>
            <path d="M6 5v14M19 5l-9 7 9 7V5z" />
        </StrokeIcon>
    );
}

/** 1 手戻る。 */
export function PrevIcon({ className }: IconProps): ReactElement {
    return (
        <StrokeIcon className={className}>
            <path d="m15 5-8 7 8 7" />
        </StrokeIcon>
    );
}

// 山形の数だけでは 1 手の図と紛れるので、動く手数を添える。ボタンの最小の幅が px なので、文字を大きくする
// 設定でも枠からはみ出さないよう、数字も図の一部として描く。
function TenIcon({
    chevrons,
    chevronsX,
    labelX,
    className = "h-[15px] w-[28px]",
}: IconProps & { chevrons: string; chevronsX: number; labelX: number }): ReactElement {
    return (
        <svg
            className={cn("max-w-full shrink-0", className)}
            viewBox="0 0 26 14"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d={chevrons} transform={`translate(${chevronsX} 1) scale(0.5)`} />
            <text
                x={labelX}
                y={11.3}
                textAnchor="middle"
                fill="currentColor"
                stroke="none"
                fontSize={12}
                fontWeight={600}
            >
                10
            </text>
        </svg>
    );
}

/** 10 手戻る。 */
export function BackTenIcon({ className }: IconProps): ReactElement {
    return (
        <TenIcon
            className={className}
            chevrons="m12 5-7 7 7 7M19 5l-7 7 7 7"
            chevronsX={0}
            labelX={18.5}
        />
    );
}

/** 10 手進む。 */
export function ForwardTenIcon({ className }: IconProps): ReactElement {
    return (
        <TenIcon
            className={className}
            chevrons="m5 5 7 7-7 7M12 5l7 7-7 7"
            chevronsX={14}
            labelX={7.5}
        />
    );
}

/** 1 手進む。 */
export function NextIcon({ className }: IconProps): ReactElement {
    return (
        <StrokeIcon className={className}>
            <path d="m9 5 8 7-8 7" />
        </StrokeIcon>
    );
}

/** 最後の局面へ。 */
export function LastIcon({ className }: IconProps): ReactElement {
    return (
        <StrokeIcon className={className}>
            <path d="M18 5v14M5 5l9 7-9 7V5z" />
        </StrokeIcon>
    );
}
