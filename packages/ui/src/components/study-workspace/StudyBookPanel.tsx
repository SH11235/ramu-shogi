/**
 * いまの局面の定跡手を、開いたやねうら王形式の定跡ファイル（.db）から引いて並べる欄。
 *
 * 定跡はノートには入れず、横で引くだけにする（数十万局面の定跡は 1 冊のノートに収まらず、購入した定跡を
 * クラウドへ送らないため）。行を押すと、その手へ進む（ノートに無い手なら足してから進む）。
 */

import type { KifuNode } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useRef } from "react";
import { Button } from "../button";
import { cardVariants } from "../card";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { StudyIconButton } from "./StudyIconButton";
import { CloseIcon } from "./StudyIcons";
import { formatStudyScore, studyFirstMoveLabel, studyScoreSide } from "./studyView";

export interface StudyBookPanelMove {
    usi: string;
    /** 先手から見た評価値。書かれていなければ null。 */
    value: number | null;
    /** 出現頻度。書かれていなければ null。 */
    count: number | null;
    /** ノートの木にすでにある手か。 */
    inNote: boolean;
}

export type StudyBookPanelState =
    | { kind: "closed" }
    | { kind: "loading"; fileName: string }
    | { kind: "error"; fileName: string; message: string }
    /** `moves` が null なら、いまの局面は定跡に無い。 */
    | { kind: "ready"; fileName: string; moves: readonly StudyBookPanelMove[] | null };

const sideClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi";

export function StudyBookPanel({
    state,
    node,
    canAddMoves,
    disabled = false,
    onOpenFile,
    onClose,
    onPlayMove,
    compact = false,
    className,
}: {
    state: StudyBookPanelState;
    /** いまの局面（手の表記に使う）。 */
    node: KifuNode;
    /** ノートに無い手を足せるか（閲覧だけのノートでは、ノートにある手へ移るだけ）。 */
    canAddMoves: boolean;
    /** 盤にほかの局面を出している間、手を選べなくする。 */
    disabled?: boolean;
    onOpenFile: (file: File) => void;
    onClose: () => void;
    onPlayMove: (usi: string) => void;
    compact?: boolean;
    className?: string;
}): ReactElement {
    const inputRef = useRef<HTMLInputElement | null>(null);
    const notation = useMoveDisplayNotation();
    const fileInput = (
        <input
            ref={inputRef}
            type="file"
            accept=".db"
            className="sr-only"
            tabIndex={-1}
            aria-label={t("study.book.openButton")}
            onChange={(event) => {
                const input = event.target;
                const file = input.files?.[0];
                input.value = "";
                if (file) onOpenFile(file);
            }}
        />
    );
    const card = cn(
        cardVariants({ variant: "wafuu", elevation: "raised" }),
        compact ? "flex flex-col gap-1 px-2 py-1.5" : "flex flex-col gap-2 p-3",
        className,
    );

    if (state.kind === "closed") {
        // 開いた後と同じ形（見出し「定跡」と、ファイル名の位置）にして、候補手と並ぶ参考の欄だと分かるようにする。
        return (
            <section aria-label={t("study.book.groupLabel")} className={card}>
                <div className="flex items-center gap-2 pl-1">
                    <span className="min-w-0 flex-1 text-sm font-medium text-wafuu-sumi">
                        {t("study.book.groupLabel")}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t("study.book.openButton")}
                        onClick={() => inputRef.current?.click()}
                    >
                        {t("study.book.chooseFileLabel")}
                    </Button>
                    {fileInput}
                </div>
            </section>
        );
    }

    const moves = state.kind === "ready" ? state.moves : null;
    const showsCount = moves?.some((move) => move.count !== null && move.count > 0) ?? false;
    return (
        <section aria-label={t("study.book.groupLabel")} className={card}>
            <div className="flex items-center gap-2 pl-1">
                <span className="shrink-0 text-sm font-medium text-wafuu-sumi">
                    {t("study.book.groupLabel")}
                </span>
                <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left text-xs text-wafuu-sumi-light hover:text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title={state.fileName}
                    aria-label={t("study.book.replaceButton", { name: state.fileName })}
                    onClick={() => inputRef.current?.click()}
                >
                    {state.fileName}
                </button>
                <StudyIconButton
                    label={t("study.book.closeButton")}
                    className="h-8 w-8"
                    onClick={onClose}
                >
                    <CloseIcon />
                </StudyIconButton>
                {fileInput}
            </div>
            {state.kind === "loading" && (
                <p className="px-1 text-xs text-wafuu-sumi-light">{t("study.book.loading")}</p>
            )}
            {state.kind === "error" && (
                <p role="alert" className="px-1 text-sm text-destructive">
                    {state.message}
                </p>
            )}
            {state.kind === "ready" && moves === null && (
                <p className="px-1 text-xs text-wafuu-sumi-light">{t("study.book.notInBook")}</p>
            )}
            {moves && moves.length > 0 && (
                <div aria-hidden="true" className="flex gap-2 px-1 text-xs text-wafuu-sumi-light">
                    <span className="flex-1" />
                    <span className="w-14 text-right">{t("study.book.valueColumn")}</span>
                    {showsCount && (
                        <span className="w-14 text-right">{t("study.book.countColumn")}</span>
                    )}
                </div>
            )}
            {moves && moves.length > 0 && (
                <ol
                    className={cn(
                        "-mt-1 flex flex-col",
                        // スマホは画面ごと縦に送るので、欄の中に別の送りを作らない。
                        !compact && "max-h-80 overflow-y-auto",
                    )}
                >
                    {moves.map((move) => {
                        const score =
                            move.value === null
                                ? null
                                : ({ kind: "cp", value: move.value } as const);
                        const playable = !disabled && (move.inNote || canAddMoves);
                        const label = studyFirstMoveLabel(node, [move.usi], notation) ?? move.usi;
                        return (
                            <li key={move.usi}>
                                <button
                                    type="button"
                                    disabled={!playable}
                                    onClick={() => onPlayMove(move.usi)}
                                    aria-label={t("study.book.playMoveButton", { move: label })}
                                    className={cn(
                                        "flex w-full items-baseline gap-2 rounded-md px-1 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                                        compact ? "py-1" : "py-1.5",
                                    )}
                                >
                                    <span
                                        className={cn(
                                            "min-w-0 flex-1 truncate text-sm",
                                            move.inNote
                                                ? "font-medium text-wafuu-sumi"
                                                : "text-wafuu-sumi",
                                        )}
                                    >
                                        {label}
                                    </span>
                                    <span
                                        className={cn(
                                            "w-14 shrink-0 text-right font-mono text-sm tabular-nums",
                                            sideClass(studyScoreSide(score)),
                                        )}
                                    >
                                        {formatStudyScore(score)}
                                    </span>
                                    {showsCount && (
                                        <span className="w-14 shrink-0 text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                            {move.count ?? ""}
                                        </span>
                                    )}
                                </button>
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}
