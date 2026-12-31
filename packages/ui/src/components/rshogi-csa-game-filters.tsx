/**
 * 終局済みの棋譜を絞り込む 5 つの条件の欄。
 *
 * 1 つの条件は 1 つの枠で、今の値・変える操作・外す操作をその中に持つ。一覧の横に置く形（`side`）と、狭い画面で
 * 下から出す面の形（`sheet`）で同じ欄を使う。いつ検索に効かせるかは呼び出し側が決める。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { RshogiGameEventMeta, RshogiGameResultKind } from "@shogi/match-client";
import {
    type ComponentPropsWithRef,
    type FocusEvent,
    type ReactElement,
    type ReactNode,
    type RefObject,
    useId,
} from "react";
import { ChevronDownIcon, CloseIcon, SearchIcon } from "./line-icons";
import { formatListDay } from "./list-date-time";
import { NativeSelect } from "./native-select";
import { FittedName } from "./nnue-library/FittedName";
import { RshogiEventLinks } from "./rshogi-csa-event-meta";
import {
    MAX_TEXT_LENGTH,
    RESULT_OPTIONS,
    type RshogiGameBrowserSearch,
} from "./rshogi-csa-game-search";
import {
    RSHOGI_VENUE_FILTERS,
    type RshogiVenueFilterKind,
    rshogiVenueLabel,
} from "./rshogi-csa-venue";

/** 欄の値。空文字は「条件なし」。 */
export interface RshogiGameFilterValues {
    name: string;
    result: "" | RshogiGameResultKind;
    from: string;
    to: string;
    venue: "" | RshogiVenueFilterKind;
    event: string;
}

export const toFilterValues = (search: RshogiGameBrowserSearch): RshogiGameFilterValues => ({
    name: search.name ?? "",
    result: search.result ?? "",
    from: search.from ?? "",
    to: search.to ?? "",
    venue: search.venue ?? "",
    event: search.event ?? "",
});

/** 1 つの枠で扱う条件。日付の範囲は 2 つの値で 1 つの条件。 */
export type RshogiGameFilterField = "name" | "event" | "venue" | "result" | "dates";

export const FILTER_KEYS: Record<RshogiGameFilterField, readonly (keyof RshogiGameFilterValues)[]> =
    {
        name: ["name"],
        event: ["event"],
        venue: ["venue"],
        result: ["result"],
        dates: ["from", "to"],
    };

export interface RshogiEventOption {
    event: string;
    /** 局数を付けない名前。 */
    name: string;
    /** 選択肢に出す文。 */
    label: string;
}

/** 日付の欄。値が空でも入力の途中のことがあるので、欄そのものを見て確かめる。 */
export type RshogiDateInputs = Record<"from" | "to", HTMLInputElement | null>;

export const NO_DATE_INPUTS: RshogiDateInputs = { from: null, to: null };

type FilterLayout = "side" | "sheet";

const resultLabel = (result: RshogiGameResultKind): string => {
    const option = RESULT_OPTIONS.find(({ value }) => value === result);
    return option ? t(option.label) : result;
};

/** 枠の見た目。上の一覧の切り替えと同じ種類に見えないよう、効いていても枠は太くしない。 */
const frameClass = (isActive: boolean): string =>
    cn(
        "rounded-md border text-sm text-wafuu-sumi",
        isActive ? "border-wafuu-sumi-light bg-wafuu-washi-warm" : "border-border bg-background",
    );

function ClearFilterButton({
    filter,
    className,
    ...props
}: Omit<ComponentPropsWithRef<"button">, "type"> & { filter: string }): ReactElement {
    const label = t("viewer.search.removeFilterButton", { filter });
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className={cn(
                "absolute inset-y-0 z-10 flex items-center justify-center rounded-md text-wafuu-sumi hover:text-wafuu-shu focus-visible:focus-ring-inset",
                className,
            )}
            {...props}
        >
            <CloseIcon className="size-4" />
        </button>
    );
}

interface FilterRowProps {
    layout: FilterLayout;
    label: ReactElement;
    children: ReactNode;
}

function FilterRow({ layout, label, children }: FilterRowProps): ReactElement {
    return (
        <div
            className={cn(
                "flex min-w-0",
                layout === "side"
                    ? "flex-col gap-0.5 text-xs text-wafuu-sumi"
                    : "items-center gap-2 text-sm text-wafuu-sumi *:first:w-20 *:first:shrink-0 landscape-phone:*:first:w-16 landscape-phone:*:first:text-xs",
            )}
        >
            {label}
            <div
                className={cn(
                    // 2 行になる名前の上下にも余白が残る高さにする。
                    "relative h-11 min-w-0",
                    layout === "side" ? "[@media(min-height:700px)]:h-12" : "flex-1",
                )}
            >
                {children}
            </div>
        </div>
    );
}

