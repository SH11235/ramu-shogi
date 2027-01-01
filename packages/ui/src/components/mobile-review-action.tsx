import { Slot } from "@radix-ui/react-slot";
import { cn } from "@shogi/design-system";
import { type ComponentProps, cloneElement, type ReactElement, type ReactNode } from "react";

type MobileReviewActionButtonProps = Omit<ComponentProps<"button">, "children"> & {
    /** 渡すと、ボタンの代わりにこのリンクを同じ形で描く（中身はアイコンと名前に替える）。 */
    link?: ReactElement;
    /** 線のアイコン (20px で描く)。 */
    icon: ReactNode;
    /** 短い名前。320px の画面でも 1 行に収まる長さにする。 */
    label: ReactNode;
    /** `primary` はその画面の主な行き先 (研究ノートで開く) で、文字とアイコンを朱にする。 */
    tone?: "default" | "primary";
};

/**
 * スマホの盤の下、評価値と並ぶ操作のボタン (グラフ・研究ノート・対局情報など)。並びのボタンは
 * どれも同じ形 (高さ 44px、枠なし、アイコンの下に名前) にし、行の幅を等分する。
 * 枠のある手送りのボタンより一段弱く見せ、押せる範囲だけを指の大きさに保つ。
 */
export function MobileReviewActionButton({
    icon,
    label,
    tone = "default",
    className,
    link,
    type = "button",
    ...props
}: MobileReviewActionButtonProps): ReactElement {
    const shape = cn(
        "flex h-11 min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-0.5 rounded-md text-xs leading-tight transition-colors hover:bg-muted/60 active:bg-muted",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:pointer-events-none disabled:opacity-50",
        tone === "primary" ? "font-medium text-wafuu-shu" : "text-wafuu-sumi",
        className,
    );
    const content = (
        <>
            <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center">
                {icon}
            </span>
            {/* 左右の余白は名前の側に持たせる（ボタンに持たせると、並びの中で枠の幅がその分だけ
                他と揃わなくなる）。 */}
            <span className="max-w-full truncate px-0.5">{label}</span>
        </>
    );
    if (link) return <Slot className={shape}>{cloneElement(link, undefined, content)}</Slot>;
    return (
        <button type={type} className={shape} {...props}>
            {content}
        </button>
    );
}
