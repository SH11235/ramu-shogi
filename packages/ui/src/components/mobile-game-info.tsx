import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useState } from "react";
import { Button } from "./button";
import { InfoIcon } from "./line-icons";
import { MobileReviewActionButton } from "./mobile-review-action";
import { BottomSheet } from "./shogi-match/components/BottomSheet";
import { KifCopyButton } from "./shogi-match/components/KifCopyButton";
import { useNavigation } from "./shogi-match/contexts/NavigationContext";
import { useShogiMatchConfig } from "./shogi-match/ShogiMatchContext";

export function MobileGameInfo({
    variant = "stacked",
    footer,
    children,
}: {
    /** 開くボタンの形。"stacked" はスマートフォンの操作の行、"inline" は PC の盤の上の行に合わせる。 */
    variant?: "stacked" | "inline";
    /** 送る箱の外に置く操作 */
    footer?: ReactNode;
    children: ReactNode;
}): ReactElement {
    const [open, setOpen] = useState(false);
    return (
        <BottomSheet
            open={open}
            onOpenChange={setOpen}
            title={t("uiMisc.mobileGameInfo.panelTitle")}
            height="auto"
            autoFocus
            footer={footer}
            className={cn("gap-0", variant === "inline" && "mx-auto max-w-[560px]")}
            trigger={
                variant === "inline" ? (
                    <Button type="button" variant="outline" className="h-8 gap-1 px-2">
                        <InfoIcon className="h-4 w-4" />
                        {t("uiMisc.mobileGameInfo.panelTitle")}
                    </Button>
                ) : (
                    <MobileReviewActionButton
                        icon={<InfoIcon className="h-5 w-5" />}
                        label={t("uiMisc.mobileGameInfo.panelTitle")}
                    />
                )
            }
        >
            {children}
        </BottomSheet>
    );
}

export function GameInfoKifCopy({
    placement = "column",
}: {
    /** "footer" は、シートの下端の操作の段に「閉じる」と並べる */
    placement?: "column" | "footer";
}): ReactElement {
    const { handleCopyKif } = useNavigation();
    const { reviewReady } = useShogiMatchConfig();
    const copyButton = (
        <KifCopyButton
            getKif={handleCopyKif}
            showLabel
            disabled={!reviewReady}
            errorPlacement={placement === "footer" ? "above" : "below"}
            // シートの下端の段は、直接の子に左右の余白を付ける。
            className={placement === "footer" ? "!px-0 [&>button]:h-10" : undefined}
        />
    );
    return placement === "footer" ? (
        copyButton
    ) : (
        <div className="mt-3 grid gap-1">{copyButton}</div>
    );
}
