import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/primitives/card";
import type { ReactElement, ReactNode, Ref } from "react";
import { SECTION_TITLE_CLASS } from "./PageHeading";

interface SectionProps {
    title?: ReactNode;
    className?: string;
    ref?: Ref<HTMLElement>;
    children: ReactNode;
}

/** カード型セクション。角丸・border・bg・影・見出しスタイルをページ間で揃える。 */
export function Section({ title, className, ref, children }: SectionProps): ReactElement {
    return (
        <section
            ref={ref}
            className={cn(
                cardVariants({ elevation: "raised" }),
                "flex flex-col gap-3 p-5",
                className,
            )}
        >
            {title && <h2 className={cn(SECTION_TITLE_CLASS, "mb-1")}>{title}</h2>}
            {children}
        </section>
    );
}
