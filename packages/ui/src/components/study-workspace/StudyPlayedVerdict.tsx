import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { StudyArrowSwatch } from "./StudyArrowSwatch";
import { PlayIcon } from "./StudyIcons";
import { StudyVerdictBadge, StudyVerdictSymbol } from "./StudyVerdictBadge";
import type { StudyMoveVerdict } from "./studyMoveVerdict";
import { formatStudyScore, studyScoreSide } from "./studyView";

const scoreClass = (score: StudyMoveVerdict["score"]): string => {
    const side = studyScoreSide(score);
    return cn(
        "whitespace-nowrap font-mono font-semibold tabular-nums",
        side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi",
    );
};

const FOCUS_CLASS =
    "rounded-md hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** 判定の札。最善手は札にせず、文字だけにする（直す所の無い手を目立たせない）。 */
function VerdictLabel({ kind }: { kind: StudyMoveVerdict["kind"] }): ReactElement | null {
    if (kind === null) return null;
    if (kind !== "best") {
        return (
            <>
                <StudyVerdictBadge kind={kind} className="@max-[10rem]:sr-only" />
                <span className="hidden @max-[10rem]:block">
                    <StudyVerdictSymbol kind={kind} />
                </span>
            </>
        );
    }
    return (
        <span className="shrink-0 text-xs font-medium text-study-best">
            {t("study.playedVerdict.bestMoveLabel")}
        </span>
    );
}

/** 動かす前のマスと全角の空きを省いた、移動先と「成」「打」までの表記。 */
export const compactMove = (move: string | null): string =>
    (move ?? "").replace(/\(\d\d\)$/, "").replace("　", "");

/** 盤の上の見出しで指した手に続ける、判定と 1 手前の局面の最善手。 */
export function StudyHeadingVerdict({
    verdict,
    showsArrow,
    onPlayBest,
}: {
    verdict: StudyMoveVerdict;
    /** 盤に同じ手の矢印を出しているか。出していれば、同じ色の見本を添える。 */
    showsArrow: boolean;
    onPlayBest: () => void;
}): ReactElement {
    const { best } = verdict;
    return (
        <span className="flex min-w-0 items-center gap-2" data-study-verdict={verdict.kind ?? ""}>
            <VerdictLabel kind={verdict.kind} />
            {best && (
                <button
                    type="button"
                    onClick={onPlayBest}
                    className={cn(
                        "flex h-7 min-w-0 items-center gap-1.5 px-1 text-xs",
                        FOCUS_CLASS,
                    )}
                >
                    {showsArrow && <StudyArrowSwatch emphasis="review" side="sente" />}
                    <span
                        className={cn(
                            "shrink-0 text-wafuu-sumi-light",
                            showsArrow && "@max-[26rem]:sr-only",
                        )}
                    >
                        {t("study.playedVerdict.bestLabel")}
                    </span>
                    <span
                        className="min-w-0 truncate font-medium text-wafuu-sumi"
                        title={best.label ?? undefined}
                    >
                        {compactMove(best.label)}
                    </span>
                    <span className={cn(scoreClass(best.score), "@max-[26rem]:sr-only")}>
                        {formatStudyScore(best.score)}
                    </span>
                    <PlayIcon className="size-3.5 shrink-0 text-wafuu-sumi-light @max-[26rem]:hidden" />
                    <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
                </button>
            )}
        </span>
    );
}

/** 帯の手。狭ければ手番の印も省く。 */
function BandMove({ move }: { move: string | null }): ReactElement {
    const text = compactMove(move);
    const side = /^[☗☖]/.exec(text)?.[0];
    return (
        <span className="min-w-0 truncate font-medium text-wafuu-sumi" title={move ?? undefined}>
            {side && <span className="@max-[10rem]:sr-only">{side}</span>}
            {side ? text.slice(1) : text}
        </span>
    );
}

/**
 * スマートフォンの帯に出す、指した手と 1 手前の局面の最善手。同じ列にそろえた 2 段で比べる。
 * 最善手を指したときは 1 段にする。
 */
export function StudyBandVerdict({
    verdict,
    onPlayBest,
}: {
    verdict: StudyMoveVerdict;
    onPlayBest: () => void;
}): ReactElement {
    const { best, kind } = verdict;
    const row = (label: ReactNode, move: string | null, score: StudyMoveVerdict["score"]) => (
        <>
            <span className="flex shrink-0 items-center text-wafuu-sumi-light">{label}</span>
            <BandMove move={move} />
            <span className={cn("text-right", scoreClass(score))}>{formatStudyScore(score)}</span>
        </>
    );
    return (
        <div
            data-study-band-verdict={kind ?? ""}
            className={cn(
                "relative grid h-full min-w-0 grid-cols-[auto_minmax(0,1fr)_max-content] items-center gap-x-1.5 px-1 text-xs",
                best && "grid-rows-2",
            )}
        >
            <div className="col-span-full grid min-w-0 grid-cols-subgrid items-center">
                {row(
                    kind === null ? (
                        t("study.playedVerdict.playedLabel")
                    ) : (
                        <VerdictLabel kind={kind} />
                    ),
                    verdict.moveLabel,
                    verdict.score,
                )}
            </div>
            {best && (
                <button
                    type="button"
                    onClick={onPlayBest}
                    className={cn(
                        // 段の高さは指には低いので、押せない上の段まで含めて押せるようにする。
                        "col-span-full grid h-full min-w-0 grid-cols-subgrid items-center text-left after:absolute after:inset-0",
                        FOCUS_CLASS,
                    )}
                >
                    {row(
                        <span className="font-medium text-study-best">
                            {t("study.playedVerdict.bestLabel")}
                        </span>,
                        best.label,
                        best.score,
                    )}
                    <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
                </button>
            )}
        </div>
    );
}
