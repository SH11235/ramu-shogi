import { cn } from "@shogi/design-system";
import { formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
import { Button, SECTION_TITLE_CLASS } from "@shogi/ui";
import type { ReactElement, ReactNode } from "react";
import { formatCount } from "./format";
import {
    type LiveMatchResults,
    type PairResult,
    type PairStanding,
    type PlayerResult,
    pairResults,
    pairStanding,
    playerResults,
    type SelfplayAnalysis,
    sprtVerdict,
} from "./matchResult";
import type { MatchSummaryState } from "./useMatchSummary";

const signed = (value: number, digits = 1): string =>
    formatNumber(value, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        signDisplay: "exceptZero",
    });

const fixed = (value: number, digits: number): string =>
    formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const HEAD = "px-2 py-1.5 text-xs font-normal text-wafuu-sumi-light";
const CELL = "whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums";

const STANDING_TEXTS: Record<PairStanding, SimpleMessageId> = {
    ahead: "desktop.toolsMatchResult.aheadStanding",
    behind: "desktop.toolsMatchResult.behindStanding",
    within_error: "desktop.toolsMatchResult.withinErrorStanding",
};

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement {
    return (
        <div className="flex flex-col">
            <dt className="text-xs text-wafuu-sumi-light">{label}</dt>
            <dd className="font-mono text-sm tabular-nums text-wafuu-sumi">{children}</dd>
        </div>
    );
}

