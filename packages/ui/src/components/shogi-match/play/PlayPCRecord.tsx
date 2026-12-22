import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { cardVariants } from "../../card";
import { SECTION_TITLE_CLASS } from "../../heading-styles";
import { useMatchState } from "../contexts/MatchStateContext";
import type { PlayPhase } from "../ShogiMatchContext";
import { PlayKifuReading } from "./PlayEngineReading";
import { PlayMoveList } from "./PlayMoveList";
import { useTurningPoint } from "./PlayTurningPoint";

interface PlayPCRecordProps {
    phase: Extract<PlayPhase, "playing" | "paused" | "finished">;
    hasEngine: boolean;
}

export function PlayPCRecord({ phase, hasEngine }: PlayPCRecordProps): ReactElement {
    const { displaySettings, onDisplaySettingsChange } = useMatchState();
    const turningPoint = useTurningPoint();
    return (
        <section
            aria-label={t("match.playLayout.recordLabel")}
            // 欄の下端を盤の列の下端に揃える。338px は、この欄より上に積む欄（手番・ヒントなど）と
            // 下の余白の分。終局後は、ヒントの代わりに出す結果の欄が約 45px（分かれ目の行があればさらに 48px）高いので引く
            // （それらの欄の高さを変えたら、この値も見直す）。AI の読みの欄を足しても、
            // 縮むのは棋譜の一覧だけにする。
            className={cn(
                "flex min-h-0 flex-col gap-2",
                cardVariants({ variant: "washi" }),
                "p-4",
                phase === "finished"
                    ? turningPoint
                        ? "max-h-[max(182px,calc(100dvh-431px))]"
                        : "max-h-[max(182px,calc(100dvh-383px))]"
                    : "max-h-[max(182px,calc(100dvh-338px))]",
            )}
        >
            <div className="flex shrink-0 items-center justify-between gap-2">
                <h2 className={SECTION_TITLE_CLASS}>{t("match.playLayout.recordLabel")}</h2>
                {hasEngine && (
                    <label className="flex min-h-6 cursor-pointer items-center gap-1.5 text-sm text-wafuu-sumi-light">
                        <input
                            type="checkbox"
                            className="h-4 w-4 accent-wafuu-shu"
                            checked={displaySettings.showKifuSearch}
                            onChange={(event) => {
                                const checked = event.currentTarget.checked;
                                onDisplaySettingsChange((previous) => ({
                                    ...previous,
                                    showKifuSearch: checked,
                                }));
                            }}
                        />
                        {t("match.playMoveList.depthColumn")} /{" "}
                        {t("match.playMoveList.nodesColumn")}
                    </label>
                )}
            </div>
            {hasEngine && displaySettings.showEngineReading && (
                <PlayKifuReading className="shrink-0" />
            )}
            <PlayMoveList
                selectable={phase === "finished"}
                upToCurrent={phase !== "finished"}
                showSearch={hasEngine && displaySettings.showKifuSearch}
                className="min-h-[5.5rem] flex-1"
            />
        </section>
    );
}
