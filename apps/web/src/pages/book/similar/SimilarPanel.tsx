import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { type MoveDisplayNotation, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { useState } from "react";
import { type ShownPosition, useLineless } from "../moves/useShownPosition";
import { sfenAfter } from "../positions";
import { onKifu } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { usePanelFocus } from "../viewer/usePanelFocus";
import { moveNameAt } from "../viewer/values";
import { useSimilarAsk } from "./ask";
import { type Outside, type OutsideReason, outsideOf } from "./outside";
import { SimilarCards } from "./SimilarCards";
import { useSimilar } from "./useSimilar";

/** 定跡を外れてからこの手数までは、似た局面を頼まれなくても探す。 */
const AUTO_DISTANCE = 10;
/** これより狭い欄では、外れ方を見出しの下の行に分ける。 */
const INLINE_REASON_WIDTH = 360;

/** 手順の欄の幅まで使うときの、小盤の 1 マス。見出しと言葉が送らずに入る大きさで、20 まで。 */
const largeCell = (height: number) => Math.min(20, Math.max(13, Math.floor((height - 121) / 9)));

/** 候補手の欄を、似た局面に替えるか。`at` は、欄に出している局面。 */
export function useShowsSimilar(at: ViewerPosition): boolean {
    const { view, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    if (view.panel !== "moves" || failure) return false;
    return asked || (at.known !== null && at.moves.length === 0);
}

function reasonText(
    { ply: at, position }: ViewerPosition,
    line: readonly ViewerPosition[],
    reason: OutsideReason,
    notation: MoveDisplayNotation,
): string {
    if (reason.kind === "unknownPosition") {
        // 指した手が無いので、手番はここでしか分からない。
        const turn = withTurnMark(position.turn, t("bookPage.viewer.ply", { n: at + 1 }));
        return `${turn} ${t("bookPage.similar.unknownPosition")}`;
    }
    if (reason.kind === "unknownRecord") return t("bookPage.similar.unknownRecord");
    const { ply } = reason;
    const values = { n: ply, move: moveNameAt(line, ply - line[0].ply, notation) };
    return reason.kind === "bookUntil"
        ? t("bookPage.similar.bookUntil", values)
        : t("bookPage.similar.notCandidate", values);
}

/** `at` の外れ方。候補手がある局面なら null。次の局面が届くまでは、前の局面のまま。 */
function useOutside(at: ViewerPosition): { text: string; outside: Outside } | null {
    const { line, view, loading } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const outside = loading || at.moves.length > 0 ? null : outsideOf(line, at.ply, onKifu(view));
    const latest = outside && { outside, text: reasonText(at, line, outside.reason, notation) };
    const [kept, setKept] = useState(latest);
    if (!loading && JSON.stringify(kept) !== JSON.stringify(latest)) setKept(latest);
    return loading ? kept : latest;
}

/** 候補手の欄の場所に出す、似た局面。定跡に無い局面なら、外れ方も書く。 */
export function SimilarPanel({ at }: Pick<ShownPosition, "at">) {
    const { book, state, view, layout, line, origin, settled, actions } = useBookViewer();
    const { asked, ask, close } = useSimilarAsk();
    const isOutside = at.moves.length === 0;
    const heading = usePanelFocus(asked && !isOutside);
    const found = useOutside(at);
    const outside = found?.outside ?? null;
    const searches = asked || (outside !== null && outside.distance <= AUTO_DISTANCE);
    // いまの手順の上の局面と、候補手を 1 手指した先は、札にしなくても行ける。
    const reachable = () => [
        ...[...origin, ...line].map(({ sfen }) => sfen),
        ...at.moves.map(({ usi }) => sfenAfter(at.position, usi)),
    ];
    const ready = searches && settled;
    const search = useSimilar(
        book,
        ready ? { sfen: at.sfen } : null,
        ready ? reachable() : undefined,
    );

    const spread = useLineless(at) && layout.kind !== "middle";
    const inline = spread || layout.movesWidth >= INLINE_REASON_WIDTH;
    const below = isOutside && !inline;
    const lastPly = outside?.lastPly ?? null;
    return (
        <section className="flex h-full min-w-0 flex-col">
            <div
                className={cn(
                    "flex h-11 shrink-0 items-center justify-between gap-2 px-2 md:px-0",
                    !below && "border-b border-border",
                )}
            >
                <div className="min-w-0">
                    <h2
                        ref={heading}
                        tabIndex={-1}
                        className={`${SECTION_TITLE_CLASS} leading-6 outline-none`}
                    >
                        {t("bookPage.similar.title")}
                    </h2>
                    {isOutside && inline && (
                        <p className="truncate text-xs text-wafuu-sumi">{found?.text}</p>
                    )}
                </div>
                {lastPly !== null && (
                    <Button
                        variant="outline"
                        className="shrink-0 px-3"
                        onClick={() => actions.goTo(lastPly)}
                    >
                        {t("bookPage.similar.toMoves", { n: lastPly + 1 })}
                    </Button>
                )}
                {!isOutside && <CloseIconButton className="size-10" onClick={close} />}
            </div>
            {below && (
                <p className="h-7 shrink-0 truncate border-b border-border text-xs leading-6 text-wafuu-sumi">
                    {found?.text}
                </p>
            )}
            <div
                className={
                    layout.pageHeight === layout.h
                        ? "min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
                        : "min-h-0 flex-1 overflow-y-auto"
                }
            >
                {searches ? (
                    <SimilarCards
                        search={search}
                        indexing={state.indexing}
                        kind={layout.kind}
                        largeCell={spread ? largeCell(layout.panelHeight) : undefined}
                        flipped={view.flipped}
                        onSelect={(index) => actions.openSimilar(search.found, index)}
                    />
                ) : (
                    outside && (
                        <Button
                            variant="outline"
                            data-usage-action="book.similar"
                            className="mx-2 mt-2 md:mx-0"
                            onClick={ask}
                        >
                            {t("bookPage.similar.search")}
                        </Button>
                    )
                )}
            </div>
        </section>
    );
}
