import { movesToCsa } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
import { useUsageTracker } from "../../../providers/UsageContext";
import { Button } from "../../button";
import { useNavigation } from "../contexts/NavigationContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { PLAY_OUTLINE_BUTTON } from "./playStyles";
import { isHirateStart } from "./startPositions";

type KifuFormat = "kif" | "csa" | "usi";

const FORMATS: ReadonlyArray<{ id: KifuFormat; label: string; description: string }> = [
    { id: "kif", label: "KIF", description: "多くの将棋ソフト・サイトで読める棋譜" },
    { id: "csa", label: "CSA", description: "コンピュータ将棋の対局で使う形式" },
    { id: "usi", label: "USI", description: "開始局面と指し手（USI の position の形）" },
];

/** CSA にできない棋譜（平手でない開始局面・パスを含む）のときの説明。 */
const CSA_UNAVAILABLE = "CSA は、平手から指したパスのない棋譜だけコピーできます";

/** 形式ごとの棋譜の文字列を作り、クリップボードに写す。 */
function useKifuCopy(): {
    copiedFormat: KifuFormat | null;
    copyFailed: boolean;
    csaAvailable: boolean;
    copy: (format: KifuFormat) => void;
} {
    const track = useUsageTracker();
    const { handleCopyKif, kifMoves, kifuTree } = useNavigation();
    const { play } = useShogiMatchConfig();
    const [result, setResult] = useState<KifuFormat | "failed" | null>(null);
    const latestRequest = useRef(0);
    const startSfen = (kifuTree?.startSfen ?? "startpos").replace(/^sfen\s+/, "");
    const isHirate = isHirateStart(startSfen);
    const moves = kifMoves.map((move) => move.usiMove);
    const csaAvailable = isHirate && !moves.some((move) => move.toLowerCase() === "pass");

    const textOf = (format: KifuFormat): string | null => {
        if (format === "kif") return handleCopyKif();
        if (format === "usi") {
            const position = isHirate ? "position startpos" : `position sfen ${startSfen}`;
            return moves.length > 0 ? `${position} moves ${moves.join(" ")}` : position;
        }
        if (!csaAvailable) return null;
        try {
            return movesToCsa(moves, {
                senteName: play?.playerNames.sente,
                goteName: play?.playerNames.gote,
            });
        } catch {
            return null;
        }
    };

    const copy = async (format: KifuFormat) => {
        const request = ++latestRequest.current;
        setResult(null);
        try {
            const text = textOf(format);
            if (text === null || !navigator.clipboard) {
                setResult("failed");
                return;
            }
            await navigator.clipboard.writeText(text);
        } catch {
            if (request === latestRequest.current) setResult("failed");
            return;
        }
        if (request === latestRequest.current) setResult(format);
        track("kifu_export", { format });
    };
    return {
        copiedFormat: result === "failed" ? null : result,
        copyFailed: result === "failed",
        csaAvailable,
        copy,
    };
}

const COPY_FAILED = "コピーできませんでした（クリップボードの許可を確認）";

const labelOf = (format: KifuFormat): string =>
    FORMATS.find((candidate) => candidate.id === format)?.label ?? format;

export function KifuCopyButtons({
    className,
    variant = "compact",
    centered = false,
}: {
    className?: string;
    variant?: "compact" | "sheet";
    centered?: boolean;
}): ReactElement {
    const { copiedFormat, copyFailed, csaAvailable, copy } = useKifuCopy();
    const inSheet = variant === "sheet";
    return (
        <div className={cn("flex flex-col gap-1", centered && "text-center", className)}>
            <div
                className={cn(
                    "flex flex-wrap items-center gap-x-2 gap-y-1",
                    centered && "justify-center",
                )}
            >
                <span className="text-sm text-wafuu-sumi-light">棋譜をコピー</span>
                {FORMATS.map((format) => {
                    const disabled = format.id === "csa" && !csaAvailable;
                    return (
                        <Button
                            key={format.id}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={disabled}
                            title={disabled ? CSA_UNAVAILABLE : format.description}
                            aria-label={`${format.label} 形式でコピー`}
                            className={cn(
                                PLAY_OUTLINE_BUTTON,
                                inSheet
                                    ? "h-10 min-w-12 px-2 text-sm font-semibold"
                                    : "h-8 min-w-12 px-2 text-xs font-semibold",
                            )}
                            onClick={() => copy(format.id)}
                        >
                            {format.label}
                        </Button>
                    );
                })}
            </div>
            {inSheet && !csaAvailable && (
                <span className="text-xs tracking-tight text-wafuu-sumi-light">
                    {CSA_UNAVAILABLE}
                </span>
            )}
            <span aria-live="polite" className="min-h-4 text-xs leading-4 text-wafuu-sumi-light">
                {copyFailed && COPY_FAILED}
                {copiedFormat && `${labelOf(copiedFormat)} をコピーしました`}
            </span>
        </div>
    );
}
