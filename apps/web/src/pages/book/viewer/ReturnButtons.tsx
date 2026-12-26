import { cn } from "@shogi/design-system";
import { FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import { useWaysBack } from "./useWaysBack";

/** 帰り道。幅が足りない画面では先頭の 1 つだけを出し、残りは ⋯ に入れる。 */
export function ReturnButtons() {
    const { layout } = useBookViewer();
    const ways = useWaysBack();
    const phone = layout.kind === "phone";
    return (layout.kind === "wide" ? ways : ways.slice(0, 1)).map(({ label, onSelect }) => (
        <Button
            key={label}
            variant="outline"
            size={phone ? "sm" : "default"}
            className={phone ? cn(BAND_BUTTON_CLASS, "min-w-0 shrink") : "px-3"}
            onClick={onSelect}
        >
            <FitText>{label}</FitText>
        </Button>
    ));
}
