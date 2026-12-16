import type { NnueMeta } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { Button, Input, NativeSelect, SECTION_TITLE_CLASS } from "@shogi/ui";
import type { ReactElement } from "react";
import { CONTROL_CLASS, SET_CLASS } from "./ArgField";
import {
    ENGINE_DEFAULT_NNUE,
    isBundledEngine,
    type MatchPlayer,
    type MatchProblem,
    type MatchProblemCode,
} from "./matchModel";
import type { EngineChoice } from "./types";
import { engineChoiceLabel } from "./useEngineChoices";

const PLAYER_PROBLEM_TEXTS: Partial<Record<MatchProblemCode, SimpleMessageId>> = {
    label_empty: "desktop.toolsMatch.labelEmptyProblem",
    label_duplicate: "desktop.toolsMatch.labelDuplicateProblem",
    nnue_unselected: "desktop.toolsMatch.nnueUnselectedProblem",
    nnue_missing: "desktop.toolsMatch.nnueMissingProblem",
    nnue_settings: "desktop.toolsMatch.nnueSettingsProblem",
    coeff_missing: "desktop.toolsMatch.coeffMissingProblem",
    option_invalid: "desktop.toolsMatch.optionInvalidProblem",
};

function Arrow({ up = false }: { up?: boolean }): ReactElement {
    return (
        <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={cn("h-3.5 w-3.5", up && "rotate-180")}
        >
            <path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" />
        </svg>
    );
}

interface MatchPlayersProps {
    players: readonly MatchPlayer[];
    engines: readonly EngineChoice[];
    nnues: readonly NnueMeta[];
    problems: readonly MatchProblem[];
    onChange: (players: MatchPlayer[]) => void;
    onAdd: () => void;
}

/**
 * 対局者の一覧。左右 2 列に固定せず行にして、3 つ以上に増やせるようにする。
 * 行の順番が、対局の記録での番号と結果の表の並びになる。
 */
