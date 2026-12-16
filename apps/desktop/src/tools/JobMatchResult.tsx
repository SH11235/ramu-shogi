import { cn } from "@shogi/design-system";
import { formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
import { Button, SECTION_TITLE_CLASS } from "@shogi/ui";
import type { ReactElement, ReactNode } from "react";
import { formatCount } from "./format";
import {
    pairResults,
    playerResults,
    type SelfplayAnalysis,
    type SprtVerdict,
    sprtVerdict,
} from "./matchResult";
import type { MatchSummaryState } from "./useMatchSummary";

const signed = (value: number, digits = 1): string =>
    `${value > 0 ? "+" : ""}${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

const fixed = (value: number, digits: number): string =>
    formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const VERDICT_TEXTS: Record<SprtVerdict, SimpleMessageId> = {
    accept_h1: "desktop.toolsMatchResult.acceptH1Verdict",
    accept_h0: "desktop.toolsMatchResult.acceptH0Verdict",
    running: "desktop.toolsMatchResult.runningVerdict",
    invalid: "desktop.toolsMatchResult.invalidVerdict",
};

const HEAD = "px-2 py-1.5 text-xs font-normal text-wafuu-sumi-light";
const CELL = "px-2 py-2 text-right font-mono tabular-nums";

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement {
    return (
        <div className="flex flex-col">
            <dt className="text-xs text-wafuu-sumi-light">{label}</dt>
            <dd className="font-mono text-sm tabular-nums text-wafuu-sumi">{children}</dd>
        </div>
    );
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
    const verdict = sprtVerdict(analysis, partial);
    return (
        <div className="flex flex-col gap-5">
            {/* 勝ち負けは色で塗らず、墨の数字で出す (先手・後手の朱と藍、成否の緑と赤と意味を重ねない)。 */}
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

            {pairs.length > 0 && (
                <table className="w-full border-t border-border text-sm text-wafuu-sumi">
                    <thead>
                        <tr className="border-b border-border">
                            <th scope="col" className={cn(HEAD, "text-left")}>
                                {t("desktop.toolsMatchResult.pairColumn")}
                            </th>
                            <th scope="col" className={cn(HEAD, "text-right")}>
                                {t("desktop.toolsMatchResult.wldColumn")}
                            </th>
                            <th scope="col" className={cn(HEAD, "text-right")}>
                                {t("desktop.toolsMatchResult.eloColumn")}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {pairs.map((pair) => (
                            <tr
                                key={`${pair.subject}:${pair.opponent}`}
                                className="border-b border-border"
                            >
                                <th scope="row" className="px-2 py-2 text-left font-medium">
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
                                <td className={`${CELL} font-semibold`}>
                                    {pair.eloDiff === null
                                        ? t("desktop.toolsMatchResult.noValue")
                                        : pair.eloCi95 === null
                                          ? signed(pair.eloDiff)
                                          : t("desktop.toolsMatchResult.plusMinusValue", {
                                                value: signed(pair.eloDiff),
                                                error: fixed(pair.eloCi95, 1),
                                            })}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}

            {sprt && verdict && (
                <div className="flex flex-col gap-2 rounded-md bg-wafuu-washi-warm px-4 py-3.5">
                    <p className="text-sm text-wafuu-sumi">
                        <span className="mr-2 text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsMatchResult.sprtLabel")}
                        </span>
                        <span className="font-semibold">{t(VERDICT_TEXTS[verdict])}</span>
                        <span className="ml-3 text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsMatchResult.sprtSidesValue", {
                                test: sprt.test,
                                base: sprt.base,
                            })}
                        </span>
                    </p>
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
                </div>
            )}
        </div>
    );
}

/**
 * 対局評価の結果。対局者ごとの勝敗、組ごとの Elo の差と誤差、SPRT の判定を表で出す。
 * 集計は、終わったジョブを開いたときに自動で 1 回読む (結果を見るために別の操作をさせない)。
 * 動いている間は集計せず、対局数と LLR は進みの面が出す。
 */
export function JobMatchResult({
    state,
    order,
    active,
}: {
    state: MatchSummaryState;
    /** 設定での対局者の呼び名の並び。 */
    order: readonly string[];
    active: boolean;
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
            {analysis ? (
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
