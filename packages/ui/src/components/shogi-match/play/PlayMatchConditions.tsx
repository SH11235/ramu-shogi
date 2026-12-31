/**
 * 終局のダイアログに出す、この対局の条件（開始局面・相手の AI と強さ・読む量・あなたの手番と時間）。
 * どの AI に、どの強さ・読む量で勝ったかを、スクリーンショットにしても分かるように項目名つきで並べる。
 */

import type { Player } from "@shogi/app-core";
import { SKILL_LEVEL_MAX } from "@shogi/engine-client";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Fragment } from "react";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { formatNodeCount, formatSearchLimit } from "../utils/searchLimits";
import { resolveThreadCount, threadCapOf } from "../utils/threadOptions";
import { formatTimeRule, timeRuleInPlay } from "../utils/timeSettings";
import { averageReading } from "./PlayEngineReading";
import { startPositionLabel } from "./startPositions";

const SIDE_MARK: Record<Player, SimpleMessageId> = {
    sente: "match.matchConditions.markedSenteLabel",
    gote: "match.matchConditions.markedGoteLabel",
};

interface ConditionRow {
    id: string;
    label: string;
    value: string;
    /** 値の下に小さく添える行（この端末での平均の速さなど） */
    note?: string;
}

function useConditionRows(): ConditionRow[] {
    const { play } = useShogiMatchConfig();
    const { sides } = useMatchState();
    const { timeSettings, engineSearchLimits, engineThreads, engineOptions } = useMatchSettings();
    const { kifMoves, kifuTree } = useNavigation();
    if (!play) return [];

    // 設定の画面・対局者の帯と同じく、AI は「1手30秒」、人は「秒読み30秒」と書く。
    const timeText = (side: Player): string => {
        const isAi = sides[side].role === "engine";
        const rule = timeRuleInPlay(timeSettings[side], { isAi });
        if (!rule.enabled) return t("match.matchConditions.unlimitedTimeLabel");
        return formatTimeRule(rule, { perMove: isAi });
    };
    const engineSides = (["sente", "gote"] as const).filter(
        (side) => sides[side].role === "engine",
    );
    const humanSides = (["sente", "gote"] as const).filter((side) => sides[side].role === "human");
    const rows: ConditionRow[] = [
        {
            id: "start",
            label: t("match.matchConditions.startPositionLabel"),
            // 棋譜の途中の局面から指し始めたときは、何手目からかを添える（棋譜の最初の局面は元のまま）。
            value:
                play.startPly > 0
                    ? t("match.matchConditions.fromRecordedPosition", {
                          position: startPositionLabel(kifuTree?.startSfen ?? "startpos"),
                          ply: play.startPly,
                      })
                    : startPositionLabel(kifuTree?.startSfen ?? "startpos"),
        },
    ];

    for (const side of engineSides) {
        const setting = sides[side];
        const engine = engineOptions?.find((option) => option.id === setting.engineId);
        const name = play.playerNames[side];
        const opponent =
            engine?.kind === "external"
                ? name
                : t("match.matchConditions.opponentWithLevel", {
                      name,
                      level: setting.skillLevel?.skillLevel ?? SKILL_LEVEL_MAX,
                  });
        const limit = formatSearchLimit(engineSearchLimits[side]) ?? timeText(side);
        // この対局で指した手だけ（棋譜の途中から始めたときの、それより前の手は数えない）。
        const sideMoves = kifMoves.filter(
            (move) =>
                move.ply > play.startPly &&
                move.engineSearch &&
                (move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote")) === side,
        );
        // スレッド数は、手を決めたときにエンジンが実際に使った数を優先する（設定より少なくなることがある）。
        // 外部エンジンは登録時の設定のスレッド数で動き、その数はこちらから分からないので出さない。
        const recordedThreads = [...sideMoves].reverse().find((move) => move.engineSearch?.threads)
            ?.engineSearch?.threads;
        const threads =
            recordedThreads ??
            (engine?.kind === "external"
                ? null
                : resolveThreadCount(
                      engineThreads[side],
                      threadCapOf(engineOptions, [setting.engineId]),
                  ));
        // 時間で読む量を決めると、端末の速さで読める局面の数（＝強さ）が変わるので、実際の速さも添える。
        const average = averageReading(sideMoves);
        rows.push(
            {
                id: `${side}-engine`,
                label:
                    engineSides.length > 1
                        ? t(SIDE_MARK[side])
                        : t("match.matchConditions.opponentLabel"),
                value: opponent,
            },
            {
                id: `${side}-limit`,
                label: t("match.matchConditions.searchLimitLabel"),
                value:
                    threads === null
                        ? limit
                        : t("match.matchConditions.searchAndThreads", { limit, threads }),
                note:
                    average.nps !== null
                        ? t("match.matchConditions.averageSpeed", {
                              speed: formatNodeCount(average.nps),
                          })
                        : undefined,
            },
        );
    }
    for (const side of humanSides) {
        rows.push({
            id: `${side}-human`,
            label: humanSides.length > 1 ? t(SIDE_MARK[side]) : t("match.matchConditions.youLabel"),
            value:
                humanSides.length > 1
                    ? timeText(side)
                    : t("match.matchConditions.playerTime", {
                          side: t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
                          time: timeText(side),
                      }),
        });
    }
    return rows;
}

export function PlayMatchConditions(): ReactElement | null {
    const rows = useConditionRows();
    if (rows.length === 0) return null;
    return (
        <dl className="m-0 grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 border-t border-border pt-2">
            {rows.map((row) => (
                <Fragment key={row.id}>
                    <dt className="text-xs text-wafuu-sumi-light">{row.label}</dt>
                    <dd className="m-0 text-sm text-wafuu-sumi">
                        {row.value}
                        {row.note && (
                            <>
                                {" "}
                                <span className="block text-xs text-wafuu-sumi-light [@media(max-height:680px)]:inline-block">
                                    {row.note}
                                </span>
                            </>
                        )}
                    </dd>
                </Fragment>
            ))}
        </dl>
    );
}