export function MatchPlayers({
    players,
    engines,
    nnues,
    problems,
    onChange,
    onAdd,
}: MatchPlayersProps): ReactElement {
    const update = (key: string, patch: Partial<MatchPlayer>) =>
        onChange(players.map((player) => (player.key === key ? { ...player, ...patch } : player)));
    const move = (index: number, offset: number) => {
        const next = [...players];
        const [moved] = next.splice(index, 1);
        next.splice(index + offset, 0, moved);
        onChange(next);
    };

    return (
        <section className="flex flex-col">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-border pb-1.5">
                <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsMatch.playersTitle")}</h2>
                <Button variant="outline" size="sm" onClick={onAdd}>
                    {t("desktop.toolsMatch.addPlayerButton")}
                </Button>
            </div>
            {nnues.length === 0 && (
                <p className="pt-2 text-xs text-wafuu-sumi-light">
                    {t("desktop.toolsMatch.noNnueMessage")}
                </p>
            )}
            <ol className="flex flex-col">
                {players.map((player, index) => {
                    const number = index + 1;
                    const bundled = isBundledEngine(player.engineId);
                    const own = problems.filter((problem) => problem.playerKey === player.key);
                    const loading = own.some((problem) => problem.code === "loading");
                    const messages = own.flatMap((problem) => {
                        const id = PLAYER_PROBLEM_TEXTS[problem.code];
                        return id ? [t(id)] : [];
                    });
                    const knownEngine = engines.some((choice) => choice.id === player.engineId);
                    const knownNnue =
                        player.nnueId === null ||
                        player.nnueId === ENGINE_DEFAULT_NNUE ||
                        nnues.some((meta) => meta.id === player.nnueId);
                    return (
                        <li
                            key={player.key}
                            className="flex flex-col gap-1.5 border-b border-border py-2.5"
                        >
                            <div className="flex items-center gap-2">
                                <span className="w-5 shrink-0 text-center font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                    {number}
                                </span>
                                <Input
                                    value={player.label}
                                    aria-label={t("desktop.toolsMatch.playerLabelLabel", {
                                        number,
                                    })}
                                    aria-invalid={own.some((problem) =>
                                        problem.code.startsWith("label_"),
                                    )}
                                    spellCheck={false}
                                    onChange={(event) =>
                                        update(player.key, {
                                            label: event.target.value,
                                            labelEdited: true,
                                        })
                                    }
                                    className={cn(
                                        CONTROL_CLASS,
                                        SET_CLASS,
                                        "min-w-0 flex-1 text-base font-medium",
                                    )}
                                />
                                <span className="flex shrink-0 items-center">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={index === 0}
                                        aria-label={t("desktop.toolsMatch.moveUpLabel", { number })}
                                        onClick={() => move(index, -1)}
                                    >
                                        <Arrow up />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={index === players.length - 1}
                                        aria-label={t("desktop.toolsMatch.moveDownLabel", {
                                            number,
                                        })}
                                        onClick={() => move(index, 1)}
                                    >
                                        <Arrow />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t("desktop.toolsMatch.removePlayerLabel", {
                                            number,
                                        })}
                                        onClick={() =>
                                            onChange(
                                                players.filter((other) => other.key !== player.key),
                                            )
                                        }
                                    >
                                        {t("desktop.toolsForm.removeValueButton")}
                                    </Button>
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pl-7">
                                <NativeSelect
                                    value={player.engineId}
                                    aria-label={t("desktop.toolsMatch.playerEngineLabel", {
                                        number,
                                    })}
                                    onChange={(event) =>
                                        update(player.key, {
                                            engineId: event.target.value,
                                            nnueId: isBundledEngine(event.target.value)
                                                ? player.nnueId
                                                : null,
                                        })
                                    }
                                    className={cn(CONTROL_CLASS, SET_CLASS, "py-0")}
                                    wrapperClassName="w-48 shrink-0"
                                >
                                    {!knownEngine && (
                                        <option value={player.engineId}>{player.engineId}</option>
                                    )}
                                    {engines.map((choice) => (
                                        <option
                                            key={choice.id}
                                            value={choice.id}
                                            disabled={!choice.available}
                                        >
                                            {engineChoiceLabel(choice)}
                                        </option>
                                    ))}
                                </NativeSelect>
                                {bundled ? (
                                    <NativeSelect
                                        value={player.nnueId ?? ""}
                                        aria-label={t("desktop.toolsMatch.playerNnueLabel", {
                                            number,
                                        })}
                                        aria-invalid={own.some((problem) =>
                                            problem.code.startsWith("nnue_"),
                                        )}
                                        onChange={(event) =>
                                            update(player.key, {
                                                nnueId:
                                                    event.target.value === ""
                                                        ? null
                                                        : event.target.value,
                                            })
                                        }
                                        className={cn(CONTROL_CLASS, "py-0", SET_CLASS)}
                                        wrapperClassName="min-w-0 flex-1"
                                    >
                                        <option value="">
                                            {t("desktop.toolsMatch.nnueUnselectedOption")}
                                        </option>
                                        {!knownNnue && player.nnueId && (
                                            <option value={player.nnueId}>
                                                {t("desktop.toolsMatch.nnueMissingOption")}
                                            </option>
                                        )}
                                        {nnues.map((meta) => (
                                            <option key={meta.id} value={meta.id}>
                                                {meta.displayName}
                                            </option>
                                        ))}
                                        <option value={ENGINE_DEFAULT_NNUE}>
                                            {t("desktop.toolsMatch.nnueEngineDefaultOption")}
                                        </option>
                                    </NativeSelect>
                                ) : (
                                    <span className="min-w-0 flex-1 px-1 text-xs text-wafuu-sumi-light">
                                        {t(
                                            loading
                                                ? "desktop.toolsMatch.loadingMessage"
                                                : "desktop.toolsMatch.savedOptionsMessage",
                                        )}
                                    </span>
                                )}
                            </div>
                            {messages.map((message) => (
                                <p
                                    key={message}
                                    role="alert"
                                    className="pl-7 text-xs text-destructive"
                                >
                                    {message}
                                </p>
                            ))}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
