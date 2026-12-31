import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { cardVariants } from "../../card";
import { SECTION_TITLE_CLASS } from "../../heading-styles";
import { useMatchState } from "../contexts/MatchStateContext";
import type { PlayPhase } from "../ShogiMatchContext";
import { PlayKifuReading } from "./PlayEngineReading";
import { PlayMoveList } from "./PlayMoveList";

interface PlayPCRecordProps {
    phase: Extract<PlayPhase, "playing" | "paused" | "finished">;
    hasEngine: boolean;
    className?: string;
}

export function PlayPCRecord({ phase, hasEngine, className }: PlayPCRecordProps): ReactElement {
    const { displaySettings, onDisplaySettingsChange } = useMatchState();
    return (
        <section
            aria-label={t("match.playLayout.recordLabel")}
            // 高さは置き場所で決める。その中で縮むのは棋譜の一覧だけにする。
            className={cn(
                "flex flex-col gap-2",
                cardVariants({ variant: "washi" }),
                "p-4 [@media(max-height:799px)]:px-4 [@media(max-height:799px)]:py-2.5",
                className,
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
                className={cn(
                    "min-h-[5.5rem] flex-1 basis-0 [@media(max-height:700px)]:min-h-[3.75rem]",
                    // 結果と操作を上に出す終局後は、高さの低い窓では行を詰めて多く見せる。
                    phase === "finished" && "[@media(max-height:700px)]:[&_li>*]:min-h-6",
                )}
            />
        </section>
    );
}
