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

/** 10 手戻る。 */
export function BackTenIcon({ className }: IconProps): ReactElement {
    return (
        <StrokeIcon className={className}>
            <path d="m12 5-7 7 7 7M19 5l-7 7 7 7" />
        </StrokeIcon>
    );
}

/** 10 手進む。 */
export function ForwardTenIcon({ className }: IconProps): ReactElement {
    return (
        <StrokeIcon className={className}>
            <path d="m5 5 7 7-7 7M12 5l7 7-7 7" />
        </StrokeIcon>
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
