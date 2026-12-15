import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";

/**
 * パスを 1 行で出す。入り切らないときは末尾 (ファイル名) を残して先頭を省く。
 * 省く側を左にするために書字方向を右からにし、中身は bdi で左からのまま読ませる。
 */
export function PathText({ path, className }: { path: string; className?: string }): ReactElement {
    return (
        <span
            title={path}
            className={cn(
                "block min-w-0 truncate text-left font-mono text-xs [direction:rtl]",
                className,
            )}
        >
            <bdi>{path}</bdi>
        </span>
    );
}
