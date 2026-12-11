import type { StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useId } from "react";
import { RamRunningIcon } from "../ram-running-icon";
import { PlayIcon } from "./StudyIcons";
import { type StudyReadMode, StudyReadModeGroup } from "./StudyReadModeGroup";
import { formatStudyScore, studyScoreSide } from "./studyView";

/** 帯の 1 段に出す読み（最善手・評価値・深さ）。 */
export interface StudyBandLine {
    /** この局面から指す最善手の表記（例: `☗2五歩(26)`）。 */
    bestMove: string | null;
    score: StudyScore | null;
    depth: number | null;
}

/** 指した手の判定。悪手・疑問手は評価値の落差、最善手は 1 手前の局面の最善手と同じ手。 */
export type StudyBandVerdict = "blunder" | "dubious" | "best";

/** 解析済みの局面で、この局面へ来た手と 1 手前の局面の最善手を並べる値。 */
export interface StudyBandPlayed {
    /** この局面へ来た手の表記。 */
    move: string;
    /** 指した後の局面（この局面）の評価値と深さ。 */
    score: StudyScore | null;
    depth: number | null;
    verdict: StudyBandVerdict | null;
    /** 1 手前の局面の最善手。`verdict` が最善手のときは null。 */
    best: StudyBandLine | null;
    /** 1 手前の局面から最善手の読み筋を盤で見せる。 */
    onPlayBest?: () => void;
}

const VERDICT_BADGE: Record<
    StudyBandVerdict,
    { label: SimpleMessageId; shortLabel: SimpleMessageId; className: string }
> = {
    blunder: {
        label: "study.reviewList.blunderBadge",
        shortLabel: "study.positionBand.blunderShortBadge",
        className: "border-study-blunder-border bg-study-blunder-bg text-study-blunder",
    },
    dubious: {
        label: "study.reviewList.mistakeBadge",
        shortLabel: "study.positionBand.mistakeShortBadge",
        className: "border-study-dubious-border bg-study-dubious-bg text-study-dubious",
    },
    best: {
        label: "study.positionBand.bestVerdict",
        shortLabel: "study.positionBand.bestVerdict",
        className: "border-border text-wafuu-sumi-light",
    },
};

export function studyBandScoreColor(line?: StudyBandLine | null): string {
    const side = studyScoreSide(line?.score ?? null);
    return side === "sente"
        ? "text-wafuu-shu"
        : side === "gote"
          ? "text-wafuu-ai"
          : "text-wafuu-sumi";
}

/**
 * 局面のこの読みと、読み方のグループ（PC は候補手の欄の上、スマートフォンは局面の移動の下）。
 * 読んでいる間は左でラムが走る。手と評価値は 1 段で、今の読みが記録に届くまでは記録、届いたら今の読みを
 * 同じ段に出す（替わっても位置が動かないように）。高さと右側の幅は固定し、読み始め・読み終わり・桁数の
 * 変化で並びが動かないようにする。
 */
