import { t } from "@shogi/i18n";
import type { ReactNode } from "react";
import type { MatchSettingsContextValue } from "../contexts/MatchSettingsContext.types";

type Props = Pick<MatchSettingsContextValue, "sides" | "analysisEngineId" | "engineOptions"> & {
    children?: ReactNode;
    onOpenEngineSettings?: (side: "sente" | "gote" | "analysis") => void;
};

const targets = [
    { side: "sente", icon: "☗", label: "common.senteLabel" },
    { side: "gote", icon: "☖", label: "common.goteLabel" },
    { side: "analysis", icon: "🔍", label: "match.activeEngineSettings.analysisLabel" },
] as const;

export function ActiveEngineSettingsButtons({
    children,
    sides,
    analysisEngineId,
    engineOptions,
    onOpenEngineSettings,
}: Props) {
    if (!onOpenEngineSettings) return null;
    const buttons = targets.map(({ side, icon, label }) => {
        const id =
            side === "analysis"
                ? analysisEngineId
                : sides[side].role === "engine"
                  ? sides[side].engineId
                  : undefined;
        const engine = engineOptions?.find((option) => option.id === id);
        if (engine?.kind !== "external") return null;
        return (
            <button
                key={side}
                type="button"
                onClick={() => onOpenEngineSettings(side)}
                className="w-full text-left px-3 py-2 rounded-lg text-sm text-wafuu-sumi bg-wafuu-washi border-2 border-border shadow-sm hover:shadow-md hover:-translate-y-0.5 hover:border-wafuu-kincha transition-all flex items-center gap-2"
            >
                <span aria-hidden="true">{icon}</span>
                <span>
                    {t("match.activeEngineSettings.settingsButtonLabel", {
                        side: t(label),
                        engine: engine.label,
                    })}
                </span>
            </button>
        );
    });
    if (!buttons.some(Boolean)) return null;
    return (
        <>
            {buttons}
            {children}
        </>
    );
}