interface SelectFilterProps {
    layout: FilterLayout;
    label: string;
    value: string;
    /** 選んだ値の表示。 */
    shown: ReactNode;
    /** 外すボタンの読み上げに使う、値まで入れた条件の名前。 */
    filter: string;
    options: readonly { value: string; label: string }[];
    onSelect: (value: string) => void;
    onClear: () => void;
}

/**
 * 選択肢から 1 つを選ぶ条件。標準の選択欄は中の文字を折り返せず、右端の操作の幅も空けられないので、文字だけを
 * 透明にして上に重ねる。押す所とフォーカスの枠は選択欄のまま。
 */
function SelectFilter({
    layout,
    label,
    value,
    shown,
    filter,
    options,
    onSelect,
    onClear,
}: SelectFilterProps): ReactElement {
    const id = useId();
    const isActive = value !== "";
    return (
        <FilterRow layout={layout} label={<label htmlFor={id}>{label}</label>}>
            <NativeSelect
                id={id}
                value={value}
                onChange={(event) => onSelect(event.target.value)}
                wrapperClassName="h-full"
                className={cn(
                    frameClass(isActive),
                    "h-full cursor-pointer text-transparent *:bg-background *:text-wafuu-sumi focus-visible:focus-ring-inset",
                )}
            >
                <option value="">{t("viewer.search.allOptionLabel")}</option>
                {options.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </NativeSelect>
            <span
                aria-hidden="true"
                className={cn(
                    "pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm leading-4.5",
                    layout === "side" ? "right-16" : "right-18",
                    isActive ? "font-semibold text-wafuu-sumi" : "text-wafuu-sumi-light",
                )}
            >
                {isActive ? shown : t("viewer.search.allOptionLabel")}
            </span>
            {isActive && (
                <ClearFilterButton
                    filter={filter}
                    onClick={onClear}
                    className={layout === "side" ? "right-8 w-8" : "right-8 w-10"}
                />
            )}
        </FilterRow>
    );
}

interface DateInputProps {
    side: "from" | "to";
    value: string;
    min?: string;
    isActive: boolean;
    inputs: RefObject<RshogiDateInputs>;
    errorId: string | undefined;
    onChange: (value: string) => void;
}

function DateInput({
    side,
    value,
    min,
    isActive,
    inputs,
    errorId,
    onChange,
}: DateInputProps): ReactElement {
    const weight = isActive ? "font-semibold" : "font-normal";
    return (
        <span className="relative flex h-full min-w-0 flex-1 items-center">
            <input
                ref={(element) => {
                    inputs.current[side] = element;
                }}
                type="date"
                aria-label={
                    side === "from"
                        ? t("viewer.search.fromDateLabel")
                        : t("viewer.search.toDateLabel")
                }
                value={value}
                min={min}
                // 年の欄に 5 桁以上を入れさせない。
                max="9999-12-31"
                aria-invalid={errorId ? true : undefined}
                aria-describedby={errorId}
                onChange={(event) => onChange(event.target.value)}
                className={cn(
                    "h-full w-full min-w-0 bg-transparent text-sm tabular-nums outline-none focus-visible:outline-none pointer-coarse:text-transparent pointer-coarse:[&::-webkit-calendar-picker-indicator]:opacity-0",
                    weight,
                )}
            />
            {/* 指で押す端末の日付の欄は、空だと何も出さない機種があり、書き方もアプリの表示言語に従わない。 */}
            <span
                aria-hidden="true"
                className={cn(
                    "pointer-events-none absolute inset-0 hidden items-center whitespace-nowrap text-sm tabular-nums pointer-coarse:flex",
                    weight,
                    value === "" && "text-wafuu-sumi-light",
                )}
            >
                {value !== ""
                    ? formatListDay(value)
                    : side === "from"
                      ? t("viewer.search.fromDatePlaceholder")
                      : t("viewer.search.toDatePlaceholder")}
            </span>
        </span>
    );
}

interface RshogiGameFilterFieldsProps {
    layout: FilterLayout;
    values: RshogiGameFilterValues;
    /** 一覧に効いている値。欄の値と違う間は、まだ効いていない見た目にする。 */
    effective: RshogiGameFilterValues;
    eventOptions: readonly RshogiEventOption[];
    dateInputs: RefObject<RshogiDateInputs>;
    /** 変えると日付の欄を作り直し、入力の途中の文字も消す。 */
    dateInputsKey: number;
    dateError: string | null;
    onChange: (field: RshogiGameFilterField, values: RshogiGameFilterValues) => void;
    onClear: (field: RshogiGameFilterField) => void;
    /** 打ち込む条件の枠からフォーカスが出たとき。 */
    onLeave?: (field: "name" | "dates") => void;
    /** 日付の欄で打ったとき。途中の文字を足しても消しても、値が空のままなら `onChange` は届かない。 */
    onDateKeyUp?: () => void;
    /** 選んでいるイベントの公式ページなど。 */
    eventMeta: RshogiGameEventMeta | undefined;
}

/** 条件の欄。並びと場所は、効いているかどうかで変えない。 */
export function RshogiGameFilterFields({
    layout,
    values,
    effective,
    eventOptions,
    dateInputs,
    dateInputsKey,
    dateError,
    onChange,
    onClear,
    onLeave,
    onDateKeyUp,
    eventMeta,
}: RshogiGameFilterFieldsProps): ReactElement {
    const id = useId();
    const nameId = `${id}-name`;
    const datesId = `${id}-dates`;
    const errorId = `${id}-date-error`;
    const typedName = values.name.trim();
    const isNameActive = typedName !== "" && typedName === effective.name.trim();
    const isFromActive = values.from !== "" && values.from === effective.from;
    const isToActive = values.to !== "" && values.to === effective.to;
    const eventName = eventOptions.find(({ event }) => event === values.event)?.name;
    /** 枠の中のボタンへ移っただけなら、離れた扱いにしない。 */
    const handleNameBlur = ({ currentTarget, relatedTarget }: FocusEvent): void => {
        if (!currentTarget.parentElement?.contains(relatedTarget as Node | null)) onLeave?.("name");
    };
    const clearWidth = layout === "side" ? "right-0 w-8" : "right-0 w-10";
    return (
        <>
            <FilterRow
                layout={layout}
                label={<label htmlFor={nameId}>{t("viewer.search.playerInputLabel")}</label>}
            >
                <div
                    className={cn(
                        frameClass(isNameActive),
                        "h-full overflow-hidden has-[input:focus-visible]:focus-ring-inset",
                    )}
                >
                    <input
                        id={nameId}
                        onBlur={handleNameBlur}
                        type="text"
                        value={values.name}
                        maxLength={MAX_TEXT_LENGTH}
                        enterKeyHint="search"
                        onChange={(event) =>
                            onChange("name", { ...values, name: event.target.value })
                        }
                        placeholder={
                            layout === "side"
                                ? t("viewer.search.playerInputPlaceholder")
                                : t("viewer.search.playerSheetPlaceholder")
                        }
                        className={cn(
                            "h-full w-full bg-transparent pr-10 pl-3 text-sm outline-none placeholder:font-normal placeholder:text-wafuu-sumi-light focus-visible:outline-none",
                            // 指で押す端末の入力欄は、拡大を防ぐため 16px に決まっている。ほかの欄の 14px に見えるよう縮める。
                            "pointer-coarse:h-[calc(100%/0.875)] pointer-coarse:w-[calc(100%/0.875)] pointer-coarse:origin-top-left pointer-coarse:scale-[0.875] pointer-coarse:pl-3.5",
                            isNameActive && "font-semibold",
                        )}
                    />
                    {layout === "side" && (
                        // Enter で検索できるよう、外すボタンに替わっている間もフォームに残す。Tab では次の条件へ進む。
                        <button
                            type="submit"
                            tabIndex={-1}
                            onBlur={handleNameBlur}
                            hidden={isNameActive}
                            aria-label={t("viewer.search.submitButton")}
                            aria-disabled={(typedName === "" && effective.name === "") || undefined}
                            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-md text-wafuu-sumi hover:text-wafuu-shu focus-visible:focus-ring-inset aria-disabled:text-wafuu-sumi-light"
                        >
                            <SearchIcon />
                        </button>
                    )}
                    {isNameActive && (
                        <ClearFilterButton
                            filter={t("viewer.search.playerFilterLabel", { name: typedName })}
                            onClick={() => onClear("name")}
                            className={clearWidth}
                        />
                    )}
                </div>
            </FilterRow>
            <SelectFilter
                layout={layout}
                label={t("viewer.search.eventSelectLabel")}
                value={values.event}
                shown={
                    <FittedName name={eventName ?? values.event} className="flex-1 wrap-anywhere" />
                }
                filter={t("viewer.search.eventFilterLabel", { event: eventName ?? values.event })}
                options={eventOptions.map(({ event, label }) => ({ value: event, label }))}
                onSelect={(event) => onChange("event", { ...values, event })}
                onClear={() => onClear("event")}
            />
            <SelectFilter
                layout={layout}
                label={t("viewer.search.venueSelectLabel")}
                value={values.venue}
                shown={values.venue && rshogiVenueLabel(values.venue)}
                filter={t("viewer.search.venueFilterLabel", {
                    venue: values.venue && rshogiVenueLabel(values.venue),
                })}
                options={RSHOGI_VENUE_FILTERS.map(({ kind }) => ({
                    value: kind,
                    label: rshogiVenueLabel(kind),
                }))}
                onSelect={(venue) =>
                    onChange("venue", {
                        ...values,
                        venue: venue as RshogiGameFilterValues["venue"],
                    })
                }
                onClear={() => onClear("venue")}
            />
            <SelectFilter
                layout={layout}
                label={t("viewer.search.resultSelectLabel")}
                value={values.result}
                shown={values.result && resultLabel(values.result)}
                filter={t("viewer.search.resultFilterLabel", {
                    result: values.result && resultLabel(values.result),
                })}
                options={RESULT_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))}
                onSelect={(result) =>
                    onChange("result", {
                        ...values,
                        result: result as RshogiGameFilterValues["result"],
                    })
                }
                onClear={() => onClear("result")}
            />
            <div className="flex min-w-0 flex-col gap-0.5">
                <FilterRow
                    layout={layout}
                    label={<span id={datesId}>{t("viewer.search.endDateLabel")}</span>}
                >
                    <fieldset
                        key={dateInputsKey}
                        aria-labelledby={datesId}
                        onKeyUp={onDateKeyUp}
                        onBlur={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget))
                                onLeave?.("dates");
                        }}
                        className={cn(
                            frameClass(isFromActive || isToActive),
                            "flex h-full min-w-0 items-center gap-1 has-[input:focus-visible]:focus-ring-inset",
                            layout === "side"
                                ? "pr-8 pl-2"
                                : "gap-2 pr-10 pl-3 landscape-phone:gap-1 landscape-phone:pr-9",
                            dateError && "border-destructive",
                        )}
                    >
                        <DateInput
                            side="from"
                            value={values.from}
                            isActive={isFromActive}
                            inputs={dateInputs}
                            errorId={dateError ? errorId : undefined}
                            onChange={(from) => onChange("dates", { ...values, from })}
                        />
                        <span aria-hidden="true" className="shrink-0 text-wafuu-sumi-light">
                            –
                        </span>
                        <DateInput
                            side="to"
                            value={values.to}
                            min={values.from || undefined}
                            isActive={isToActive}
                            inputs={dateInputs}
                            errorId={dateError ? errorId : undefined}
                            onChange={(to) => onChange("dates", { ...values, to })}
                        />
                        {(values.from ||
                            values.to ||
                            effective.from ||
                            effective.to ||
                            dateError) && (
                            <ClearFilterButton
                                filter={t("viewer.search.endDateLabel")}
                                onClick={() => onClear("dates")}
                                className={clearWidth}
                            />
                        )}
                    </fieldset>
                </FilterRow>
                {/* 誤りが出ても下のリンクを動かさないよう、1 行分の高さを先に取る。 */}
                <div className={cn("min-h-4", layout === "sheet" && "pl-22 landscape-phone:pl-18")}>
                    {dateError && (
                        <p id={errorId} role="alert" className="text-xs text-destructive">
                            {dateError}
                        </p>
                    )}
                </div>
            </div>
            <div
                data-testid={eventMeta && "rshogi-event-links"}
                className={cn(
                    "flex shrink-0 flex-wrap content-start gap-x-4 overflow-hidden text-xs leading-4 [&>a]:focus-visible:focus-ring-inset",
                    layout === "side"
                        ? "h-11.5 gap-y-1 border-t border-border pt-2"
                        : "h-14 [&>a]:leading-10",
                    !eventMeta && "invisible",
                )}
            >
                {eventMeta && <RshogiEventLinks meta={eventMeta} />}
            </div>
        </>
    );
}

