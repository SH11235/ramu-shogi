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
// 設定で枠からはみ出さないよう、図の大きさも px で決める。
function TenLabel(): ReactElement {
    return <span className="text-[12px] font-semibold leading-none tabular-nums">10</span>;
}

/** 10 手戻る。className は山形の大きさ。 */
export function BackTenIcon({ className = "h-[14px] w-[14px]" }: IconProps): ReactElement {
    return (
        <span aria-hidden="true" className="inline-flex items-center">
            <StrokeIcon className={className}>
                <path d="m12 5-7 7 7 7M19 5l-7 7 7 7" />
            </StrokeIcon>
            <TenLabel />
        </span>
    );
}

/** 10 手進む。className は山形の大きさ。 */
export function ForwardTenIcon({ className = "h-[14px] w-[14px]" }: IconProps): ReactElement {
    return (
        <span aria-hidden="true" className="inline-flex items-center">
            <TenLabel />
            <StrokeIcon className={className}>
                <path d="m5 5 7 7-7 7M12 5l7 7-7 7" />
            </StrokeIcon>
        </span>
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
