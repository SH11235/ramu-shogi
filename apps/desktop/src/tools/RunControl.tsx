import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui";
import type { ReactElement } from "react";
import type { RunBlock } from "./preflight";

const BLOCK_HINTS = {
    starting: "desktop.toolsPreflight.runStartingHint",
    checking: "desktop.toolsPreflight.runCheckingHint",
    required: "desktop.toolsPreflight.runRequiredHint",
    restore: "desktop.toolsPreflight.runRestoreHint",
    errors: "desktop.toolsPreflight.runDisabledHint",
    failed: "desktop.toolsPreflight.runFailedHint",
} as const satisfies Record<RunBlock, string>;

export function runBlockHint(block: RunBlock | null): string | null {
    return block ? t(BLOCK_HINTS[block]) : null;
}

/** 朱の主ボタン。押せないときは、理由を隣の 1 行で言う (呼ぶ側が `runBlockHint` を並べる)。 */
export function RunButton({
    label,
    block,
    className,
    onRun,
}: {
    label: string;
    block: RunBlock | null;
    className?: string;
    onRun: () => void;
}): ReactElement {
    return (
        <Button className={className} disabled={block !== null} onClick={onRun}>
            {label}
        </Button>
    );
}
