import { cn } from "@shogi/design-system";
import { FitText } from "@shogi/ui/components/book/BookText";
import { UndoIcon } from "@shogi/ui/components/line-icons";
import { Button } from "@shogi/ui/primitives/button";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import type { WayBack } from "./useWayBack";

/**
 * 戻る道のボタン。表題の行の、いつも同じ所に 1 つだけ出す。戻る先の手数の方が大きいこともあるので、手送りと
 * 同じ「‹」は使わない。
 */
export function ReturnButton({ label, short, onSelect }: WayBack) {
    const phone = useBookViewer().layout.kind === "phone";
    return (
        <Button
            variant="outline"
            size={phone ? "sm" : "default"}
            className={cn(
                "gap-1 ps-2 pe-3",
                phone ? cn(BAND_BUTTON_CLASS, "gap-0.5 px-1.5") : "shrink-0",
            )}
            aria-label={label}
            onClick={onSelect}
        >
            <UndoIcon className={cn("shrink-0", phone ? "size-3.5" : "size-4")} />
            <FitText>{phone ? short : label}</FitText>
        </Button>
    );
}
