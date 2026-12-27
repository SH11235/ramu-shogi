import { cn } from "@shogi/design-system";
import { FitText } from "@shogi/ui/components/book/BookText";
import { PrevIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { Button } from "@shogi/ui/primitives/button";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import type { WayBack } from "./useWayBack";

/** 戻る道のボタン。表題の行の、いつも同じ所に 1 つだけ出す。 */
export function ReturnButton({ label, onSelect }: WayBack) {
    const phone = useBookViewer().layout.kind === "phone";
    return (
        <Button
            variant="outline"
            size={phone ? "sm" : "default"}
            className={cn(
                "gap-1 ps-2 pe-3",
                phone ? cn(BAND_BUTTON_CLASS, "min-w-0 shrink") : "shrink-0",
            )}
            onClick={onSelect}
        >
            <PrevIcon className="size-4 shrink-0" />
            <FitText>{label}</FitText>
        </Button>
    );
}
