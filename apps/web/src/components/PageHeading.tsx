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

/**
 * ページ見出し (h1) の文字の型。対局・研究ノートの見出しと同じく明朝にして、画面を移っても見出しの声色を変えない。
 * PageHeading を使えない画面の h1 もこれを使う。
 */
export const PAGE_TITLE_CLASS = "font-display text-2xl font-semibold text-wafuu-sumi";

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
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
            {children}
        </div>
    );
}
