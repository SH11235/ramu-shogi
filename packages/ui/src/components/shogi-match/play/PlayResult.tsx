/**
 * 終局の表示（対局画面）。結果と、次にすること（もう一局・研究ノートで振り返る）を出す。
 *
 * 終局の瞬間は PlayResultDialog で知らせ、閉じたあとはここの欄が結果の見出しとして残る。
 */

import type { GameResult, Player } from "@shogi/app-core";
import { getWinnerLabel } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";
import { Button } from "../../button";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { KifuCopyButtons, KifuCopySheetButton } from "./PlayKifuCopy";
import { PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON } from "./playStyles";

/**
 * 結果の見出し。人が片方だけなら「あなたの勝ち／負け」、それ以外は「先手の勝ち」など。
 * `short` は狭い幅の結果の行に出す短い形（「勝ち」「☗勝」「引分」）。文字を大きくした 320px 幅でも 3 桁の手数と並べて省かれない 2 文字にする。
 */
export function useResultHeadline(result: GameResult): {
    text: string;
    short: string;
    tone: "win" | "lose" | "plain";
} {
    const { sides } = useMatchState();
    const senteIsHuman = sides.sente.role === "human";
    const goteIsHuman = sides.gote.role === "human";
    if (senteIsHuman !== goteIsHuman && result.winner) {
        const mySide = senteIsHuman ? "sente" : "gote";
        return result.winner === mySide
            ? { text: "あなたの勝ち", short: "勝ち", tone: "win" }
            : { text: "あなたの負け", short: "負け", tone: "lose" };
    }
    const short = result.winner === null ? "引分" : `${result.winner === "sente" ? "☗" : "☖"}勝`;
    return { text: getWinnerLabel(result.winner), short, tone: "plain" };
}

/**
 * 終局の理由を、対局者の名前で書く（「あなたの時間切れ」「簡易AI の投了」。人同士は「先手」「後手」）。
 * `omitSide` では名前を省く（勝敗の見出しの横に置き、狭い幅でも「千日手」まで読めるようにする）。
 */
export function useReasonText(result: GameResult, { omitSide = false } = {}): string {
    const { play } = useShogiMatchConfig();
    const names = play?.playerNames;
    // 同じ名前どうし（同じ AI 同士など）では、名前ではどちらか分からないので先手・後手で書く。
    const sameNames = names !== undefined && names.sente === names.gote;
    const nameOf = (side: Player): string =>
        (sameNames ? undefined : names?.[side]) ?? (side === "sente" ? "先手" : "後手");
    const of = (side: Player, what: string, particle = "の"): string =>
        omitSide ? what : `${nameOf(side)}${particle}${what}`;
    const reason = result.reason;
    switch (reason.kind) {
        case "time_expired":
            return of(reason.loser, "時間切れ");
        case "resignation":
            return of(reason.loser, "投了");
        case "checkmate":
            return of(reason.loser, "詰み", "が");
        case "win_declaration":
            return of(reason.winner, "入玉宣言");
        case "repetition":
            return "千日手";
        case "perpetual_check":
            return of(reason.loser, "連続王手の千日手");
        default: {
            // 終局の理由が増えたら、ここで型エラーにして書き足し漏れに気づけるようにする。
            const unhandled: never = reason;
            return unhandled;
        }
    }
}

/** 見出しの色は勝敗でなく、勝った側の色（先手 = 朱、後手 = 藍）。 */
export const winnerColorClass = (result: GameResult): string =>
    result.winner === "sente"
        ? "text-wafuu-shu"
        : result.winner === "gote"
          ? "text-wafuu-ai"
          : "text-wafuu-sumi";

interface PlayResultCardProps {
    /** スマホ向けに詰める（見出しと操作を小さくまとめる） */
    compact?: boolean;
    /**
     * スマホの終局後: 「研究ノートで開く」「もう一局」「設定を変える」「棋譜をコピー」を 1 行のボタンに並べる
     * （盤と手の送りを 1 画面に収めるため、リンクの行を別に取らない）。
     */
    singleRow?: boolean;
    /** 結果の見出しを出さない（`PlayResultHeadline` を別の場所に置くとき） */
    hideSummary?: boolean;
    className?: string;
}

