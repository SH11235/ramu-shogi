import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useState } from "react";
import { InfoIcon } from "./line-icons";
import { MobileReviewActionButton } from "./mobile-review-action";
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
                <MobileReviewActionButton
                    icon={<InfoIcon className="h-5 w-5" />}
                    label={t("uiMisc.mobileGameInfo.panelTitle")}
                />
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
