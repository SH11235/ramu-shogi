import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "../../dialog";
import { useShogiMatchConfig } from "../ShogiMatchContext";

type IconSize = "xs" | "sm" | "md" | "lg" | "xl" | "bar";

const SIZE_CONFIG: Record<IconSize, { icon: string; text: string; container: string }> = {
    xs: { icon: "w-4 h-4", text: "text-sm", container: "w-4 h-4" },
    sm: { icon: "w-5 h-5", text: "text-base", container: "w-5 h-5" },
    md: { icon: "w-6 h-6", text: "text-lg", container: "w-6 h-6" },
    lg: { icon: "w-8 h-8", text: "text-xl", container: "w-8 h-8" },
    xl: { icon: "w-10 h-10", text: "text-2xl", container: "w-10 h-10" },
    // 対局者の帯。ラム・ココはこのアプリの顔なので見分けられる大きさにする（スマホは盤を優先して一回り小さく）。
    bar: {
        icon: "w-8 h-8 md:w-10 md:h-10",
        text: "text-xl md:text-2xl",
        container: "w-8 h-8 md:w-10 md:h-10",
    },
};

interface PlayerIconProps {
    /** プレイヤー（先手/後手） */
    side: Player;
    /** AIプレイヤーかどうか */
    isAI?: boolean;
    /** アイコンサイズ */
    size?: IconSize;
    /** 追加のクラス名 */
    className?: string;
    /** AI時に色付き枠を表示するか（デフォルト: true） */
    showBorder?: boolean;
    /** クリックで拡大表示を有効にするか（AI時のみ有効） */
    enableZoom?: boolean;
    /** AIアイコンのURLを明示する場合に指定する。 */
    aiIconUrl?: string;
    /** 表示するプリセット。省略時は各側の選択に従い、null は共通の AI 表示を使う。 */
    presetKey?: string | null;
}

/**
 * プレイヤーアイコン
 * - 人間: ☗（先手）/ ☖（後手）を色付きで表示
 * - AI: 選択したプリセットのアイコンを色付き枠で表示（showBorder=falseで枠なし）
 * - enableZoom=trueの場合、AIアイコンクリックで拡大表示
 */
export function PlayerIcon({
    side,
    isAI = false,
    size = "md",
    className,
    showBorder = true,
    enableZoom = false,
    aiIconUrl,
    presetKey,
}: PlayerIconProps): ReactElement {
    const matchConfig = useShogiMatchConfig();
    const [isZoomOpen, setIsZoomOpen] = useState(false);
    const config = SIZE_CONFIG[size];
    const colorClass = side === "sente" ? "text-wafuu-shu" : "text-wafuu-ai";
    const borderColorClass = side === "sente" ? "ring-wafuu-shu" : "ring-wafuu-ai";
    const marker = side === "sente" ? "☗" : "☖";
    const aiAlt =
        side === "sente" ? t("match.playerIcon.senteAiAlt") : t("match.playerIcon.goteAiAlt");
    const aiTitle = side === "sente" ? t("common.senteLabel") : t("common.goteLabel");
    const selectedPresetKey = presetKey === undefined ? matchConfig.aiPresetKeys[side] : presetKey;
    const presetIconSrc =
        selectedPresetKey && Object.hasOwn(matchConfig.presetIconUrls, selectedPresetKey)
            ? matchConfig.presetIconUrls[selectedPresetKey]
            : undefined;
    const aiIconSrc =
        aiIconUrl ??
        presetIconSrc ??
        (selectedPresetKey === "ramu" ? matchConfig.aiIconUrl : undefined);
    const aiIconCrossOrigin = aiIconUrl === undefined && presetIconSrc ? "anonymous" : undefined;

    if (isAI && !aiIconSrc) {
        return (
            <span
                role="img"
                aria-label={aiAlt}
                title={aiTitle}
                className={cn(
                    "inline-flex shrink-0 select-none items-center justify-center rounded-full bg-wafuu-washi-warm text-xs font-bold",
                    config.icon,
                    colorClass,
                    showBorder && "ring-2",
                    showBorder && borderColorClass,
                    className,
                )}
            >
                AI
            </span>
        );
    }

    if (isAI) {
        const canZoom = enableZoom;
        const aiImage = (
            <img
                src={aiIconSrc}
                crossOrigin={aiIconCrossOrigin}
                alt={aiAlt}
                title={aiTitle}
                className={cn(
                    "rounded-full object-cover",
                    config.icon,
                    showBorder && "ring-2",
                    showBorder && borderColorClass,
                    canZoom && "cursor-pointer hover:opacity-80 transition-opacity",
                    className,
                )}
            />
        );
        return (
            <>
                {canZoom ? (
                    <button
                        type="button"
                        className={cn(
                            "inline-flex rounded-full border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                            borderColorClass,
                        )}
                        onClick={() => setIsZoomOpen(true)}
                        aria-label={t("match.playerIcon.expandImageButton", { name: aiAlt })}
                        aria-expanded={isZoomOpen}
                    >
                        {aiImage}
                    </button>
                ) : (
                    aiImage
                )}
                {canZoom && (
                    <Dialog open={isZoomOpen} onOpenChange={setIsZoomOpen}>
                        <DialogContent className="w-auto max-w-[min(90vw,400px)] p-4">
                            <DialogTitle className="sr-only">
                                {t("match.playerIcon.expandImageButton", { name: aiAlt })}
                            </DialogTitle>
                            <div className="flex flex-col items-center gap-3">
                                <img
                                    src={aiIconSrc}
                                    crossOrigin={aiIconCrossOrigin}
                                    alt={aiAlt}
                                    className="w-full max-w-[360px] rounded-lg object-cover"
                                />
                            </div>
                        </DialogContent>
                    </Dialog>
                )}
            </>
        );
    }

    return (
        <span
            className={cn(
                "inline-flex items-center justify-center font-bold select-none",
                config.container,
                config.text,
                colorClass,
                className,
            )}
            title={side === "sente" ? t("common.senteLabel") : t("common.goteLabel")}
        >
            {marker}
        </span>
    );
}
