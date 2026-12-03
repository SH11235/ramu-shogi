import { cn } from "@shogi/design-system";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import type { ReactElement, ReactNode, Ref } from "react";

interface PageHeadingProps {
    title: ReactNode;
    headingRef?: Ref<HTMLHeadingElement>;
    description?: ReactNode;
    /** 説明文の下、同じ見出しブロック内に並べる補足 (件数表示など)。 */
    children?: ReactNode;
    className?: string;
}

export { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS };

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
