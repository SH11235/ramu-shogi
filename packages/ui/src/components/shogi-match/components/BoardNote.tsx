import type { ReactElement } from "react";

/** 盤の下の余白に重ねて出す知らせ。高さを取らず、出入りしても盤の下の部品を動かさない。 */
export function BoardNote({ text }: { text: string | null }): ReactElement | null {
    if (text === null) return null;
    return (
        <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-background/80 text-center text-xs text-wafuu-sumi-light">
            {text}
        </p>
    );
}
