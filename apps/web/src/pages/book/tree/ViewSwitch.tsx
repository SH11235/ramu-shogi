import { t } from "@shogi/i18n";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { Button } from "@shogi/ui/primitives/button";
import { BAND_BUTTON_CLASS } from "../viewer/band";
import { useBookViewer } from "../viewer/context";
import type { TreeView } from "./useTreeView";

/** 候補手と手順を、表で見るか、木で見るか。スマホでは、替わる先を 1 つのボタンに書く。 */
export function ViewSwitch({ tree: { shown, show } }: { tree: TreeView }) {
    const { layout, view } = useBookViewer();
    if (view.panel !== "moves" && view.panel !== "analyze") return null;
    const options = [
        { value: "table", label: t("bookPage.tree.table") },
        { value: "tree", label: t("bookPage.tree.tree") },
    ] as const;
    if (layout.kind !== "phone") {
        return (
            <ChoiceGroup
                options={options}
                value={shown}
                onChange={show}
                size="sm"
                className="me-2 flex-nowrap"
                optionClassName="min-h-10"
            />
        );
    }
    const other = options.find(({ value }) => value !== shown) ?? options[0];
    return (
        <Button
            variant="outline"
            size="sm"
            className={BAND_BUTTON_CLASS}
            onClick={() => show(other.value)}
        >
            {other.label}
        </Button>
    );
}
