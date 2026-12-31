/**
 * AI が 1 手に読む量を数で決めるダイアログ（考慮時間の欄の「ノード数で指定…」「深さで指定…」から開く）。
 *
 * 数だけを聞く。読み終えるまで待つので、その AI の側は時間を使わない（時間切れにならない）。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useId, useRef, useState } from "react";
import { Button } from "../../button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../dialog";
import type { EngineSearchLimit } from "../types";
import {
    formatNodeCount,
    formatSearchLimit,
    parseSearchLimitInput,
    SEARCH_LIMIT_DEFAULTS,
    type SearchLimitKind,
} from "../utils/searchLimits";
import { PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON } from "./playStyles";

const NUMBER_INPUT_CLASS =
    "h-10 w-36 rounded-md border border-border bg-background px-2 text-right text-base tabular-nums text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface PlaySearchLimitDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    kind: SearchLimitKind;
    title: string;
    /** いまの読む量（同じ種類なら、その数から始める） */
    current: EngineSearchLimit;
    onApply: (limit: EngineSearchLimit) => void;
}

export function PlaySearchLimitDialog(props: PlaySearchLimitDialogProps): ReactElement {
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent className="w-[min(380px,calc(100%-24px))]">
                <DialogHeader>
                    <DialogTitle>{props.title}</DialogTitle>
                </DialogHeader>
                {/* 開くたびに作り直し、いまの値から始める。 */}
                <PlaySearchLimitForm key={props.kind} {...props} />
            </DialogContent>
        </Dialog>
    );
}

function PlaySearchLimitForm({
    onOpenChange,
    kind,
    current,
    onApply,
}: Omit<PlaySearchLimitDialogProps, "open" | "title">): ReactElement {
    const initial =
        current.kind === "nodes" && kind === "nodes"
            ? current.nodes
            : current.kind === "depth" && kind === "depth"
              ? current.depth
              : SEARCH_LIMIT_DEFAULTS[kind];
    const [text, setText] = useState(String(initial));
    const inputRef = useRef<HTMLInputElement>(null);
    const helpId = useId();
    const { limit, error } = parseSearchLimitInput(text, kind);
    const help =
        limit === null
            ? error
            : limit.kind === "nodes"
              ? t("match.searchLimitDialog.nodeLimitHelp", { nodes: formatNodeCount(limit.nodes) })
              : t("match.searchLimitDialog.depthLimitHelp", {
                    limit: formatSearchLimit(limit) ?? "",
                });

    const apply = () => {
        if (limit === null) {
            inputRef.current?.focus();
            inputRef.current?.select();
            return;
        }
        onApply(limit);
        onOpenChange(false);
    };

    return (
        <form
            className="flex flex-col gap-4 pt-2"
            onSubmit={(event) => {
                event.preventDefault();
                apply();
            }}
        >
            <label className="flex items-center gap-1.5 text-sm text-wafuu-sumi">
                {kind === "nodes"
                    ? t("match.searchLimitDialog.nodeCountLabel")
                    : t("match.searchLimitDialog.depthLabel")}
                <input
                    ref={inputRef}
                    type="text"
                    inputMode="numeric"
                    value={text}
                    aria-invalid={error !== null || undefined}
                    aria-describedby={helpId}
                    onChange={(event) => setText(event.target.value)}
                    className={NUMBER_INPUT_CLASS}
                />
                {kind === "nodes" && t("match.searchLimitDialog.nodeUnit")}
            </label>
            <p
                id={helpId}
                role={error ? "alert" : undefined}
                className={cn(
                    "min-h-10 text-xs leading-relaxed [word-break:auto-phrase]",
                    error ? "text-destructive" : "text-wafuu-sumi-light",
                )}
            >
                {help}
            </p>
            <div className="flex gap-2">
                <Button
                    type="button"
                    variant="outline"
                    className={cn("flex-1", PLAY_OUTLINE_BUTTON)}
                    onClick={() => onOpenChange(false)}
                >
                    {t("common.dismissButton")}
                </Button>
                <Button
                    type="submit"
                    className={cn("h-10 flex-1 font-semibold", PLAY_PRIMARY_BUTTON)}
                >
                    {t("match.searchLimitDialog.confirmButton")}
                </Button>
            </div>
        </form>
    );
}
