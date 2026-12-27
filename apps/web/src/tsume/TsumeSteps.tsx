import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatRecordMove, parseToSquare, pvMoveText } from "@shogi/ui/notation/moveDisplay";
import { type ReactElement, useEffect, useEffectEvent, useRef } from "react";
import { flushSync } from "react-dom";
import type { TsumePlayState, TsumeProblem } from "./tsumePlay";

interface TsumeStepsProps {
    problem: TsumeProblem;
    /** 正解手順を順に進めた局面 (0 番目は問題図) */
    states: readonly Pick<TsumePlayState, "position">[];
    /** 盤に出している局面の手数 */
    ply: number;
    /** 何手目までを出すか。再生中はまだ指していない手を伏せる */
    revealed: number;
    onSelect: (ply: number) => void;
}

/** 正解手順の 1 行。手を押すか左右キーで、その局面を盤に出す */
export function TsumeSteps({
    problem,
    states,
    ply,
    revealed,
    onSelect,
}: TsumeStepsProps): ReactElement {
    const notation = useMoveDisplayNotation();
    const { line } = problem;
    const list = useRef<HTMLOListElement>(null);
    const steps = line.map((move, index) => {
        const { board, turn } = states[index].position;
        const previousTo = index > 0 ? parseToSquare(line[index - 1]) : undefined;
        const text = pvMoveText(formatRecordMove(notation, move, turn, board, previousTo));
        return { ply: index + 1, attacker: turn === "sente", mark: text[0], move: text.slice(1) };
    });

    const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (
            document.querySelector(
                '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
            )
        )
            return;
        event.preventDefault();
        // 詰ませた直後は盤のマスにフォーカスがあり、そのままではマスの間の移動に使われる
        event.stopPropagation();
        const next = Math.min(line.length, Math.max(0, ply + step));
        if (next === ply) return;
        // 再生中の次の手はまだ見えずフォーカスを受けられないので、先に描画を済ませる
        flushSync(() => onSelect(next));
        // 手順を押したあとは、フォーカスも盤に出ている手へ移す
        if (list.current?.contains(document.activeElement)) {
            list.current.children[next - 1]?.querySelector("button")?.focus();
        }
    });
    useEffect(() => {
        window.addEventListener("keydown", onKeyDown, { capture: true });
        return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
    }, []);

    return (
        <ol ref={list} aria-label={t("tsume.steps")} className="flex h-full gap-0.5">
            {steps.map((step) => (
                <li
                    key={step.ply}
                    className={cn("flex-auto max-w-20", step.ply > revealed && "invisible")}
                >
                    <button
                        type="button"
                        aria-current={step.ply === ply ? "step" : undefined}
                        onClick={() => onSelect(step.ply)}
                        className={cn(
                            "flex h-full w-full items-center justify-center gap-0.5 whitespace-nowrap rounded-md text-sm text-wafuu-sumi @max-[27rem]:flex-col @max-[27rem]:text-xs",
                            step.ply === ply ? "bg-wafuu-kin/30" : "hover:bg-wafuu-washi-warm",
                        )}
                    >
                        <span
                            className={cn(
                                "leading-none",
                                step.attacker ? "text-wafuu-shu" : "text-wafuu-ai",
                            )}
                        >
                            {step.mark}
                        </span>
                        <span className="leading-none">{step.move.trim()}</span>
                    </button>
                </li>
            ))}
        </ol>
    );
}
