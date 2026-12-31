import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import {
    ClockText,
    clockSeconds,
    describeRemaining,
    isClockUrgent,
} from "../shogi-match/components/ClockText";
import { COUNTDOWN_SECONDS } from "../shogi-match/hooks/useCountdownSound";
import type { OnlineClockFace } from "./useOnlineClock";

interface PlayerHeaderProps {
    name: string;
    seat: "b" | "w";
    /** 時計が動いている側か。終局後はどちらも偽 */
    isActive: boolean;
    clock: OnlineClockFace;
    /** 部屋の持ち時間と秒読み。時計の幅を、この対局でいちばん長い文に合わせて取っておく */
    timeLimit: OnlineClockFace;
    /** 時間切れの無い対局。残り時間は常に 0 なので、時計の代わりに「無制限」と出す */
    unlimited?: boolean;
    isOffline: boolean;
    /** undefined = パス権機能が無効、数値 = 残りパス権数 */
    passRightsCount?: number;
    /** 終局の結果。負けた側には出さない。パス権と一緒には渡さない（狭い列では同じ場所に出る） */
    outcome?: "won" | "draw";
    /** 渡すと、1 人以上のときに観戦者の人数を出す */
    spectators?: number;
    /** row は 1 行（高さ 40px）、stacked は名前と時計を 2 行に分ける（盤の横の狭い列） */
    layout: "row" | "stacked";
}

/** 対局者の名前と時計。印が増えても高さは変えず、足りない幅は名前だけを縮める */
export function PlayerHeader({
    name,
    seat,
    isActive,
    clock,
    timeLimit,
    unlimited = false,
    isOffline,
    passRightsCount,
    outcome,
    spectators,
    layout,
}: PlayerHeaderProps): ReactElement {
    const nameLabel = (
        <span
            title={name}
            className={cn(
                "min-w-0 truncate text-sm font-semibold",
                seat === "b" ? "text-wafuu-shu" : "text-wafuu-ai",
            )}
        >
            {seat === "b" ? "▲" : "△"} {name}
        </span>
    );
    const outcomeMark = outcome && (
        <span className="shrink-0 whitespace-nowrap text-sm font-bold text-wafuu-sumi">
            {t(
                outcome === "won"
                    ? "onlineGame.result.wonShortLabel"
                    : "onlineGame.result.drawMessage",
            )}
        </span>
    );
    const offlineMark = (
        // 読み上げは、要素が先にあって中身が変わったときに働く。空の間は、並びの間隔だけを打ち消す
        <span
            role="status"
            className="shrink-0 whitespace-nowrap text-xs text-destructive empty:-ml-2"
        >
            {isOffline ? t("onlineGame.playerHeader.disconnectedLabel") : null}
        </span>
    );
    const passRights = passRightsCount !== undefined && (
        <span
            className={cn(
                "shrink-0 whitespace-nowrap text-xs tabular-nums",
                passRightsCount > 0 ? "text-wafuu-sumi-light" : "text-wafuu-sumi-light/50",
            )}
        >
            {t("onlineGame.playerHeader.passRightsLabel", { count: passRightsCount })}
        </span>
    );
    // 0 人の間に場所を取ると、狭い列では短い名前まで切れる。右端に寄せた印は人数が出ても動かない
    const spectatorCount = !!spectators && <SpectatorCount count={spectators} />;
    const clockCell = (
        <span
            className={cn(
                "shrink-0 font-mono text-base leading-5 tabular-nums",
                isActive ? "font-semibold text-primary" : "text-wafuu-sumi-light",
            )}
        >
            {unlimited ? (
                <span className="font-sans text-xs">
                    {t("onlineGame.playerHeader.unlimitedTimeLabel")}
                </span>
            ) : (
                <ClockCell clock={clock} timeLimit={timeLimit} isActive={isActive} />
            )}
        </span>
    );
    const frame = cn(
        "w-full rounded-lg border px-2",
        isActive ? "border-primary bg-primary/5" : "border-border bg-card",
    );

    if (layout === "row") {
        return (
            <div className={cn(frame, "flex h-10 items-center gap-2")}>
                {nameLabel}
                {outcomeMark}
                {offlineMark}
                <span className="ml-auto flex shrink-0 items-center gap-2">
                    {spectatorCount}
                    {passRights}
                    {clockCell}
                </span>
            </div>
        );
    }
    return (
        <div className={cn(frame, "flex h-12 flex-col justify-center")}>
            <div className="flex min-w-0 items-center gap-2">
                {nameLabel}
                <span className="ml-auto flex shrink-0 gap-2">
                    {offlineMark}
                    {spectatorCount}
                </span>
            </div>
            <div className="flex min-w-0 items-center gap-2">
                {passRights}
                {outcomeMark}
                <span className="ml-auto">{clockCell}</span>
            </div>
        </div>
    );
}

/** 観戦者の人数。0 人の間も場所を取り、入ってきても隣を動かさない */
export function SpectatorCount({ count }: { count: number }): ReactElement {
    return (
        <span
            className={cn(
                "shrink-0 whitespace-nowrap text-xs tabular-nums text-wafuu-sumi-light",
                count === 0 && "invisible",
            )}
        >
            {t("onlineGame.match.spectatorsLabel", { count })}
        </span>
    );
}

/** 残り時間。文の長さ・手番の太字・残りわずかの強調で幅が変わらないよう、いちばん広い見た目を重ねておく */
function ClockCell({
    clock: { mainMs, byoyomiMs },
    timeLimit,
    isActive,
}: {
    clock: OnlineClockFace;
    timeLimit: OnlineClockFace;
    isActive: boolean;
}): ReactElement {
    // フィッシャーでは、加算で初期値を超えることがある
    const longestText = describeRemaining(
        Math.max(timeLimit.mainMs, clockSeconds(mainMs) * 1000),
        byoyomiMs,
    );
    return (
        <span className="inline-grid justify-items-end whitespace-nowrap [&>*]:col-start-1 [&>*]:row-start-1">
            <span aria-hidden="true" className="invisible">
                <ClockText text={describeRemaining(0, COUNTDOWN_SECONDS * 1000)} urgent />
            </span>
            <span aria-hidden="true" className="invisible font-semibold">
                {describeRemaining(0, timeLimit.byoyomiMs)}
            </span>
            <span aria-hidden="true" className="invisible font-semibold">
                {longestText}
            </span>
            <ClockText
                text={describeRemaining(mainMs, byoyomiMs)}
                urgent={isActive && isClockUrgent(mainMs, byoyomiMs)}
            />
        </span>
    );
}
