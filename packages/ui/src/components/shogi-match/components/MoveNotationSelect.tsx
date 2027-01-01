import { t } from "@shogi/i18n";
import { NativeSelect } from "../../native-select";
import { useMoveNotationPreference } from "../hooks/useMoveNotation";
import { normalizeMoveNotation } from "../moveDisplayNotation";

export function MoveNotationSelect({
    id,
    className,
    wrapperClassName,
}: {
    id?: string;
    className?: string;
    wrapperClassName?: string;
}) {
    const [preference, setPreference] = useMoveNotationPreference();
    return (
        <NativeSelect
            id={id}
            className={className}
            wrapperClassName={wrapperClassName}
            aria-label={t("match.displaySettings.moveNotationLabel")}
            value={preference}
            onChange={(event) => setPreference(normalizeMoveNotation(event.currentTarget.value))}
        >
            <option value="auto">{t("match.displaySettings.moveNotationAuto")}</option>
            <option value="japanese">{t("match.displaySettings.moveNotationJapanese")}</option>
            <option value="western">{t("match.displaySettings.moveNotationWestern")}</option>
        </NativeSelect>
    );
}
