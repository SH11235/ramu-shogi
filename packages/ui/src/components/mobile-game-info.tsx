import { type ReactElement, type ReactNode, useState } from "react";
import { BottomSheet } from "./shogi-match/components/BottomSheet";

export function MobileGameInfo({ children }: { children: ReactNode }): ReactElement {
    const [open, setOpen] = useState(false);
    return (
        <BottomSheet
            open={open}
            onOpenChange={setOpen}
            title="対局情報"
            height="auto"
            autoFocus
            trigger={
                <button
                    type="button"
                    className="relative shrink-0 rounded px-2 py-0.5 text-xs text-wafuu-shu after:absolute after:inset-x-0 after:-inset-y-1.5 hover:bg-muted/60"
                >
                    対局情報
                </button>
            }
        >
            {children}
        </BottomSheet>
    );
}
