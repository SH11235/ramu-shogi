import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode, Ref } from "react";

interface PageHeadingProps {
    title: ReactNode;
    headingRef?: Ref<HTMLHeadingElement>;
    description?: ReactNode;
    /** 説明文の下、同じ見出しブロック内に並べる補足 (件数表示など)。 */
    children?: ReactNode;
    className?: string;
}

/** ページ見出し (h1) の文字の型。対局の見出し (PLAY_HEADING) と同じ明朝にして、画面を移っても見出しの声色を変えない。 */
export const PAGE_TITLE_CLASS = "font-display text-2xl font-semibold text-wafuu-sumi";

/**
 * 欄の見出し (h2) の文字の型。ページ見出しと同じ明朝で一段小さくし、ゴシックの太字が h1 より強く見えないようにする。
 * 明朝は線が細く太さをこれ以上上げられないので、大きさと下の余白で、説明文やボタンより先に目に入るようにする。
 */
export const SECTION_TITLE_CLASS =
    "mb-1 font-display text-xl font-semibold leading-snug text-wafuu-sumi";

/** ページ見出し (h1) と任意の説明文。全ページで h1 の見た目を揃える。 */
export function PageHeading({
    title,
    headingRef,
    description,
    children,
    className,
}: PageHeadingProps): ReactElement {
    return (
        <div className={cn("flex flex-col gap-2", className)}>
            <h1
                ref={headingRef}
                tabIndex={headingRef ? -1 : undefined}
                className={PAGE_TITLE_CLASS}
            >
                {title}
            </h1>
            {description && <p className="text-sm text-wafuu-sumi-light">{description}</p>}
            {children}
        </div>
    );
}
