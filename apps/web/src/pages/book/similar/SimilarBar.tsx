import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useEffect } from "react";
import { isAtSimilar } from "../view";
import { useBookViewer } from "../viewer/context";

export const SIMILAR_BAR_HEIGHT = 44;

/** 似た局面の札を開いたところでだけ、候補手の欄の上に出す行。盤には、探した局面との違いを出す。 */
export function SimilarBar() {
    const { view, actions, setBoardMarks } = useBookViewer();
    const similar = isAtSimilar(view) ? view.similar : null;
    const squares = similar?.found[similar.index].squares ?? null;
    useEffect(() => {
        if (!squares) return;
        setBoardMarks({ squares, arrows: "none" });
        return () => setBoardMarks(null);
    }, [squares, setBoardMarks]);

    if (!similar) return null;
    return (
        <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-2 text-sm text-wafuu-sumi md:px-0">
            <span className="min-w-0 truncate pe-1">{t("bookPage.similar.title")}</span>
            {similar.found.map(({ sfen }, index) => (
                <Button
                    key={sfen}
                    variant={index === similar.index ? "secondary" : "ghost"}
                    size="icon"
                    className="shrink-0 font-mono"
                    aria-label={t("bookPage.similar.nth", { n: index + 1 })}
                    aria-current={index === similar.index}
                    onClick={() => {
                        if (index !== similar.index) actions.openSimilar(similar.found, index);
                    }}
                >
                    {index + 1}
                </Button>
            ))}
        </div>
    );
}
