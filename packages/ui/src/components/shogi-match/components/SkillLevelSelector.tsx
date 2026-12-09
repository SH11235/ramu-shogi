import type { SkillLevelSettings } from "@shogi/engine-client";
import { SKILL_LEVEL_MAX } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";

interface SkillLevelSelectorProps {
    /** 現在の設定値（undefined = デフォルト（全力）） */
    value: SkillLevelSettings | undefined;
    /** 設定変更時のコールバック */
    onChange: (settings: SkillLevelSettings | undefined) => void;
    /** 無効化 */
    disabled?: boolean;
}

const labelClassName = "flex flex-col gap-1 text-sm";

/**
 * エンジンの強さ（レベル）を選択するコンポーネント
 */
export function SkillLevelSelector({
    value,
    onChange,
    disabled,
}: SkillLevelSelectorProps): ReactElement {
    // 現在のレベル（0-20、undefined時は最大値）
    const currentLevel = value?.skillLevel ?? SKILL_LEVEL_MAX;

    const handleLevelChange = (level: number) => {
        onChange({ skillLevel: level });
    };

    return (
        <label className={labelClassName}>
            <span className="flex justify-between">
                <span>{t("match.skillLevel.engineStrengthLabel")}</span>
                <span className="font-mono text-wafuu-kincha">
                    {t("match.skillLevel.levelLabel")}
                    {currentLevel}
                </span>
            </span>
            <input
                type="range"
                min={0}
                max={SKILL_LEVEL_MAX}
                value={currentLevel}
                onChange={(e) => handleLevelChange(Number(e.target.value))}
                disabled={disabled}
                className="w-full accent-wafuu-shu"
            />
            <span className="flex justify-between text-xs text-wafuu-sumi-light">
                <span>{t("match.skillLevel.weakLabel")}</span>
                <span>{t("match.skillLevel.strongLabel")}</span>
            </span>
        </label>
    );
}
