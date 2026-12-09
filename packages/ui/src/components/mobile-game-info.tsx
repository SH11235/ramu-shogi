import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useState } from "react";
import { BottomSheet } from "./shogi-match/components/BottomSheet";
import { KifCopyButton } from "./shogi-match/components/KifCopyButton";
import { useNavigation } from "./shogi-match/contexts/NavigationContext";
import { useShogiMatchConfig } from "./shogi-match/ShogiMatchContext";

export function MobileGameInfo({ children }: { children: ReactNode }): ReactElement {
    const [open, setOpen] = useState(false);
    return (
        <BottomSheet
            open={open}
            onOpenChange={setOpen}
            title={t("uiMisc.mobileGameInfo.panelTitle")}
            height="auto"
            autoFocus
            trigger={
                <button
                    type="button"
                    className="relative shrink-0 rounded px-2 py-0.5 text-xs text-wafuu-shu after:absolute after:inset-x-0 after:-inset-y-1.5 hover:bg-muted/60"
                >
                    {t("uiMisc.mobileGameInfo.panelTitle")}
                </button>
            }
        >
            {children}
        </BottomSheet>
    );
}

export function GameInfoKifCopy(): ReactElement {
    const { handleCopyKif } = useNavigation();
    const { reviewReady } = useShogiMatchConfig();
    return (
        <div className="mt-3 grid gap-1">
            <KifCopyButton getKif={handleCopyKif} showLabel disabled={!reviewReady} />
        </div>
    );
}
