import { cn } from "@shogi/design-system";
import type { ComponentPropsWithRef, ReactElement, ReactNode } from "react";
import { Button } from "./button";

/**
 * 罫線で区切った一覧（棋譜・研究ノート・観戦の一覧）。行はカードにせず、`ListRow` を縦に並べる。
 * 一番上の罫線は一覧の外側との区切りになるので、行の下の罫線と合わせて上にも引く。
 */
export function ListRows({ className, ...props }: ComponentPropsWithRef<"ul">): ReactElement {
    return <ul className={cn("flex flex-col border-t border-border", className)} {...props} />;
}

interface ListRowProps extends Omit<ComponentPropsWithRef<"li">, "children"> {
    /** 行の主な中身。行全体を押せるようにするときは `listRowTargetClassName` を付けたリンクやボタンを渡す。 */
    children: ReactNode;
    /** 行の右端に置く操作（削除など）。リンクの中に操作を入れられないので、行の外枠に並べる。 */
    trailing?: ReactNode;
}

/** 一覧の 1 行。高さは主題（item）と meta の 2 行が収まる 56px 以上。 */
export function ListRow({ children, trailing, className, ...props }: ListRowProps): ReactElement {
    return (
        <li
            className={cn("flex min-h-14 items-stretch gap-1 border-b border-border", className)}
            {...props}
        >
            {children}
            {trailing && <div className="flex shrink-0 items-center gap-1 pr-1">{trailing}</div>}
        </li>
    );
}

/** 行を押せるようにするリンク・ボタンの見た目。色で示さず、触れたときに薄い面を敷く。 */
export const listRowTargetClassName =
    "flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left transition-colors hover:bg-wafuu-washi-warm/60 focus-visible:focus-ring-inset";

interface ListRowTextProps {
    /** 主題（対局者名・ノート名）。 */
    title: ReactNode;
    /** 主題の下の 1 行（日時・件数・結果など）。 */
    meta?: ReactNode;
    /** 主題の左に置く印（先手・後手の駒など）。 */
    leading?: ReactNode;
    /** 主題の右端に寄せる短い値（日時など）。 */
    aside?: ReactNode;
    className?: string;
}

/** 行の文字（主題 + meta の 1 行）。3 行目は持たない。詳細は行の先の画面に送る。 */
export function ListRowText({
    title,
    meta,
    leading,
    aside,
    className,
}: ListRowTextProps): ReactElement {
    return (
        <span className={cn("flex min-w-0 flex-1 items-center gap-3", className)}>
            {leading && <span className="flex shrink-0 items-center">{leading}</span>}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-base font-medium text-wafuu-sumi">{title}</span>
                {(meta || aside) && (
                    // 入りきらない項目は、途中で切らずに次の行へ折り返させ、高さで隠す。大事な項目を先に渡す。
                    <span className="flex h-4 flex-wrap gap-x-3 overflow-hidden text-xs text-wafuu-sumi-light *:max-w-full *:truncate">
                        {/* 狭い幅では主題の幅を空けるため、右端の値を meta の先頭に移す。 */}
                        {aside && <span className="tabular-nums sm:hidden">{aside}</span>}
                        {typeof meta === "string" ? <span>{meta}</span> : meta}
                    </span>
                )}
            </span>
            {aside && (
                <span className="hidden shrink-0 text-xs text-wafuu-sumi-light tabular-nums sm:inline">
                    {aside}
                </span>
            )}
        </span>
    );
}

/** 一覧の続きへ進むボタン（前へ・次へ・もっと見る）。狭い幅では親指で続けて押せる高さにする。 */
export function ListPageButton({
    className,
    ...props
}: Omit<ComponentPropsWithRef<"button">, "type">): ReactElement {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("px-4 font-normal text-wafuu-sumi max-sm:h-11", className)}
            {...props}
        />
    );
}