/** 同じ年の範囲は、年で始まる書き方なら 2 つ目の年を省く。 */
function formatDateRange(from: string | undefined, to: string | undefined): string | null {
    if (!from && !to) return null;
    if (!from) return t("viewer.search.toFilterShortLabel", { date: formatListDay(to ?? "") });
    if (!to) return t("viewer.search.fromFilterShortLabel", { date: formatListDay(from) });
    const year = `${from.slice(0, 4)}/`;
    const end = formatListDay(to);
    return t("viewer.search.dateRangeShortLabel", {
        from: formatListDay(from),
        to: end.startsWith(year) ? end.slice(year.length) : end,
    });
}

/** 条件の箱の 1 行。条件の間を中点で区切る。 */
const SUMMARY_LINE_CLASS =
    "flex min-w-0 overflow-hidden whitespace-nowrap *:not-first:before:shrink-0 *:not-first:before:px-0.5 *:not-first:before:content-['·']";

interface RshogiGameFilterButtonProps extends Omit<ComponentPropsWithRef<"button">, "children"> {
    conditions: RshogiGameBrowserSearch;
    eventOptions: readonly RshogiEventOption[];
    /** 条件の面を開いているか。開いている間は、同じ値を後ろに並べない。 */
    isOpen: boolean;
}

