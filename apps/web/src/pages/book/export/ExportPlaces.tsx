import { formatFileSize } from "@shogi/app-core";
import type { ExportEstimate } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { type ReactNode, useId } from "react";
import { type ExportFailure, failureView } from "./failure";
import type { ExportPlace, PlaceChoice } from "./places";
import { estimatedTime } from "./time";

interface PlaceRowProps {
    name: string;
    title: string;
    note?: ReactNode;
    /** 右端に出すもの。 */
    aside?: ReactNode;
    selected: boolean;
    disabled?: boolean;
    onSelect: () => void;
}

function PlaceRow({ name, title, note, aside, selected, disabled, onSelect }: PlaceRowProps) {
    return (
        <label
            className={cn(
                "relative flex min-h-14 items-center justify-between gap-3 border-b border-border px-3 py-1.5 has-focus-visible:focus-ring",
                selected
                    ? "rounded-md bg-wafuu-washi-warm ring-1 ring-inset ring-wafuu-sumi"
                    : "hover:bg-wafuu-washi-warm/60",
                disabled && "pointer-events-none",
            )}
        >
            <input
                type="radio"
                name={name}
                checked={selected}
                disabled={disabled}
                onChange={onSelect}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn("text-base font-medium", disabled && "text-wafuu-sumi-light")}>
                    {title}
                </span>
                {note && <span className="text-xs text-wafuu-sumi-light">{note}</span>}
            </span>
            {aside}
        </label>
    );
}

/** できない理由。必要な量が届いていれば、一緒に出す。 */
function Reason({
    failure,
    estimate,
}: {
    failure: ExportFailure;
    estimate: ExportEstimate | null;
}) {
    const { text, needs } = failureView(failure);
    return (
        <span role="alert" className="text-destructive">
            {t(text)}
            {needs && estimate && (
                <span className="ml-1 inline-block">
                    {t("bookPage.export.failure.needs", { size: formatFileSize(estimate[needs]) })}
                </span>
            )}
        </span>
    );
}

interface ExportPlacesProps {
    choice: PlaceChoice;
    estimate: ExportEstimate | null;
    /** 見込みを待っている。 */
    waiting: boolean;
    /** このブラウザで作れない理由。 */
    failure: ExportFailure | null;
    onSelect: (place: ExportPlace) => void;
}

export function ExportPlaces({
    choice: { places, selected, browserEnabled },
    estimate,
    waiting,
    failure,
    onSelect,
}: ExportPlacesProps) {
    const name = useId();
    const rows: Record<
        ExportPlace,
        Pick<PlaceRowProps, "title" | "note" | "aside" | "disabled">
    > = {
        browser: {
            title: t("bookPage.export.place.browser"),
            disabled: !browserEnabled,
            note: failure ? (
                <Reason failure={failure} estimate={estimate} />
            ) : (
                // 見込みが届いても行の高さを変えない。
                <span className="block min-h-4">
                    {!waiting && estimatedTime(estimate?.seconds ?? null)}
                </span>
            ),
            aside: failure ? null : waiting ? (
                <Spinner size="sm" className="text-wafuu-sumi-light" />
            ) : (
                estimate && (
                    <span className="shrink-0 text-right">
                        <span className="block text-sm tabular-nums">
                            {t("bookPage.export.needs", {
                                size: formatFileSize(estimate.memoryBytes),
                            })}
                        </span>
                        <span className="block text-xs text-wafuu-sumi-light">
                            {t("bookPage.export.memory")}
                        </span>
                    </span>
                )
            ),
        },
        command: { title: t("bookPage.export.place.command") },
        save: {
            title: t("bookPage.export.place.save"),
            note: t("bookPage.export.place.saveNote"),
        },
    };
    return (
        <fieldset>
            <legend className="text-xs text-wafuu-sumi-light">
                {t("bookPage.export.place.title")}
            </legend>
            <div className="mt-1 border-t border-border">
                {places.map((place) => (
                    <PlaceRow
                        key={place}
                        name={name}
                        selected={place === selected}
                        onSelect={() => onSelect(place)}
                        {...rows[place]}
                    />
                ))}
            </div>
        </fieldset>
    );
}