export function StudyPositionBand({
    live,
    record,
    reading,
    notice = null,
    noticeShort,
    awaitingFirstReading = false,
    readMode,
    onPlayRecord,
    singleRow = false,
    played = null,
    playedLayout = "rows",
}: {
    /** この局面を読んでいる途中の値。読んでいなければ null（途中の値がまだ無ければ、各欄が null）。 */
    live: StudyBandLine | null;
    /** 保存してある、この局面のいちばん深い読み。無ければ null。 */
    record: StudyBandLine | null;
    /** この局面を読んでいる（読み始めるところも含む）。 */
    reading: boolean;
    /** 読んでいないときに下の段に出す知らせ（読み終えたこと など）。止まったラムを添える。 */
    notice?: string | null;
    /** 知らせを画面に出すときの短い言い方（全文は読み上げと、マウスを載せたときに出す）。 */
    noticeShort?: string;
    /** 読み始めたが、最初の読みがまだ届いていない（AI の読み込み・エンジンの起動を待っている）。 */
    awaitingFirstReading?: boolean;
    /** 渡さなければ読み方のグループを出さない（編集できないとき）。`status` は画面読み上げ向けの状態。 */
    readMode?: {
        passEnabled: boolean;
        mode: StudyReadMode;
        onChange: (mode: StudyReadMode) => void;
        disabled: Partial<Record<StudyReadMode, boolean>>;
        status: string | null;
    };
    /**
     * 記録の段を押したとき、その読み筋を盤で見せる。読んでいる間は候補手の欄に記録を出さないので、
     * 記録の読み筋はここから見る。読み筋が無ければ渡さない。
     */
    onPlayRecord?: () => void;
    /**
     * 帯を 1 段にして、読み方のグループと同じ行に並べる（スマートフォン。盤と候補手の一覧を送らずに
     * 1 画面に収めるため）。手と評価値の下に、記録か今の読みかと深さ（読み終えたら知らせ）を小さく出し、
     * 進み具合は候補手の欄の見出しに任せる。
     */
    singleRow?: boolean;
    /**
     * 解析済みの局面で、この局面へ来た手・1 手前の局面の最善手・判定。読んでいない間は、この局面の記録の
     * 代わりにこれを出す（この局面の最善手は候補手の欄に任せる）。
     */
    played?: StudyBandPlayed | null;
    /** `note`: 帯の段はこの局面の記録のままにし、下の小さな段だけを判定と 1 手前の最善手に替える。 */
    playedLayout?: "rows" | "note";
}): ReactElement {
    const statusId = useId();
    // 評価値の無い結果でも、最善手があれば記録として出す。
    const hasRecord = record !== null && (record.score !== null || record.bestMove !== null);
    const shownNotice = reading ? null : notice;
    // 記録の段に ▷ が付くときは、ほかの段にも同じ幅を空けて、評価値と深さの右端をそろえる。
    const playSlot = hasRecord && onPlayRecord !== undefined;
    // 今の読みが記録に届くまでは記録を 1 段で出し、届いたら同じ段を今の読みに替える（段の数を変えず、
    // 手と評価値をいつも帯の上下の中央に置く）。
    const showsRecordWhileReading = reading && hasRecord && live === null;
    const showsPlayed = !reading && played !== null && playedLayout === "rows";
    const playedNote =
        !reading && played !== null && playedLayout === "note" ? (
            <StudyPlayedVerdict played={played} compact />
        ) : undefined;
    const upper = showsPlayed ? (
        <PlayedRows played={played} stacked={singleRow} />
    ) : showsRecordWhileReading ? (
        <BandRow
            label={t("study.positionBand.recordedLabel")}
            line={record}
            empty="—"
            primary
            playSlot={playSlot}
            onPlay={onPlayRecord}
            stacked={singleRow}
        />
    ) : reading ? (
        <BandRow
            label={
                <>
                    {t("study.positionBand.liveLabel")}
                    {/* ラムは読み上げないので、上の段が今の読みだと名前で伝える。 */}
                    <span className="sr-only">{t("study.positionBand.liveAccessibleLabel")}</span>
                </>
            }
            line={live}
            empty={
                awaitingFirstReading
                    ? t("study.positionBand.preparingLabel")
                    : t("study.positionBand.readingLabel")
            }
            primary
            playSlot={playSlot}
            stacked={singleRow}
        />
    ) : (
        <BandRow
            label={hasRecord ? t("study.positionBand.recordedLabel") : null}
            line={record}
            empty={hasRecord ? "—" : t("study.positionBand.unanalyzedLabel")}
            primary
            playSlot={playSlot}
            onPlay={hasRecord ? onPlayRecord : undefined}
            stacked={singleRow}
            note={singleRow && shownNotice !== null ? (noticeShort ?? shownNotice) : undefined}
            subOverride={singleRow ? playedNote : undefined}
        />
    );
    // 読んでいる間は走るラム、読み終えた知らせには止まったラム。読んでいないときは出さない。
    const ram = reading ? "running" : shownNotice !== null ? "stopped" : null;
    return (
        <div
            className={cn(
                singleRow ? "flex items-stretch gap-1.5" : "flex flex-col gap-1.5",
                !singleRow &&
                    !hasRecord &&
                    !reading &&
                    !shownNotice &&
                    "md:flex-row md:flex-wrap md:items-center md:justify-between",
            )}
        >
            <div
                className={cn(
                    "flex items-center rounded-lg border border-border bg-wafuu-washi-warm text-sm",
                    // 1 段の帯は読み方のボタン（枠込み 42px）と同じ高さを保つ。読み方を出さない公開ノートでも、
                    // 記録の有無で帯の段数が変わって下の欄が上下しないようにする。
                    singleRow ? "min-h-[42px] min-w-0 flex-1" : "h-14",
                    !singleRow &&
                        !hasRecord &&
                        !reading &&
                        !shownNotice &&
                        "md:h-auto md:border-0 md:bg-transparent",
                )}
            >
                {ram && (
                    <RamRunningIcon
                        running={ram === "running"}
                        className={
                            singleRow ? "ml-2 max-[359px]:ml-1.5" : "ml-2.5 max-[359px]:ml-2"
                        }
                    />
                )}
                {/* 読んでいる間に何度も変わるので、読み上げの領域にはしない（帯全体が繰り返し読み上げられて
                    しまう）。 */}
                <output
                    aria-label={t("study.positionBand.bestMoveLabel")}
                    aria-live="off"
                    className={cn(
                        "flex min-w-0 flex-1 flex-col justify-center gap-0.5",
                        singleRow
                            ? "px-1.5 max-[359px]:px-1"
                            : "pl-2.5 pr-2 max-[359px]:pl-2 max-[359px]:pr-1.5",
                    )}
                >
                    {upper}
                    {singleRow || showsPlayed ? null : shownNotice !== null ? (
                        <span
                            aria-hidden="true"
                            className="truncate text-xs text-wafuu-sumi max-[359px]:text-xs"
                            title={shownNotice}
                        >
                            {noticeShort ?? shownNotice}
                        </span>
                    ) : null}
                </output>
                {/* 帯のほかの値は読み上げないが、読み終えたことは知らせる。読み上げの領域は先に置いておき、
                    文だけを入れ替える（領域と文を同時に足すと読み上げられないことがある）。 */}
                <span role="status" className="sr-only">
                    {shownNotice ?? ""}
                </span>
            </div>
            {readMode && (
                <div className={singleRow ? "shrink-0" : undefined}>
                    <StudyReadModeGroup
                        // 帯と同じ行に並べるときは、帯の手の表記を削らないよう、横の余白を詰めてボタンを名前の幅にする。
                        className={
                            singleRow
                                ? "grid-flow-col grid-cols-none auto-cols-auto [&>button]:px-1.5 max-[359px]:[&>button]:px-1"
                                : undefined
                        }
                        describedBy={statusId}
                        passEnabled={readMode.passEnabled}
                        mode={readMode.mode}
                        onChange={readMode.onChange}
                        disabled={readMode.disabled}
                    />
                    <span id={statusId} className="sr-only">
                        {readMode.status ?? ""}
                    </span>
                </div>
            )}
        </div>
    );
}

