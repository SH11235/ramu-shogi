import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import { NextIcon } from "@shogi/ui/components/kifu-navigation-icons";
import type { ReactNode } from "react";

/** 左右の余白と、「›」とその両側。 */
const AROUND = 24;

interface ColumnHeadProps {
    /** 列の手前の手。`☗2五歩`。手順の始まりの局面の次なら null。 */
    parent: string | null;
    /** 列の手の手数。 */
    ply: number;
    /** 見出しに使える幅。 */
    room: number;
    className?: string;
    children?: ReactNode;
}

/** 列の見出し。どの手の続きかを、手数の前に書く。 */
export function ColumnHead({ parent, ply, room, className, children }: ColumnHeadProps) {
    const at = t("bookPage.viewer.ply", { n: ply });
    // 長い名前では、先後の印を省く。
    const fits = parent !== null && textWidth(parent + at, 12) + AROUND <= room;
    return (
        <p
            className={cn(
                "flex h-full items-center gap-0.5 ps-1.5 text-xs whitespace-nowrap text-wafuu-sumi-light",
                className,
            )}
        >
            {parent !== null && (
                <>
                    <span>{fits ? parent : [...parent].slice(1).join("").trim()}</span>
                    <NextIcon className="size-2.5 shrink-0" />
                </>
            )}
            <span className="font-semibold text-wafuu-sumi">{at}</span>
            {children}
        </p>
    );
}
