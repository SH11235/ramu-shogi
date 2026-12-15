import { t } from "@shogi/i18n";
import { type ReactElement, useId } from "react";
import { BOARD_PATTERN_OPTIONS, type BoardPattern } from "../../board-appearance";
import { NativeSelect } from "../../native-select";
import {
    BOARD_PATTERN_LABEL,
    CANDIDATE_ARROW_HINT,
    CANDIDATE_ARROW_LABEL,
    CANDIDATE_ARROW_OPTIONS,
    candidateArrowOption,
    DISPLAY_TOGGLE_CHECKBOX_CLASS,
    DISPLAY_TOGGLE_HINTS,
    DISPLAY_TOGGLE_LABELS,
    type DisplayToggleKey,
    SQUARE_NOTATION_LABEL,
    SQUARE_NOTATION_OPTIONS,
    withCandidateArrowOption,
} from "../displaySettingsFields";
import { useBoardPattern } from "../hooks/useBoardPattern";
import type { DisplaySettings } from "../types";
import { MoveNotationSelect } from "./MoveNotationSelect";

interface DisplaySettingsPanelProps {
    settings: DisplaySettings;
    onChange: (settings: DisplaySettings) => void;
}

const TOGGLES: DisplayToggleKey[] = [
    "showBoardLabels",
    "highlightLastMove",
    "showMoveTargets",
    "showKifuEval",
    "showSearchInfo",
    "enableWheelNavigation",
];

export function DisplaySettingsPanel({
    settings,
    onChange,
}: DisplaySettingsPanelProps): ReactElement {
    const [boardPattern, setBoardPattern] = useBoardPattern();
    const notationId = useId();
    return (
        <section
            id="board-display-settings"
            aria-label={t("match.displaySettings.heading")}
            className="flex flex-col gap-4 border-t border-border p-3"
        >
            <label htmlFor={notationId} className="flex flex-col gap-2 text-sm">
                <span>{t("match.displaySettings.moveNotationLabel")}</span>
                <MoveNotationSelect id={notationId} />
            </label>
            <label className="flex flex-col gap-2 text-sm">
                <span>{t(SQUARE_NOTATION_LABEL)}</span>
                <NativeSelect
                    value={settings.squareNotation}
                    onChange={(event) =>
                        onChange({
                            ...settings,
                            squareNotation: event.target.value as DisplaySettings["squareNotation"],
                        })
                    }
                >
                    {SQUARE_NOTATION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {t(opt.label)}
                        </option>
                    ))}
                </NativeSelect>
            </label>
            <label className="flex flex-col gap-2 text-sm">
                <span>{t(BOARD_PATTERN_LABEL)}</span>
                <NativeSelect
                    value={boardPattern}
                    onChange={(event) => setBoardPattern(event.target.value as BoardPattern)}
                >
                    {BOARD_PATTERN_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {opt.label}
                        </option>
                    ))}
                </NativeSelect>
            </label>
            <label className="flex flex-col gap-2 text-sm" title={t(CANDIDATE_ARROW_HINT)}>
                <span>{t(CANDIDATE_ARROW_LABEL)}</span>
                <NativeSelect
                    value={candidateArrowOption(settings)}
                    onChange={(event) =>
                        onChange(withCandidateArrowOption(settings, event.target.value))
                    }
                >
                    {CANDIDATE_ARROW_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {t(opt.label)}
                        </option>
                    ))}
                </NativeSelect>
            </label>
            {TOGGLES.map((key) => {
                const hintId = DISPLAY_TOGGLE_HINTS[key];
                return (
                    <label
                        key={key}
                        className="flex cursor-pointer items-center gap-3 text-sm"
                        title={hintId ? t(hintId) : undefined}
                    >
                        <input
                            type="checkbox"
                            checked={settings[key]}
                            onChange={(event) =>
                                onChange({ ...settings, [key]: event.target.checked })
                            }
                            className={DISPLAY_TOGGLE_CHECKBOX_CLASS}
                        />
                        <span>{t(DISPLAY_TOGGLE_LABELS[key])}</span>
                    </label>
                );
            })}
        </section>
    );
}