/** 狭い画面で、今の条件を全部出し、押すと条件の面を開く箱。条件の数で高さを変えない。 */
export function RshogiGameFilterButton({
    conditions,
    eventOptions,
    isOpen,
    className,
    ...props
}: RshogiGameFilterButtonProps): ReactElement {
    const { name, event, venue, result, from, to } = conditions;
    const dates = formatDateRange(from, to);
    const count = [name, event, venue, result, dates].filter(Boolean).length;
    const isEventAlone = event !== undefined && count === 1;
    return (
        <button
            type="button"
            data-usage-action="viewer.search_detail"
            className={cn(
                frameClass(count > 0),
                "flex h-13 min-w-0 flex-1 items-center gap-1 pr-2 pl-3 text-left landscape-phone:h-10",
                className,
            )}
            {...props}
        >
            <span className={cn("min-w-0 flex-1", isOpen && "invisible")}>
                {count === 0 ? (
                    <span className="block truncate">{t("viewer.search.openFiltersButton")}</span>
                ) : (
                    <>
                        <span className="sr-only">
                            {t("viewer.search.filterCountLabel", { count })}{" "}
                        </span>
                        <span className="flex min-w-0 flex-col text-xs font-semibold leading-4.5 landscape-phone:leading-4">
                            {(name || result || dates) && (
                                // 日付と終わり方は、省略すると値が読めなくなる。対局者名から縮める。
                                <span className={SUMMARY_LINE_CLASS}>
                                    {name && (
                                        // 見えない写しの幅で、長い名前は 36px まで縮み、短い名前は字の幅のままになる。
                                        <span
                                            data-name={name}
                                            className="min-w-min shrink-[9999] before:invisible before:block before:h-0 before:max-w-9 before:overflow-hidden before:content-[attr(data-name)]"
                                        >
                                            <span className="line-clamp-1 whitespace-normal break-all wrap-anywhere">
                                                {name}
                                            </span>
                                        </span>
                                    )}
                                    {result && (
                                        <span className="min-w-0 truncate">
                                            {resultLabel(result)}
                                        </span>
                                    )}
                                    {dates && (
                                        <span className="shrink-0 tabular-nums">{dates}</span>
                                    )}
                                </span>
                            )}
                            {(venue || event) && (
                                <span className={SUMMARY_LINE_CLASS}>
                                    {venue && (
                                        <span className="shrink-0">{rshogiVenueLabel(venue)}</span>
                                    )}
                                    {event && (
                                        <span className="flex min-w-0 flex-1">
                                            <FittedName
                                                // 入る長さは、行数が変わったら測り直す。
                                                key={String(isEventAlone)}
                                                name={
                                                    eventOptions.find(
                                                        (option) => option.event === event,
                                                    )?.name ?? event
                                                }
                                                lines={isEventAlone ? 2 : 1}
                                                className="min-w-0 flex-1 whitespace-normal wrap-anywhere"
                                            />
                                        </span>
                                    )}
                                </span>
                            )}
                        </span>
                    </>
                )}
            </span>
            <ChevronDownIcon className="opacity-60" />
        </button>
    );
}