/** 勝ち負けは色で塗らず、墨の数字で出す (先手・後手の朱と藍、成否の緑と赤と意味を重ねない)。 */
function PlayersTable({ players }: { players: readonly PlayerResult[] }): ReactElement {
    return (
        <table className="w-full border-t border-border text-sm text-wafuu-sumi">
            <thead>
                <tr className="border-b border-border">
                    <th scope="col" className={cn(HEAD, "text-left")}>
                        {t("desktop.toolsMatchResult.playerColumn")}
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                        {t("desktop.toolsMatchResult.gamesColumn")}
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                        {t("desktop.toolsMatchResult.winsColumn")}
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                        {t("desktop.toolsMatchResult.lossesColumn")}
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                        {t("desktop.toolsMatchResult.drawsColumn")}
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                        {t("desktop.toolsMatchResult.scoreColumn")}
                    </th>
                </tr>
            </thead>
            <tbody>
                {players.map((player) => (
                    <tr key={player.label} className="border-b border-border">
                        <th scope="row" className="px-2 py-2 text-left text-base font-medium">
                            {player.label}
                        </th>
                        <td className={CELL}>{formatCount(player.games)}</td>
                        <td className={CELL}>{formatCount(player.wins)}</td>
                        <td className={CELL}>{formatCount(player.losses)}</td>
                        <td className={CELL}>{formatCount(player.draws)}</td>
                        <td className={CELL}>
                            {player.scorePercent === null
                                ? t("desktop.toolsMatchResult.noValue")
                                : t("desktop.toolsMatchResult.percentValue", {
                                      value: fixed(player.scorePercent, 1),
                                  })}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function eloText(pair: PairResult): string {
    if (pair.eloDiff === null) return t("desktop.toolsMatchResult.noValue");
    if (pair.eloCi95 === null) return signed(pair.eloDiff);
    return t("desktop.toolsMatchResult.plusMinusValue", {
        value: signed(pair.eloDiff),
        error: fixed(pair.eloCi95, 1),
    });
}

function PairsTable({
    pairs,
    live,
    standing: showStanding = false,
}: {
    pairs: readonly PairResult[];
    /** 対局中の数で、Elo の差はまだ無い。 */
    live: boolean;
    /** 差が誤差の範囲かどうかの列を出すか (途中までの集計には出さない)。 */
    standing?: boolean;
}): ReactElement {
    return (
        <table className="w-full border-t border-border text-sm text-wafuu-sumi">
            <thead>
                <tr className="border-b border-border">
                    <th scope="col" className={cn(HEAD, "text-left")}>
                        {t("desktop.toolsMatchResult.pairColumn")}
                    </th>
                    <th scope="col" className={cn(HEAD, "text-right")}>
                        {t("desktop.toolsMatchResult.wldColumn")}
                    </th>
                    {!live && (
                        <>
                            <th scope="col" className={cn(HEAD, "text-right")}>
                                {t("desktop.toolsMatchResult.eloColumn")}
                            </th>
                            {showStanding && (
                                <th scope="col" className={cn(HEAD, "text-left")}>
                                    {t("desktop.toolsMatchResult.standingColumn")}
                                </th>
                            )}
                        </>
                    )}
                </tr>
            </thead>
            <tbody>
                {pairs.map((pair) => {
                    const standing = pairStanding(pair);
                    return (
                        <tr
                            key={`${pair.subject}:${pair.opponent}`}
                            className="border-b border-border"
                        >
                            <th scope="row" className="break-words px-2 py-2 text-left font-medium">
                                {t("desktop.toolsMatchResult.pairValue", {
                                    subject: pair.subject,
                                    opponent: pair.opponent,
                                })}
                            </th>
                            <td className={CELL}>
                                {t("desktop.toolsMatchResult.wldValue", {
                                    wins: formatCount(pair.wins),
                                    losses: formatCount(pair.losses),
                                    draws: formatCount(pair.draws),
                                })}
                            </td>
                            {!live && (
                                <>
                                    <td className={`${CELL} font-semibold`}>{eloText(pair)}</td>
                                    {showStanding && (
                                        <td className="whitespace-nowrap px-2 py-2 text-left text-xs">
                                            {standing ? t(STANDING_TEXTS[standing]) : ""}
                                        </td>
                                    )}
                                </>
                            )}
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

/**
 * 結果の先頭に置く、決着の一文。SPRT は採否を、対局数を決めた 2 者の対局は差が誤差の範囲かどうかを言う。
 * 3 者以上の対局は 1 文にならないので、組ごとの表の「判定」の列で言う。
 */
function verdictSentence(
    analysis: SelfplayAnalysis,
    pairs: readonly PairResult[],
    partial: boolean,
): string | null {
    const sprt = analysis.sprt;
    const verdict = sprtVerdict(analysis, partial);
    if (sprt && verdict) {
        const sides = { test: sprt.test, base: sprt.base };
        switch (verdict) {
            case "accept_h1":
                return t("desktop.toolsMatchResult.acceptH1Sentence", sides);
            case "accept_h0":
                return t("desktop.toolsMatchResult.acceptH0Sentence", sides);
            case "running":
                return t("desktop.toolsMatchResult.undecidedSentence");
            case "invalid":
                return t("desktop.toolsMatchResult.invalidVerdict");
        }
    }
    // 途中で止めた対局の集計は、結論として読ませない。
    if (partial || pairs.length !== 1) return null;
    const [pair] = pairs;
    const standing = pairStanding(pair);
    if (standing === null) return null;
    const names =
        standing === "behind"
            ? { stronger: pair.opponent, weaker: pair.subject }
            : { stronger: pair.subject, weaker: pair.opponent };
    return standing === "within_error"
        ? t("desktop.toolsMatchResult.withinErrorSentence", {
              first: pair.subject,
              second: pair.opponent,
          })
        : t("desktop.toolsMatchResult.strongerSentence", names);
}

function ResultTables({
    analysis,
    order,
    partial,
}: {
    analysis: SelfplayAnalysis;
    order: readonly string[];
    partial: boolean;
}): ReactElement {
    const players = playerResults(analysis, order);
    const pairs = pairResults(analysis, order);
    const sprt = analysis.sprt;
    const sentence = verdictSentence(analysis, pairs, partial);
    return (
        <div className="flex flex-col gap-4">
            {sentence && (
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                    <p className="text-base font-semibold text-wafuu-sumi">{sentence}</p>
                    {sprt && (
                        <dl className="flex flex-wrap gap-x-7 gap-y-2">
                            <Fact label={t("desktop.toolsJob.sprtLlrMetricLabel")}>
                                {t("desktop.toolsJob.sprtLlrRangeValue", {
                                    value: fixed(sprt.stopped_at?.llr ?? sprt.llr, 2),
                                    lower: fixed(sprt.lower, 2),
                                    upper: fixed(sprt.upper, 2),
                                })}
                            </Fact>
                            {sprt.nelo && (
                                <Fact label={t("desktop.toolsMatchResult.neloLabel")}>
                                    {t("desktop.toolsMatchResult.plusMinusValue", {
                                        value: signed(sprt.nelo.value),
                                        error: fixed(sprt.nelo.ci95, 1),
                                    })}
                                </Fact>
                            )}
                            <Fact label={t("desktop.toolsMatchResult.pairsLabel")}>
                                {formatCount(sprt.stopped_at?.pairs ?? sprt.pairs)}
                            </Fact>
                        </dl>
                    )}
                </div>
            )}
            <PlayersTable players={players} />
            {pairs.length > 0 && <PairsTable pairs={pairs} live={false} standing={!partial} />}
        </div>
    );
}

/**
 * 対局評価の結果。決着の一文を先頭に、対局者ごとの勝敗、組ごとの Elo の差と誤差を表で出す。
 * 集計は、終わったジョブを開いたときに自動で 1 回読む (結果を見るために別の操作をさせない)。
 * 動いている間は集計を走らせず、ツールが進みと一緒に知らせる勝敗の数を同じ形の表で出す。
 */
export function JobMatchResult({
    state,
    order,
    active,
    live,
}: {
    state: MatchSummaryState;
    /** 設定での対局者の呼び名の並び。 */
    order: readonly string[];
    active: boolean;
    /** 対局中の勝敗。ツールが知らせていなければ null。 */
    live: LiveMatchResults | null;
}): ReactElement {
    const { summary, analysis } = state;
    const failure = state.error ?? (state.noGames ? null : (summary?.error ?? null));
    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsMatchResult.title")}</h2>
                {!active && (
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={state.loading}
                        onClick={state.refresh}
                    >
                        {t("desktop.toolsMatchResult.refreshButton")}
                    </Button>
                )}
            </div>
            {active && live?.players.every((player) => player.games === 0) ? (
                <p className="border-t border-border pt-3 text-sm text-wafuu-sumi-light">
                    {t("desktop.toolsMatchResult.waitingMessage")}
                </p>
            ) : active && live ? (
                <div className="flex flex-col gap-4">
                    <PlayersTable players={live.players} />
                    {live.pairs.length > 1 && <PairsTable pairs={live.pairs} live />}
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsMatchResult.liveNote")}
                    </p>
                </div>
            ) : analysis ? (
                <>
                    {summary?.partial && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsMatchResult.partialMessage")}
                        </p>
                    )}
                    <ResultTables
                        analysis={analysis}
                        order={order}
                        partial={summary?.partial ?? false}
                    />
                </>
            ) : (
                <p className="border-t border-border pt-3 text-sm text-wafuu-sumi-light">
                    {summary === null && state.loading
                        ? t("desktop.toolsMatchResult.loadingMessage")
                        : t(
                              active
                                  ? "desktop.toolsMatchResult.waitingMessage"
                                  : "desktop.toolsMatchResult.emptyMessage",
                          )}
                </p>
            )}
            {state.shapeMismatch && (
                <p role="alert" className="text-xs text-destructive">
                    {t("desktop.toolsMatchResult.shapeError")}
                </p>
            )}
            {failure && (
                <p role="alert" className="text-xs text-destructive">
                    {t("desktop.toolsMatchResult.loadError", { detail: failure })}
                </p>
            )}
        </section>
    );
}
