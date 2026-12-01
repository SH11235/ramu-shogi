import type { ReactNode } from "react";
import type { MatchSettingsContextValue } from "../contexts/MatchSettingsContext.types";

type Props = Pick<MatchSettingsContextValue, "sides" | "analysisEngineId" | "engineOptions"> & {
    children?: ReactNode;
    onOpenEngineSettings?: (side: "sente" | "gote" | "analysis") => void;
};

const targets = [
    { side: "sente", icon: "☗", label: "先手" },
    { side: "gote", icon: "☖", label: "後手" },
    { side: "analysis", icon: "🔍", label: "解析" },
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
                    {label} {engine.label} 設定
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