/**
 * この局面へ来た手と、1 手前の局面の最善手を同じ形の 2 段で並べる（PC）。スマートフォンは指した手と判定を
 * 上の段に、最善手を下の小さな段に出す。最善手を指したときは 1 段だけにする。
 */
function PlayedRows({
    played,
    stacked,
}: {
    played: StudyBandPlayed;
    stacked: boolean;
}): ReactElement {
    // 行頭には判定の札を置き、判定が無ければ「この手」と書く（最善の段の「最善」と同じ列）。
    const lead = played.verdict ? (
        <span
            className={cn(
                "shrink-0 rounded border px-1 text-xs font-medium",
                VERDICT_BADGE[played.verdict].className,
            )}
        >
            {/* 幅の狭い画面では短い札にして、指した手の表記を切らさない（日本語は同じ札）。 */}
            <span className="max-[359px]:sr-only">{t(VERDICT_BADGE[played.verdict].label)}</span>
            <span aria-hidden="true" className="hidden max-[359px]:inline">
                {t(VERDICT_BADGE[played.verdict].shortLabel)}
            </span>
            <span className="sr-only">{t("study.positionBand.playedLabel")}</span>
        </span>
    ) : (
        <span className="shrink-0 text-xs text-wafuu-sumi-light">
            {t("study.positionBand.playedLabel")}
        </span>
    );
    const scoreEl = (score: StudyScore | null, primary: boolean) => (
        <span
            className={cn(
                "whitespace-nowrap text-right font-mono tabular-nums",
                primary
                    ? cn("min-w-[5ch] max-[399px]:min-w-0 max-[399px]:text-xs", scoreColor(score))
                    : "text-xs",
            )}
        >
            {formatStudyScore(score)}
        </span>
    );
    const depthEl = (depth: number | null) => (
        <span className="min-w-[3.75em] whitespace-nowrap text-xs tabular-nums text-wafuu-sumi-light">
            {depth !== null ? t("study.positionBand.depthLabel", { depth }) : null}
        </span>
    );
    const leadSlot = (content: ReactNode) => (
        <span
            className={cn("flex shrink-0", stacked ? "min-w-10 max-[359px]:min-w-0" : "min-w-12")}
        >
            {content}
        </span>
    );
    const moveText = (move: string | null) => (move ?? "—").replace(/\(\d\d\)$/, "");
    const best = played.best;
    const onPlayBest = best?.bestMove ? played.onPlayBest : undefined;
    const playIcon = onPlayBest && (
        <PlayIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-wafuu-sumi-light" />
    );
    const wrapPlay = (className: string, content: ReactNode) =>
        onPlayBest ? (
            <button
                type="button"
                onClick={onPlayBest}
                className={cn(
                    className,
                    "-mx-1 rounded-sm px-1 text-left hover:bg-wafuu-washi active:bg-wafuu-washi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
            >
                {content}
                <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
            </button>
        ) : (
            <span className={className}>{content}</span>
        );
    if (stacked) {
        return (
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                    {leadSlot(lead)}
                    <span className="min-w-0 truncate text-wafuu-sumi" title={played.move}>
                        {moveText(played.move)}
                    </span>
                    <span className="ml-auto flex shrink-0">{scoreEl(played.score, true)}</span>
                </span>
                {best !== null &&
                    wrapPlay(
                        "flex h-4 min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-xs leading-4 text-wafuu-sumi-light",
                        <>
                            {leadSlot(t("study.positionBand.bestLabel"))}
                            <span
                                className={cn(
                                    "min-w-0 truncate text-wafuu-sumi",
                                    // 押せる段は、手に薄い下線を引いて示す（記録の段と同じ）。
                                    onPlayBest &&
                                        "underline decoration-wafuu-sumi-light decoration-dotted underline-offset-2",
                                )}
                                title={best.bestMove ?? undefined}
                            >
                                {moveText(best.bestMove)}
                            </span>
                            <span className="ml-auto shrink-0">{scoreEl(best.score, false)}</span>
                        </>,
                    )}
            </span>
        );
    }
    const rowClass = "flex min-w-0 items-baseline gap-1.5";
    return (
        <>
            <span className={rowClass}>
                {leadSlot(lead)}
                <span className="min-w-0 truncate text-wafuu-sumi" title={played.move}>
                    {moveText(played.move)}
                </span>
                <span className="ml-auto flex shrink-0 items-baseline gap-1.5">
                    {scoreEl(played.score, true)}
                    {depthEl(played.depth)}
                </span>
                <span aria-hidden="true" className="flex w-4 shrink-0" />
            </span>
            {best !== null &&
                wrapPlay(
                    rowClass,
                    <>
                        {leadSlot(
                            <span className="text-xs text-wafuu-sumi-light">
                                {t("study.positionBand.bestLabel")}
                            </span>,
                        )}
                        <span
                            className="min-w-0 truncate text-wafuu-sumi"
                            title={best.bestMove ?? undefined}
                        >
                            {moveText(best.bestMove)}
                        </span>
                        <span className="ml-auto flex shrink-0 items-baseline gap-1.5">
                            {scoreEl(best.score, true)}
                            {depthEl(best.depth)}
                        </span>
                        <span className="flex w-4 shrink-0 self-center">{playIcon}</span>
                    </>,
                )}
        </>
    );
}

/**
 * 判定の札と 1 手前の局面の最善手を 1 行で出す（PC の盤の上の見出しの行、スマートフォンの帯の下の段）。
 */
export function StudyPlayedVerdict({
    played,
    compact = false,
}: {
    played: StudyBandPlayed;
    compact?: boolean;
}): ReactElement {
    const best = played.best;
    const onPlayBest = best?.bestMove ? played.onPlayBest : undefined;
    const bestEl = best !== null && (
        <span className="flex min-w-0 items-baseline gap-1">
            <span className="shrink-0 text-xs text-wafuu-sumi-light">
                {t("study.positionBand.bestLabel")}
            </span>
            <span
                className={cn(
                    "min-w-0 truncate text-wafuu-sumi",
                    compact ? "text-xs" : "text-sm",
                    !compact &&
                        onPlayBest &&
                        "underline decoration-wafuu-sumi-light decoration-dotted underline-offset-2",
                )}
            >
                {(best.bestMove ?? "—").replace(/\(\d\d\)$/, "")}
            </span>
            <span
                className={cn(
                    "shrink-0 whitespace-nowrap font-mono text-xs tabular-nums",
                    compact ? "text-wafuu-sumi-light" : scoreColor(best.score),
                )}
            >
                {formatStudyScore(best.score)}
            </span>
            {!compact && onPlayBest && (
                <PlayIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-wafuu-sumi-light" />
            )}
        </span>
    );
    const badge = played.verdict && (
        <span
            className={cn(
                "shrink-0 rounded border px-1 text-xs font-medium",
                compact && "leading-4",
                VERDICT_BADGE[played.verdict].className,
            )}
        >
            {t(VERDICT_BADGE[played.verdict].label)}
        </span>
    );
    const content = (
        <>
            {badge}
            {bestEl}
        </>
    );
    const className = "flex min-w-0 items-center gap-1.5";
    if (!onPlayBest || compact) return <span className={className}>{content}</span>;
    return (
        <button
            type="button"
            onClick={onPlayBest}
            className={cn(
                className,
                "-mx-1 rounded-sm px-1 hover:bg-wafuu-washi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
        >
            {content}
            <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
        </button>
    );
}

const scoreColor = (score: StudyScore | null): string =>
    studyBandScoreColor({ bestMove: null, score, depth: null });

function BandRow({
    label,
    line,
    empty,
    primary,
    playSlot,
    onPlay,
    stacked = false,
    note,
    subOverride,
}: {
    label: ReactNode;
    line: StudyBandLine | null;
    /** 最善手が無いときに出す言葉。 */
    empty: string;
    /** 上の段（主に見る値）。下の段は控えめに出す。 */
    primary: boolean;
    /** ▷ の幅を空けておく（同じ帯のどこかの段に ▷ が付くとき）。 */
    playSlot: boolean;
    /** 渡すと段全体を押せるようにし、読み筋を盤で見せる。 */
    onPlay?: () => void;
    /**
     * 名前と深さを手と評価値の下の小さな段に移す（読み方と同じ行に並べる狭い帯で、手の表記を切らさないため）。
     */
    stacked?: boolean;
    /** `stacked` のとき、下の段に名前と深さの代わりに出す知らせ。 */
    note?: string;
    subOverride?: ReactNode;
}): ReactElement {
    const scoreText = formatStudyScore(line?.score ?? null);
    const bestMove = line?.bestMove ?? null;
    const rowClass = cn(
        stacked
            ? "flex min-w-0 items-center gap-1.5"
            : "flex min-w-0 items-baseline gap-1.5 max-[359px]:gap-1",
        !primary && "text-wafuu-sumi-light",
    );
    const labelEl = label !== null && (
        <span className="flex w-[2.5em] shrink-0 text-xs text-wafuu-sumi-light max-[359px]:w-[2.2em] max-[359px]:text-xs">
            {label}
        </span>
    );
    // 移動元（「(26)」）は省く（狭い画面で手そのものを切らさないため）。
    const moveEl = (
        <span
            className={cn(
                "min-w-0 truncate",
                // 押せる段は、手に薄い下線を引いて示す。
                onPlay &&
                    bestMove &&
                    "underline decoration-wafuu-sumi-light decoration-dotted underline-offset-4",
                primary
                    ? bestMove
                        ? "text-wafuu-sumi"
                        : "text-wafuu-sumi-light"
                    : "max-[399px]:text-xs",
            )}
            title={bestMove ?? undefined}
        >
            {bestMove ? bestMove.replace(/\(\d\d\)$/, "") : empty}
        </span>
    );
    const depthText =
        line?.depth != null ? t("study.positionBand.depthLabel", { depth: line.depth }) : null;
    const scoreEl = line && (scoreText !== "" || (!stacked && depthText !== null)) && (
        <span className="ml-auto flex shrink-0 items-baseline gap-1.5 max-[359px]:gap-1">
            <span
                className={cn(
                    // 桁数が変わっても手の表記の切れる位置が動かないよう、幅を取っておく（幅の
                    // 狭い画面では手の表記を優先する）。
                    "min-w-[5ch] whitespace-nowrap text-right font-mono tabular-nums max-[399px]:min-w-0",
                    !primary ? "text-xs" : cn("max-[399px]:text-xs", studyBandScoreColor(line)),
                )}
            >
                {scoreText}
            </span>
            {/* 読み始めの浅い値は振れるので、どれだけ読んだ値かを添える。 */}
            {!stacked && (
                <span className="min-w-[3.75em] whitespace-nowrap text-xs tabular-nums text-wafuu-sumi-light max-[359px]:min-w-0">
                    {depthText}
                </span>
            )}
        </span>
    );
    // 幅の狭い画面では手の表記を優先して印の幅を空けない（段全体は押せる）。
    const playEl = (playSlot || onPlay) && (
        <span aria-hidden="true" className="flex w-4 shrink-0 self-center max-[359px]:hidden">
            {/* 候補手の行の ▷ と同じ色にする（同じ「盤で見る」操作）。 */}
            {onPlay && <PlayIcon className="h-4 w-4 text-wafuu-sumi-light" />}
        </span>
    );
    const sub =
        subOverride !== undefined ? (
            subOverride
        ) : note !== undefined ? (
            <>
                <span aria-hidden="true" className="truncate" title={note}>
                    {note}
                </span>
                {/* 知らせに替えても、どの値の段か（記録・深さ）は読み上げで伝える。 */}
                <span className="sr-only">
                    {label}
                    {label !== null && depthText !== null && " "}
                    {depthText}
                </span>
            </>
        ) : label !== null || depthText !== null ? (
            <>
                {label}
                {label !== null && depthText !== null && (
                    <span aria-hidden="true">{t("study.readingProgress.statSeparator")}</span>
                )}
                {depthText !== null && <span className="tabular-nums">{depthText}</span>}
            </>
        ) : null;
    const content = stacked ? (
        <>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-baseline gap-1.5">
                    {moveEl}
                    {scoreEl}
                </span>
                {sub !== null && (
                    <span className="flex h-4 min-w-0 items-baseline overflow-hidden whitespace-nowrap text-xs leading-4 text-wafuu-sumi-light">
                        {sub}
                    </span>
                )}
            </span>
            {playEl}
            {onPlay && <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>}
        </>
    ) : (
        <>
            {labelEl}
            {moveEl}
            {scoreEl}
            {playEl}
            {onPlay && <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>}
        </>
    );
    if (!onPlay) return <span className={rowClass}>{content}</span>;
    return (
        <button
            type="button"
            onClick={onPlay}
            className={cn(
                rowClass,
                "-mx-1 rounded-sm px-1 text-left hover:bg-wafuu-washi active:bg-wafuu-washi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
        >
            {content}
        </button>
    );
}