/** 終局後の欄。結果を見出しとして出し、次の一歩を並べる。 */
export function PlayResultCard({
    compact = false,
    singleRow = false,
    hideSummary = false,
    className,
}: PlayResultCardProps): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const result = play?.gameResult;
    if (!play || !result) return null;

    if (singleRow) {
        const rowButton =
            "h-auto min-h-10 min-w-0 whitespace-normal text-balance px-0.5 py-1 text-[13px] leading-tight";
        return (
            <section className={cn("grid auto-cols-fr grid-flow-col gap-1", className)}>
                <Button
                    type="button"
                    className={cn("font-semibold", rowButton, PLAY_PRIMARY_BUTTON)}
                    onClick={play.rematch}
                >
                    もう一局
                </Button>
                {play.openStudy && (
                    <Button
                        data-usage-action="play.open_study"
                        type="button"
                        variant="outline"
                        className={cn(PLAY_OUTLINE_BUTTON, rowButton)}
                        onClick={() => play.openStudy?.()}
                    >
                        <span>
                            <span className="whitespace-nowrap">研究ノート</span>
                            <wbr />
                            <span className="whitespace-nowrap">で開く</span>
                        </span>
                    </Button>
                )}
                <Button
                    data-usage-action="play.change_settings"
                    type="button"
                    variant="outline"
                    className={cn(PLAY_OUTLINE_BUTTON, rowButton)}
                    onClick={play.newGame}
                >
                    設定を変える
                </Button>
                <KifuCopySheetButton className={rowButton} />
            </section>
        );
    }

    return (
        <section
            // 見出しを別の場所に出すときは、操作だけの欄なので「対局結果」の領域にしない（同じ名前の領域を 2 つ作らない）。
            aria-label={hideSummary ? undefined : "対局結果"}
            aria-live={hideSummary ? undefined : "polite"}
            className={cn("flex flex-col", compact ? "gap-2.5" : "gap-4", className)}
        >
            {!hideSummary && <ResultSummary result={result} compact={compact} />}
            {/* 主の操作は終局のダイアログと同じ「もう一局」。並び・言葉もダイアログと揃える。 */}
            <div className={cn("flex gap-2", compact ? "flex-row" : "flex-col")}>
                <Button
                    type="button"
                    size={compact ? "default" : "lg"}
                    className={cn(
                        "font-semibold",
                        compact ? "min-h-10 flex-1 px-2" : "h-12 w-full text-base",
                        PLAY_PRIMARY_BUTTON,
                    )}
                    onClick={play.rematch}
                >
                    もう一局
                </Button>
                <div className={cn("grid gap-2", play.openStudy ? "grid-cols-2" : "grid-cols-1")}>
                    {play.openStudy && (
                        <Button
                            data-usage-action="play.open_study"
                            type="button"
                            variant="outline"
                            className={cn(PLAY_OUTLINE_BUTTON, "min-h-10 px-2")}
                            onClick={() => play.openStudy?.()}
                        >
                            研究ノートで開く
                        </Button>
                    )}
                    <Button
                        data-usage-action="play.change_settings"
                        type="button"
                        variant="outline"
                        className={cn(PLAY_OUTLINE_BUTTON, "min-h-10 px-2")}
                        onClick={play.newGame}
                    >
                        設定を変える
                    </Button>
                </div>
            </div>
            <KifuCopyButtons />
        </section>
    );
}

/**
 * 結果の見出しと理由を 1 行で（スマホでは盤の上、相手の帯の場所に出す）。
 * 相手の帯と同じ高さに収め、終局で盤を動かさない。
 */
export function PlayResultHeadline({ className }: { className?: string }): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const result = play?.gameResult;
    if (!result) return null;
    return <ResultHeadlineLine result={result} className={className} />;
}

function ResultHeadlineLine({
    result,
    className,
}: {
    result: GameResult;
    className?: string;
}): ReactElement {
    const headline = useResultHeadline(result);
    const reasonText = useReasonText(result, { omitSide: true });
    const fullReason = useReasonText(result);
    return (
        <section
            aria-label="対局結果"
            aria-live="polite"
            className={cn("@container h-9 min-w-0 overflow-hidden", className)}
        >
            {/* 短い形に切り替えるのは、この欄が使える幅で決める（画面幅だと、文字を大きくしたときに合わない）。
                15rem は「あなたの負け」と「連続王手の千日手」が並んで収まる幅で、文字の大きさと一緒に伸びる。 */}
            <div className="flex h-full items-center gap-2 @max-[15rem]:gap-1">
                {/* 幅が足りないときに縮めて省くのは見出しの方。読み上げには常に長い形を渡す。 */}
                <h1
                    data-play-heading
                    tabIndex={-1}
                    className={cn(
                        "min-w-0 truncate font-display text-xl font-semibold leading-9 outline-none @max-[15rem]:text-lg",
                        winnerColorClass(result),
                    )}
                >
                    <span className="sr-only">{headline.text}</span>
                    <span aria-hidden className="@max-[15rem]:hidden">
                        {headline.text}
                    </span>
                    <span aria-hidden className="hidden @max-[15rem]:inline">
                        {headline.short}
                    </span>
                </h1>
                {/* 欄の幅は手数の行で決め、縮めない（文字を大きくした狭い幅でも手数を全部読めるようにする）。
                    理由は w-0 で幅の計算から外し、その幅に収まらない分だけ省く。2 行で帯と同じ高さに収め、終局で盤を動かさない。 */}
                <div className="flex grow shrink-0 flex-col text-[0.8125rem] font-medium leading-[1.125rem] text-wafuu-sumi @max-[15rem]:text-xs">
                    {/* 省いても全文を確かめられるよう、title と読み上げには名前つきの全文を渡す。 */}
                    <p className="w-0 min-w-full truncate" title={fullReason}>
                        <span className="sr-only">{fullReason}</span>
                        <span aria-hidden>{reasonText}</span>
                    </p>
                    {/* ヒントの回数は終局ダイアログに出し、この行は手数だけにして幅を取らせない。 */}
                    <p className="whitespace-nowrap">{result.totalMoves}手まで</p>
                </div>
            </div>
        </section>
    );
}

function ResultSummary({
    result,
    compact = false,
}: {
    result: GameResult;
    /** 見出しと要約を 1 行に並べる（スマホの下端の帯） */
    compact?: boolean;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const headline = useResultHeadline(result);
    const reasonText = useReasonText(result);
    return (
        <div
            className={cn(
                "flex",
                compact ? "flex-wrap items-baseline gap-x-3" : "flex-col gap-0.5",
            )}
        >
            <h1
                data-play-heading
                tabIndex={-1}
                className={cn(
                    "font-display font-semibold outline-none",
                    compact ? "text-xl" : "text-2xl",
                    winnerColorClass(result),
                )}
            >
                {headline.text}
            </h1>
            {/* 何で終わったかは、勝敗と並ぶ主な情報なので、補足の色にせず読める大きさで出す。 */}
            <p className={cn("font-medium text-wafuu-sumi", compact ? "text-sm" : "text-base")}>
                {reasonText} ・ {result.totalMoves}手まで
                {play && play.hintCount > 0 ? ` ・ ヒント ${play.hintCount} 回` : ""}
            </p>
        </div>
    );
}
