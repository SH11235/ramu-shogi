import type { KifuTree, Player, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../button";
import { cardVariants } from "../card";
import { SECTION_TITLE_CLASS } from "../heading-styles";
import type { MoveDisplayNotation } from "../shogi-match/moveDisplayNotation";
import { StudyIconButton } from "./StudyIconButton";
import { CheckIcon, CloseIcon } from "./StudyIcons";
import { StudyPvPlayButton, StudyPvWalkLine } from "./StudyPvWalkBand";
import { StudyVerdictBadge } from "./StudyVerdictBadge";
import type { StudyPvWalk } from "./studyPvWalk";
import { isStudyRetryCorrect, studyRetryLabel } from "./studyRetry";
import { formatStudyScore, studyMoveLabel, studyScoreSide } from "./studyView";
import type { StudyRetryState } from "./useStudyRetry";

export const STUDY_RETRY_HEADING_ID = "study-retry-heading";

const SIDES = [
    { side: "sente", mark: "☗", label: "common.senteLabel" },
    { side: "gote", mark: "☖", label: "common.goteLabel" },
] as const;

function MoveAndScore({
    move,
    score,
}: {
    move: string;
    score: StudyScore | null | undefined;
}): ReactElement {
    const side = studyScoreSide(score);
    return (
        <>
            <span className="min-w-0 truncate font-medium text-wafuu-sumi" title={move}>
                {move}
            </span>
            {score && (
                <span
                    className={cn(
                        "shrink-0 font-mono font-semibold tabular-nums",
                        side === "sente"
                            ? "text-wafuu-shu"
                            : side === "gote"
                              ? "text-wafuu-ai"
                              : "text-wafuu-sumi",
                    )}
                >
                    {formatStudyScore(score)}
                </span>
            )}
        </>
    );
}

/** 答えの段。問い・外れ・正解・答えのどれでも同じ高さにする（ボタンの位置を動かさない）。 */
function AnswerLine({
    state,
    item,
    labelOf,
}: {
    state: StudyRetryState;
    item: NonNullable<StudyRetryState["item"]>;
    labelOf: (usi: string) => string;
}): ReactElement {
    const { attempt, best, revealed } = state;
    if (isStudyRetryCorrect(attempt) && attempt) {
        return (
            <>
                <span className="flex shrink-0 items-center gap-1 font-medium text-study-best">
                    <CheckIcon className="size-4" />
                    {attempt.outcome === "best"
                        ? t("study.retry.correctLabel")
                        : t("study.retry.goodLabel")}
                </span>
                <MoveAndScore move={labelOf(attempt.usi)} score={attempt.score} />
            </>
        );
    }
    if (attempt?.outcome === "unknown") {
        return (
            <span className="text-wafuu-sumi">
                {t("study.retry.unknownStatus", { move: labelOf(attempt.usi) })}
            </span>
        );
    }
    if (attempt && (attempt.outcome === "blunder" || attempt.outcome === "dubious")) {
        return (
            <>
                <StudyVerdictBadge kind={attempt.outcome} />
                <MoveAndScore move={labelOf(attempt.usi)} score={attempt.score} />
            </>
        );
    }
    if (revealed && best) {
        return (
            <>
                <span className="shrink-0 font-medium text-study-best">
                    {t("study.playedVerdict.bestLabel")}
                </span>
                <MoveAndScore move={labelOf(best.usi)} score={best.score} />
            </>
        );
    }
    return (
        <span className="text-wafuu-sumi">
            {t("study.retry.questionLabel", {
                side: t(item.side === "sente" ? "common.senteLabel" : "common.goteLabel"),
            })}
        </span>
    );
}

/** 悪手・疑問手を盤で解き直している間、候補手の欄の代わりに出す欄。答えにつながる値は出さない。 */
export function StudyRetryPanel({
    state,
    tree,
    notation,
    onSelectSide,
    onReveal,
    onNext,
    onRestart,
    onReturn,
    onPreviewBest,
    walk = null,
    onEndWalk,
    onToggleWalk,
    onEnd,
}: {
    state: StudyRetryState;
    tree: KifuTree;
    notation: MoveDisplayNotation;
    onSelectSide: (side: Player) => void;
    onReveal: () => void;
    onNext: () => void;
    onRestart: () => void;
    onReturn: () => void;
    onPreviewBest: () => void;
    /** 答えの読み筋を盤でたどっている間の、いまの位置。 */
    walk?: StudyPvWalk | null;
    onEndWalk: () => void;
    onToggleWalk: () => void;
    onEnd: () => void;
}): ReactElement {
    const { item, side, counts, index, total } = state;
    const answered = state.revealed || isStudyRetryCorrect(state.attempt);
    return (
        <section
            aria-labelledby={STUDY_RETRY_HEADING_ID}
            data-study-retry=""
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex flex-col gap-2 px-3 py-2",
            )}
        >
            <div className="flex items-center gap-2">
                <h2
                    id={STUDY_RETRY_HEADING_ID}
                    tabIndex={-1}
                    className={cn(SECTION_TITLE_CLASS, "min-w-0 truncate focus:outline-none")}
                >
                    {t("study.retry.startButton")}
                </h2>
                {item && (
                    <span className="shrink-0 font-mono text-sm tabular-nums text-wafuu-sumi-light">
                        {index + 1} / {total}
                    </span>
                )}
                <fieldset className="m-0 ml-auto flex shrink-0 overflow-hidden rounded-md border border-border p-0">
                    <legend className="sr-only">{t("study.retry.sideLegend")}</legend>
                    {SIDES.map((option) => (
                        <button
                            key={option.side}
                            type="button"
                            aria-pressed={side === option.side}
                            aria-label={t("study.retry.sideButton", {
                                side: t(option.label),
                                count: counts[option.side],
                            })}
                            disabled={counts[option.side] === 0}
                            onClick={() => onSelectSide(option.side)}
                            className={cn(
                                "flex h-9 min-w-11 items-center justify-center gap-1 px-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50",
                                side === option.side
                                    ? "bg-secondary font-semibold text-wafuu-sumi"
                                    : "text-wafuu-sumi-light enabled:hover:bg-muted/60",
                            )}
                        >
                            <span aria-hidden="true">{option.mark}</span>
                            <span className="font-mono tabular-nums">{counts[option.side]}</span>
                        </button>
                    ))}
                </fieldset>
                <StudyIconButton
                    label={t("study.retry.endButton")}
                    className="-mr-2"
                    onClick={onEnd}
                >
                    <CloseIcon />
                </StudyIconButton>
            </div>
            {item ? (
                <>
                    <div className="flex h-6 items-center gap-2 text-sm">
                        <span className="shrink-0 text-wafuu-sumi-light">
                            {t("study.retry.playedLabel")}
                        </span>
                        <StudyVerdictBadge kind={item.kind} />
                        <MoveAndScore
                            move={t("study.position.moveLabel", {
                                ply: item.ply,
                                move: studyMoveLabel(tree, item.nodeId, notation),
                            })}
                            score={state.playedScore}
                        />
                    </div>
                    <div className="flex h-11 gap-1.5">
                        {walk && (
                            <StudyPvPlayButton
                                walk={walk}
                                onToggle={onToggleWalk}
                                className="h-full"
                            />
                        )}
                        <output
                            aria-live={walk?.playing ? "off" : undefined}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-wafuu-washi-warm px-2 text-sm leading-tight"
                            data-study-retry-answer={
                                state.attempt?.outcome ?? (state.revealed ? "revealed" : "")
                            }
                        >
                            {walk ? (
                                <StudyPvWalkLine walk={walk} />
                            ) : state.atQuestion ? (
                                <AnswerLine
                                    state={state}
                                    item={item}
                                    labelOf={(usi) => studyRetryLabel(tree, item, usi, notation)}
                                />
                            ) : (
                                t("study.retry.awayStatus")
                            )}
                        </output>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        {state.atQuestion ? (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={walk ? onEndWalk : answered ? onPreviewBest : onReveal}
                            >
                                {walk
                                    ? t("study.retry.returnButton")
                                    : answered
                                      ? t("study.retry.previewButton")
                                      : t("study.retry.revealButton")}
                            </Button>
                        ) : (
                            <Button type="button" variant="outline" onClick={onReturn}>
                                {t("study.retry.returnButton")}
                            </Button>
                        )}
                        <Button type="button" variant="outline" onClick={onNext}>
                            {answered ? t("study.retry.nextButton") : t("study.retry.skipButton")}
                        </Button>
                    </div>
                </>
            ) : (
                <>
                    <output className="flex h-[4.75rem] items-center justify-center gap-2 rounded-md bg-wafuu-washi-warm px-2 text-sm text-wafuu-sumi">
                        {t("study.retry.resultLabel", { solved: state.solvedCount, total })}
                    </output>
                    <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" onClick={onRestart}>
                            {t("study.retry.restartButton")}
                        </Button>
                        <Button type="button" variant="outline" onClick={onEnd}>
                            {t("study.retry.endButton")}
                        </Button>
                    </div>
                </>
            )}
        </section>
    );
}
