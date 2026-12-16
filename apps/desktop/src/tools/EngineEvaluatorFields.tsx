import type { NnueMeta } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { NativeSelect } from "@shogi/ui";
import type { ReactElement } from "react";
import type { EngineChoice } from "./api";
import { CONTROL_CLASS, SET_CLASS } from "./controlStyles";
import { EvaluatorSelect } from "./EvaluatorSelect";
import { FieldRow } from "./FieldRow";
import { isBundledEngine } from "./matchModel";
import { engineChoiceLabel } from "./useEngineChoices";
import { NnueImportButton } from "./useNnues";

/** USI エンジンを 1 つ選ぶ欄 (同梱のエンジンと、登録したエンジン)。 */
export function EngineSelect({
    label,
    value,
    engines,
    onChange,
}: {
    label: string;
    value: string;
    engines: readonly EngineChoice[];
    onChange: (engineId: string) => void;
}): ReactElement {
    return (
        <NativeSelect
            value={value}
            aria-label={label}
            onChange={(event) => onChange(event.target.value)}
            className={cn(CONTROL_CLASS, SET_CLASS, "py-0")}
            wrapperClassName="w-52 shrink-0"
        >
            {!engines.some((choice) => choice.id === value) && (
                <option value={value}>{value}</option>
            )}
            {engines.map((choice) => (
                <option key={choice.id} value={choice.id} disabled={!choice.available}>
                    {engineChoiceLabel(choice)}
                </option>
            ))}
        </NativeSelect>
    );
}

/**
 * 評価に使うエンジンと評価関数を選ぶ行。対局評価の対局者と同じ並び (エンジン・評価関数を左右に) にして、
 * どの設定の画面でも同じ部品で選ばせる。`engineId` が null なら、エンジンを起動しない使い方で、
 * 評価関数だけを選ぶ。
 */
export function EngineEvaluatorRow({
    argId,
    engineId,
    nnueId,
    engines,
    nnues,
    nnuesReady,
    optional = false,
    waiting,
    errors,
    onEngineChange,
    onNnueChange,
    onNnuesReload,
}: {
    argId: string;
    engineId: string | null;
    nnueId: string | null;
    engines: readonly EngineChoice[];
    nnues: readonly NnueMeta[];
    nnuesReady: boolean;
    /** 評価関数を選ばなくても実行できるか。 */
    optional?: boolean;
    /** 選んだ評価関数・エンジンの設定を確かめている途中か。 */
    waiting: boolean;
    errors: readonly string[];
    onEngineChange: (engineId: string) => void;
    onNnueChange: (nnueId: string | null) => void;
    onNnuesReload: () => void;
}): ReactElement {
    const usesNnue = engineId === null || isBundledEngine(engineId);
    const label =
        engineId === null
            ? t("desktop.toolArgs.nnueLabel")
            : usesNnue
              ? t("desktop.toolsEvaluator.engineAndNnueLabel")
              : t("desktop.toolsData.engineLabel");
    const note = !usesNnue
        ? t("desktop.toolsMatch.savedOptionsMessage")
        : nnuesReady && nnues.length === 0
          ? t("desktop.toolsEvaluator.noNnueMessage")
          : waiting
            ? t("desktop.toolsMatch.loadingMessage")
            : undefined;
    return (
        <FieldRow
            argId={argId}
            label={label}
            explicit={engineId !== null || nnueId !== null}
            errors={errors}
            note={note}
        >
            {engineId !== null && (
                <EngineSelect
                    label={t("desktop.toolsData.engineLabel")}
                    value={engineId}
                    engines={engines}
                    onChange={onEngineChange}
                />
            )}
            {usesNnue && (
                <>
                    <EvaluatorSelect
                        label={t("desktop.toolArgs.nnueLabel")}
                        value={nnueId}
                        nnues={nnues}
                        invalid={errors.length > 0}
                        emptyLabel={t(
                            optional
                                ? "desktop.toolsData.nnueNoneOption"
                                : "desktop.toolsMatch.nnueUnselectedOption",
                        )}
                        onChange={onNnueChange}
                    />
                    <NnueImportButton onClosed={onNnuesReload} />
                </>
            )}
        </FieldRow>
    );
}
