import type { SimpleMessageId } from "@shogi/i18n";
import type { DisplaySettings, SquareNotation } from "./types";

// 表示設定は対局の設定・PC の検討・スマホの設定シートの 3 か所に出る。項目の名前と選択肢はここだけで決め、
// 画面ごとに言い方がずれないようにする（どの項目を出すかと並べ方は、画面ごとに決める）。

export const SQUARE_NOTATION_LABEL = "match.displaySettings.squareNotationLabel";

export const SQUARE_NOTATION_OPTIONS: ReadonlyArray<{
    value: SquareNotation;
    label: SimpleMessageId;
}> = [
    { value: "none", label: "match.displaySettings.squareNotationNoneOption" },
    { value: "sfen", label: "match.displaySettings.sfenNotationOption" },
    { value: "japanese", label: "match.displaySettings.japaneseNotationOption" },
];

export const BOARD_PATTERN_LABEL = "match.displaySettings.boardPatternLabel";

export const CANDIDATE_ARROW_LABEL = "match.displaySettings.candidateArrowCountLabel";
export const CANDIDATE_ARROW_HINT = "match.displaySettings.candidateArrowCountHelp";

export const CANDIDATE_ARROW_OPTIONS: ReadonlyArray<{
    value: "0" | "1" | "2" | "3";
    label: SimpleMessageId;
}> = [
    { value: "0", label: "match.displaySettings.candidateArrowsOffOption" },
    { value: "1", label: "match.displaySettings.candidateArrowsOneOption" },
    { value: "2", label: "match.displaySettings.candidateArrowsTwoOption" },
    { value: "3", label: "match.displaySettings.candidateArrowsThreeOption" },
];

const toArrowCount = (value: unknown): DisplaySettings["candidateArrowCount"] =>
    value === 1 || value === 3 ? value : 2;

type CandidateArrowSettings = Pick<DisplaySettings, "showCandidateArrows" | "candidateArrowCount">;

/** 保存してあった矢印の設定を、壊れた値・古いデータでも使える値にする。 */
export function normalizeCandidateArrowSettings(stored: unknown): CandidateArrowSettings {
    const value = (typeof stored === "object" && stored !== null ? stored : {}) as Partial<
        Record<keyof CandidateArrowSettings, unknown>
    >;
    return {
        showCandidateArrows:
            typeof value.showCandidateArrows === "boolean" ? value.showCandidateArrows : true,
        candidateArrowCount: toArrowCount(value.candidateArrowCount),
    };
}

/** 「矢印の表示数」の選択肢の値。スイッチを切っていれば「なし」。 */
export function candidateArrowOption(settings: DisplaySettings): "0" | "1" | "2" | "3" {
    const { showCandidateArrows, candidateArrowCount } = normalizeCandidateArrowSettings(settings);
    return showCandidateArrows ? (String(candidateArrowCount) as "1" | "2" | "3") : "0";
}

/**
 * 「矢印の表示数」を選び直した設定。「なし」はスイッチを切るだけにし、数は残す
 * （研究ノートのスイッチで入れ直したときに前の数に戻すため）。
 */
export function withCandidateArrowOption(
    settings: DisplaySettings,
    option: string,
): DisplaySettings {
    if (option === "0") return { ...settings, showCandidateArrows: false };
    return {
        ...settings,
        showCandidateArrows: true,
        candidateArrowCount: toArrowCount(Number(option)),
    };
}

/** 保存してある表示設定（JSON の文字列）から「駒の行き先を表示」を読む。切ったと分かるときだけ false。 */
export function readStoredShowMoveTargets(stored: string | null): boolean {
    try {
        const value: unknown = stored === null ? null : JSON.parse(stored);
        return !(
            typeof value === "object" &&
            value !== null &&
            (value as { showMoveTargets?: unknown }).showMoveTargets === false
        );
    } catch {
        return true;
    }
}

/** 表示設定の欄にチェックボックスで出す項目（音や AI の読みは別の欄で扱う） */
export type DisplayToggleKey = Extract<
    keyof DisplaySettings,
    | "showBoardLabels"
    | "highlightLastMove"
    | "showMoveTargets"
    | "showKifuEval"
    | "showSearchInfo"
    | "enableWheelNavigation"
>;

export const DISPLAY_TOGGLE_LABELS: Readonly<Record<DisplayToggleKey, SimpleMessageId>> = {
    showBoardLabels: "match.displaySettings.outsideCoordinatesLabel",
    highlightLastMove: "match.displaySettings.highlightLastMoveLabel",
    showMoveTargets: "match.displaySettings.showMoveTargetsLabel",
    showKifuEval: "match.displaySettings.showKifuEvalLabel",
    showSearchInfo: "match.displaySettings.showSearchInfoLabel",
    enableWheelNavigation: "match.displaySettings.wheelNavigationLabel",
};

/** 項目の名前だけでは伝わらない動き（PC でマウスを乗せたときに出す） */
export const DISPLAY_TOGGLE_HINTS: Readonly<Partial<Record<DisplayToggleKey, SimpleMessageId>>> = {
    enableWheelNavigation: "match.displaySettings.wheelNavigationHelp",
};

/** 表示設定のチェックボックスの見た目（3 か所でそろえる） */
export const DISPLAY_TOGGLE_CHECKBOX_CLASS = "h-4 w-4 accent-wafuu-shu";
