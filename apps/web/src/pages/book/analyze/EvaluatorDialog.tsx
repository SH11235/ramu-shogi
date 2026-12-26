import { NnueLibraryDialog } from "@shogi/ui/components/nnue-library/NnueLibraryDialog";
import { useAccountNnue } from "../../../hooks/useAccountNnue";

/** 評価関数の一覧。取りに行く間も、開いている定跡と検討する局面から離れない。 */
export function EvaluatorDialog({ onClose }: { onClose: () => void }) {
    const account = useAccountNnue();
    return (
        <NnueLibraryDialog
            open
            onOpenChange={onClose}
            manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
            fallbackIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
            account={account}
        />
    );
}
