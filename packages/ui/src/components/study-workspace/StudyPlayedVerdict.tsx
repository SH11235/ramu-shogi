import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { StudyArrowSwatch } from "./StudyArrowSwatch";
import { PlayIcon } from "./StudyIcons";
import { STUDY_VERDICT_LABEL, StudyVerdictBadge, StudyVerdictSymbol } from "./StudyVerdictBadge";
import type { StudyMoveVerdict } from "./studyMoveVerdict";
import {
    formatShortStudyScore,
    formatStudyScore,
    fullWidthCount,
    studyScoreSide,
} from "./studyView";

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
function VerdictLabel({
    kind,
    crowded = false,
}: {
    kind: StudyMoveVerdict["kind"];
    /** 並べる手が長いか。長ければ、手を切る前に札を記号にする。 */
    crowded?: boolean;
}): ReactElement | null {
    if (kind === null) return null;
    if (kind !== "best") {
        return (
            <>
                <StudyVerdictBadge
                    kind={kind}
                    className={crowded ? "@max-[24rem]:sr-only" : "@max-[10rem]:sr-only"}
                />
                <span
                    className={cn("hidden", crowded ? "@max-[24rem]:block" : "@max-[10rem]:block")}
                >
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
    const { best, kind } = verdict;
    const words = [
        kind === null || kind === "best" ? "" : t(STUDY_VERDICT_LABEL[kind]),
        compactMove(verdict.moveLabel),
        compactMove(best?.label ?? null),
    ];
    const crowded = fullWidthCount(words.join("")) > 11;
    return (
        <span className="flex min-w-0 items-center gap-2" data-study-verdict={verdict.kind ?? ""}>
            <VerdictLabel kind={kind} crowded={crowded} />
            {best && (
                <button
                    type="button"
                    onClick={onPlayBest}
                    className={cn(
                        "flex h-7 min-w-0 items-center gap-1.5 px-1 text-xs",
                        FOCUS_CLASS,
                    )}
                >
                    {/* 盤の矢印が入れ替わっても手の位置が動かないよう、見本の場所はいつも取る。 */}
                    <span className={cn("flex @max-[36rem]:hidden", !showsArrow && "invisible")}>
                        {showsArrow && <StudyArrowSwatch emphasis="review" />}
                        {!showsArrow && <span className="w-5" />}
                    </span>
                    <span
                        className={cn(
                            "shrink-0",
                            showsArrow ? "font-medium text-study-best" : "text-wafuu-sumi-light",
                        )}
                    >
                        <span className="@max-[26rem]:hidden">
                            {t("study.playedVerdict.bestLabel")}
                        </span>
                        <span className="hidden @max-[26rem]:inline">
                            {t("study.playedVerdict.bestShortLabel")}
                        </span>
                    </span>
                    <span
                        className="min-w-0 truncate font-medium text-wafuu-sumi"
                        title={best.label ?? undefined}
                    >
                        {compactMove(best.label)}
                    </span>
                    <span className={cn(scoreClass(best.score), "@max-[36rem]:sr-only")}>
                        {formatStudyScore(best.score)}
                    </span>
                    <PlayIcon className="size-3.5 shrink-0 text-wafuu-sumi-light @max-[36rem]:hidden" />
                    <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
                </button>
            )}
        </span>
    );
}

/** 帯の幅がこの値（px）に満たないとき、要素を隠すクラスと、代わりの見本を出すクラス。 */
const BAND_STEPS = [
    { below: 128, hide: "@max-[8rem]:sr-only", show: "@max-[8rem]:flex" },
    { below: 144, hide: "@max-[9rem]:sr-only", show: "@max-[9rem]:flex" },
    { below: 160, hide: "@max-[10rem]:sr-only", show: "@max-[10rem]:flex" },
    { below: 176, hide: "@max-[11rem]:sr-only", show: "@max-[11rem]:flex" },
    { below: 192, hide: "@max-[12rem]:sr-only", show: "@max-[12rem]:flex" },
    { below: 208, hide: "@max-[13rem]:sr-only", show: "@max-[13rem]:flex" },
    { below: 224, hide: "@max-[14rem]:sr-only", show: "@max-[14rem]:flex" },
] as const;

const bandNarrowerThan = (px: number): (typeof BAND_STEPS)[number] =>
    BAND_STEPS.find(({ below }) => below >= px) ?? BAND_STEPS[BAND_STEPS.length - 1];

/** 帯の手。狭ければ手番の印も省く。 */
function BandMove({ move, hideSide }: { move: string | null; hideSide: string }): ReactElement {
    const text = compactMove(move);
    const side = /^[☗☖]/.exec(text)?.[0];
    return (
        <span className="min-w-0 truncate font-medium text-wafuu-sumi" title={move ?? undefined}>
            {side && <span className={hideSide}>{side}</span>}
            {side ? text.slice(1) : text}
        </span>
    );
}

/** 盤に出している矢印と、その手。 */
export type StudyBandArrow =
    /** 最善だった手の矢印を出している。 */
    | { kind: "verdict" }
    /**
     * 次の手の矢印を出している。`showsArrow` は帯の手の矢印が盤にあるか、`status` は手がまだ分からないときに出す文。
     */
    | {
          kind: "candidates";
          showsArrow: boolean;
          move: string | null;
          detail: string | null;
          status: string;
      }
    | null;

/**
 * スマートフォンの帯に出す、指した手と、盤の矢印の手。同じ列にそろえた 2 段で比べる。
 * 小さな盤には言葉の札が出ないので、2 段目の言葉と色が、盤の矢印がどちらの手かを伝える。
 */
export function StudyBandVerdict({
    verdict,
    arrow,
    mateStatus = null,
}: {
    verdict: StudyMoveVerdict;
    arrow: StudyBandArrow;
    /** 詰みを調べた答え。指した手の代わりに出す。 */
    mateStatus?: string | null;
}): ReactElement {
    const { best, kind } = verdict;
    const next = arrow?.kind === "candidates" ? arrow : null;
    const showsBest = !next && best !== null;
    const widest = Math.max(
        ...[verdict.moveLabel, next ? next.move : (best?.label ?? null)].map((move) =>
            fullWidthCount(compactMove(move)),
        ),
    );
    const replyLabel = t("study.boardArrow.bestReplyLabel");
    // 手が切れる前に、深さ、手番の印、言葉の順に省く。字は 12px、列の間と左右の余白は合わせて 20px。
    const detailCrowds =
        fullWidthCount(replyLabel) + widest + fullWidthCount(next?.detail ?? "") > 12.3;
    const withSidePx =
        (fullWidthCount(replyLabel) +
            widest +
            fullWidthCount(formatShortStudyScore(verdict.score))) *
            12 +
        20;
    const reply = bandNarrowerThan(withSidePx - 12);
    const hideSide = bandNarrowerThan(next ? Math.max(withSidePx, 160) : 160).hide;
    const scored = (score: StudyMoveVerdict["score"]) => (
        <span className={cn("text-right", scoreClass(score))}>
            {score?.kind === "mate" ? (
                <>
                    <span className="@max-[14rem]:sr-only">{formatStudyScore(score)}</span>
                    <span aria-hidden="true" className="@[14rem]:hidden">
                        {formatShortStudyScore(score)}
                    </span>
                </>
            ) : (
                formatStudyScore(score)
            )}
        </span>
    );
    const row = (label: ReactNode, move: string | null, value: ReactNode) => (
        <div className="col-span-full grid min-w-0 grid-cols-subgrid items-center">
            <span className="flex shrink-0 items-center text-wafuu-sumi-light">{label}</span>
            <BandMove move={move} hideSide={hideSide} />
            {value}
        </div>
    );
    return (
        <div
            data-study-band-verdict={kind ?? ""}
            className={cn(
                "grid h-full min-w-0 grid-cols-[auto_minmax(0,1fr)_max-content] items-center gap-x-1.5 px-1 text-xs",
                (next || showsBest) && "grid-rows-2",
            )}
        >
            {mateStatus !== null ? (
                <span className="col-span-full truncate font-medium text-wafuu-sumi">
                    {mateStatus}
                </span>
            ) : (
                row(
                    kind === null ? (
                        t("study.playedVerdict.playedLabel")
                    ) : (
                        <VerdictLabel kind={kind} />
                    ),
                    verdict.moveLabel,
                    scored(verdict.score),
                )
            )}
            {next &&
                (next.move === null ? (
                    <span className="col-span-full truncate text-wafuu-sumi-light">
                        {next.status}
                    </span>
                ) : (
                    row(
                        <span
                            className={cn("flex", next.showsArrow && "font-medium text-study-best")}
                        >
                            <span className={reply.hide}>{replyLabel}</span>
                            {next.showsArrow && (
                                <span className={cn("hidden", reply.show)}>
                                    <StudyArrowSwatch emphasis="primary" />
                                </span>
                            )}
                        </span>,
                        next.move,
                        <span
                            className={cn(
                                "text-right tabular-nums text-wafuu-sumi-light",
                                detailCrowds ? "@max-[14rem]:sr-only" : "@max-[10.5rem]:sr-only",
                            )}
                        >
                            {next.detail}
                        </span>,
                    )
                ))}
            {showsBest &&
                row(
                    <span className={cn("flex", arrow && "font-medium text-study-best")}>
                        {/* 手と評価値が切れる幅では、短い言葉、盤の矢印と同じ見本の順に替える。 */}
                        <span
                            className={
                                widest <= 4.6
                                    ? "@max-[11.5rem]:hidden"
                                    : widest <= 6
                                      ? "@max-[12.5rem]:hidden"
                                      : "@max-[17rem]:hidden"
                            }
                        >
                            {t("study.playedVerdict.bestLabel")}
                        </span>
                        <span
                            className={cn(
                                "hidden @max-[8rem]:sr-only",
                                widest <= 4.6
                                    ? "@max-[11.5rem]:block"
                                    : widest <= 6
                                      ? "@max-[12.5rem]:block"
                                      : "@max-[17rem]:block",
                            )}
                        >
                            {t("study.playedVerdict.bestShortLabel")}
                        </span>
                        {arrow && (
                            <span className="hidden @max-[8rem]:flex">
                                <StudyArrowSwatch emphasis="review" />
                            </span>
                        )}
                    </span>,
                    best.label,
                    scored(best.score),
                )}
        </div>
    );
}
