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

/** 結果の見出し。人が片方だけなら「あなたの勝ち／負け」、それ以外は「先手の勝ち」など。 */
export function useResultHeadline(result: GameResult): {
    text: string;
    tone: "win" | "lose" | "plain";
} {
    const { sides } = useMatchState();
    const senteIsHuman = sides.sente.role === "human";
    const goteIsHuman = sides.gote.role === "human";
    if (senteIsHuman !== goteIsHuman && result.winner) {
        const mySide = senteIsHuman ? "sente" : "gote";
        return result.winner === mySide
            ? { text: "あなたの勝ち", tone: "win" }
            : { text: "あなたの負け", tone: "lose" };
    }
    return { text: getWinnerLabel(result.winner), tone: "plain" };
}

/** 終局の理由を、対局者の名前で書く（「あなたの時間切れ」「簡易AI の投了」。人同士は「先手」「後手」）。 */
export function useReasonText(result: GameResult): string {
    const { play } = useShogiMatchConfig();
    const names = play?.playerNames;
    // 同じ名前どうし（同じ AI 同士など）では、名前ではどちらか分からないので先手・後手で書く。
    const sameNames = names !== undefined && names.sente === names.gote;
    const nameOf = (side: Player): string =>
        (sameNames ? undefined : names?.[side]) ?? (side === "sente" ? "先手" : "後手");
    const reason = result.reason;
    switch (reason.kind) {
        case "time_expired":
            return `${nameOf(reason.loser)}の時間切れ`;
        case "resignation":
            return `${nameOf(reason.loser)}の投了`;
        case "checkmate":
            return `${nameOf(reason.loser)}が詰み`;
        case "win_declaration":
            return `${nameOf(reason.winner)}の入玉宣言`;
        case "repetition":
            return "千日手";
        case "perpetual_check":
            return `${nameOf(reason.loser)}の連続王手の千日手`;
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
 * 相手の帯と同じ高さに収め、終局で盤を動かさない（狭い幅では理由の方を省略する）。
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
    const { play } = useShogiMatchConfig();
    const headline = useResultHeadline(result);
    const reasonText = useReasonText(result);
    return (
        <section
            aria-label="対局結果"
            aria-live="polite"
            className={cn("flex h-9 min-w-0 items-center gap-2 overflow-hidden", className)}
        >
            <h1
                data-play-heading
                tabIndex={-1}
                className={cn(
                    "shrink-0 font-display text-xl font-semibold leading-9 outline-none",
                    winnerColorClass(result),
                )}
            >
                {headline.text}
            </h1>
            {/* 長い理由（連続王手の千日手など）は小さめの字で 2 行まで折り返し、それでも収まらなければ理由だけを
                省く。手数は折り返さない別の要素にして、狭い幅でも必ず読めるようにする（帯の高さは変えない）。 */}
            <p className="flex min-w-0 items-center gap-1 text-xs font-medium leading-4 text-wafuu-sumi">
                <span className="line-clamp-2 min-w-0">
                    {reasonText}
                    {play && play.hintCount > 0 ? ` ・ ヒント ${play.hintCount} 回` : ""}
                </span>
                <span className="shrink-0 whitespace-nowrap">・ {result.totalMoves}手まで</span>
            </p>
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
