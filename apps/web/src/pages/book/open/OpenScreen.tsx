import type { BookClient, BookSource, RecentBook, SeenPlace } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useIsMobile } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { type ReactElement, useRef, useState } from "react";
import { HeaderNav } from "../../../components/HeaderNav";
import { PageContainer } from "../../../components/PageContainer";
import { PageHeader } from "../../../components/PageHeader";
import { LoadingIndicator } from "../../../components/PageLoading";
import type { Asking, OpenFailure, Opening, OpenOptions } from "../BookPage";
import { GiveProvider } from "../give/GiveProvider";
import { seenPlace } from "../link";
import {
    isSampleOpening,
    openingOf,
    SAMPLE_ID,
    SAMPLE_OPENINGS,
    SAMPLE_SOURCE,
    type SampleOpening,
    sampleUrl,
    sampleView,
} from "../sample";
import { TEXT_LINK_CLASS } from "../textLink";
import { type BookView, setPanel } from "../view";
import { openFailure } from "./failure";
import { type GiveButton, GiveRow } from "./GiveRow";
import { HandedCard, OpeningCard } from "./OpeningCards";
import { pickBookFile } from "./pickFile";
import { RecentBooks } from "./RecentBooks";
import { isLasting, type Removal, RemoveDialog } from "./RemoveDialog";
import { otherPlaces } from "./text";
import { useRecentBooks } from "./useRecentBooks";
import type { Failure } from "./Waiting";

interface OpenScreenProps {
    client: BookClient;
    /** 開いている途中の定跡。 */
    opening: Opening | null;
    failure: OpenFailure | null;
    /** 開くのに、ファイルを読む許可が要る定跡。 */
    asking: Asking | null;
    /** 着いた所で何を出すかを、まだ決めていない。一覧を出すと、すぐに並びが替わるか、消える。 */
    isArriving?: boolean;
    /** URL の印の定跡か棋譜がこの端末に無い、または渡された棋譜を開けない。 */
    trouble: "missing" | "forgotten" | "unreadable" | null;
    onOpen: (source: BookSource, options?: OpenOptions) => void;
}

/**
 * 盤の大きさは窓の大きさだけで決め、前に開いた定跡の行があっても 1 画面に収める。
 * 横長では 4 枚 2 段、縦長では 3 枚 3 段。
 */
const FRAME_CLASS =
    "gap-3 py-3 md:landscape:max-w-[calc(4*min(max(10.5rem,(100svh-19.25rem)/2),32rem)+5rem)] md:portrait:max-w-[calc(3*min(max(12rem,(100svh-22.75rem)/3),32rem)+4rem)]";
const GRID_CLASS =
    "grid grid-cols-2 gap-3 md:gap-4 md:landscape:grid-cols-4 md:portrait:grid-cols-3";

const placeAt = (places: readonly SeenPlace[], view: BookView | undefined): SeenPlace | null =>
    (view && places.find(({ id }) => id === seenPlace(view).id)) ?? null;

/** 付属の定跡を、入口から欄で開いただけで、まだどこも見ていないか。続ける所が無いので、札にしない。 */
const isUnseen = ({ id, last, addedMoves }: RecentBook) =>
    id === SAMPLE_ID && !last && addedMoves === 0;

/** 「続きから」のこの定跡の札で開くものか。付属の定跡は、URL の印から開き直した棋譜か局面だけ。 */
function isIn(book: RecentBook, what: Opening | OpenFailure | null): boolean {
    if (what?.source.kind === "recent") return what.source.id === book.id;
    if (what?.source.kind !== "sample" || book.id !== SAMPLE_ID) return false;
    const given = what.view?.given;
    return given !== undefined && [book.last, ...book.earlier].some((at) => at?.id === given);
}

/** 開いている間は、前の `value` を返す。 */
function useKept<T>(value: T | null, isOpening: boolean): T | null {
    const [kept, keep] = useState(value);
    const next = value ?? (isOpening ? kept : null);
    if (next !== kept) keep(next);
    return next;
}

/** 定跡を開く前の画面。 */
export function OpenScreen({
    client,
    opening,
    failure: failed,
    asking,
    isArriving = false,
    trouble,
    onOpen,
}: OpenScreenProps): ReactElement {
    // 開けなかった定跡は、選び直さないと開けなくなっていることがある。
    const recent = useRecentBooks(client, failed);
    /** 開けなかった札を消した後の、その失敗。理由だけを出さず、渡された棋譜は残す。 */
    const [settled, setSettled] = useState<OpenFailure | null>(null);
    const isOpening = opening !== null;
    // 開き直している間に消すと、札の並びと、札に出している所が動く。
    const kept = useKept(failed, isOpening);
    const failure = kept === settled ? null : kept;
    const { books, works } = recent;
    const phone = useIsMobile();
    const [removal, setRemoval] = useState<Removal | null>(null);
    const [pressed, setPressed] = useState(false);
    /** この画面で渡した棋譜か画像。ほかの画面から渡されたものは入れない。 */
    const [gave, setGave] = useState<readonly OpenOptions["given"][]>([]);
    const [refusal, setRefusal] = useState<string | null>(null);
    const troubles = {
        missing: t("bookPage.open.missing"),
        forgotten: t("bookPage.open.forgotten"),
        unreadable: t("bookPage.give.unreadable"),
    };
    const unopened = (opening ?? kept ?? asking)?.given;
    /** ほかの画面から渡されて、まだ開けていない棋譜。どの定跡を選んでも、それで開く。 */
    const given = gave.includes(unopened) ? undefined : unopened;
    const handed: RecentBook["last"] =
        given && !(given instanceof File) && given.ply !== undefined
            ? { line: given.line, ply: given.ply }
            : null;
    const heading = useRef<HTMLHeadingElement>(null);
    const returnFocus = useRef<HTMLElement | null>(null);

    function open(source: BookSource, options?: OpenOptions) {
        setPressed(true);
        setRefusal(null);
        recent.clearResults();
        const elsewhere = options?.given || options?.fromStart || options?.opening || options?.view;
        onOpen(source, given && !elsewhere ? { ...options, given } : options);
    }

    const sampleSource = (): BookSource => ({ kind: "sample", url: sampleUrl() });

    function openGiven(record: OpenOptions["given"]) {
        setGave((now) => [...now, record]);
        // 見えているのは見本の盤。前に開いた定跡で開くと、どの定跡で調べたのか分からなくなる。
        open(sampleSource(), { given: record });
    }

    const openCard = (name?: SampleOpening) =>
        open(sampleSource(), name ? { opening: name } : { view: sampleView(null) });

    async function chooseFile(options?: OpenOptions) {
        const picked = await pickBookFile();
        if (picked) open({ kind: "file", ...picked }, options);
    }

    /**
     * 許可を待っているか、開けなかった定跡で、開こうとしていた所。前に見ていた所は、その札で開き直す。
     * 見本の札は、消す所も指すので、最後に見ていた所から替えない。
     */
    function waitingPlace(book: RecentBook): Pick<OpenOptions, "view" | "returns" | "link"> {
        if (book.id === SAMPLE_ID) return {};
        const placeOf = ({ view, returns, link }: Asking | OpenFailure) => ({
            view,
            returns,
            link,
        });
        if (asking?.id === book.id) return placeOf(asking);
        if (!failure || !isIn(book, failure) || placeAt(book.earlier, failure.view)) return {};
        return placeOf(failure);
    }

    /** 定跡の札に出す、開いたときに見える局面。記録にある所なら、見ていた時刻も付ける。 */
    function lastIn(book: RecentBook): SeenPlace | null {
        const { view, link } = waitingPlace(book);
        const { last, earlier } = book;
        if (!view) return last && link?.ply !== undefined ? { ...last, ply: link.ply } : last;
        const recorded = last ? [last, ...earlier] : earlier;
        return { ...placeAt(recorded, view), ...seenPlace(view) };
    }

    async function openRecent(book: RecentBook, fromStart: boolean) {
        await openIn(book, fromStart ? { fromStart } : waitingPlace(book));
    }

    async function openIn({ id, access }: RecentBook, options: OpenOptions, choose = false) {
        if (access !== "choose" && !choose) return open({ kind: "recent", id }, options);
        const picked = await pickBookFile();
        if (picked) open({ kind: "recent", id, ...picked }, options);
    }

    /** `isFailed` は、開けなかった理由を出している札か。 */
    async function forgetPlace(book: RecentBook, place: SeenPlace, isFailed: boolean) {
        await recent.forgetPlace(book, place);
        if (isFailed) setSettled(failure);
        heading.current?.focus();
    }

    /** 見本の札は、見ていた所 1 つを指す。ほかの札が残るあいだは、見本ごと消さない。 */
    function forget(book: RecentBook, shown: SeenPlace | null) {
        const others = otherPlaces(book, shown);
        if (book.id === SAMPLE_ID && shown && others.length > 0) {
            const isFailed = isIn(book, failure) && !placeAt(others, failure?.view);
            return void forgetPlace(book, shown, isFailed);
        }
        // 済んだことを出している札には、見ていた所が出ていない。
        const isDone = works.get(book.id)?.state === "done";
        askRemoval({ book, of: "row", shown: isDone ? null : shown });
    }

    async function store(book: RecentBook) {
        const picked = book.access === "choose" ? await pickBookFile() : undefined;
        if (picked !== null) await recent.store(book, picked);
    }

    async function remove({ book, of, shown }: Removal) {
        setRemoval(null);
        const left = await (of === "stored" ? recent.removeStored(book) : recent.forget(book));
        if (left) return of === "row" ? forget(left, shown) : askRemoval({ book: left, of, shown });
        if (of !== "row") return;
        if (isIn(book, failure)) setSettled(failure);
        // 行ごと消えるボタンに、フォーカスを残さない。
        heading.current?.focus();
    }

    function askRemoval(next: Removal) {
        if (!isLasting(next)) return void remove(next);
        setRemoval(next);
    }

    function workFailure(book: RecentBook): Failure | null {
        const work = works.get(book.id);
        const isRetrying = work?.state === "running";
        const failed = isRetrying ? work.failed : work?.state === "failed" ? work : null;
        if (!work || !failed) return null;
        const { text, retryable } = failed;
        const retry = () => void (work.of === "store" ? store(book) : recent.save(book));
        const action = { label: t("bookPage.open.retry"), onSelect: retry };
        return { text, isRetrying, ...(retryable && { action }) };
    }

    /** 一番上のボタンから渡して、見本の定跡で開こうとしているなら、そのボタン。 */
    function buttonOf(what: Opening | OpenFailure | null): GiveButton | null {
        if (what?.source.kind === "file") return "file";
        if (what?.source.kind !== "sample" || books?.some((book) => isIn(book, what))) return null;
        if (what.view?.panel === "place") return "place";
        if (!what.given || !gave.includes(what.given)) return null;
        return what.given instanceof File ? "image" : "paste";
    }

    /** 見本を開く進みか失敗を出す札。戦型の名前で指す。 */
    function cardOf(what: Opening | OpenFailure | null) {
        if (what?.source.kind !== "sample" || buttonOf(what)) return null;
        if (books?.some((book) => isIn(book, what))) return null;
        const { view, link, opening: name = link?.opening } = what;
        return isSampleOpening(name) ? name : ((view && openingOf(view.line)) ?? "hirate");
    }

    function failureLine(book?: RecentBook): Failure | null {
        if (!failure) return null;
        const { source, opening: name, code, ...place } = failure;
        const { text, recovery } = openFailure(code, source.kind);
        const chooseAgain = () => book && void openIn(book, place, true);
        const actions = {
            retry: {
                label: t("bookPage.open.retry"),
                onSelect: () => open(source, { opening: name, ...place }),
            },
            chooseOther: {
                label: t("bookPage.open.chooseOther"),
                // 前の定跡の札で違うファイルを選んだだけなら、その定跡の選び直し。
                onSelect: book ? chooseAgain : () => void chooseFile({ given: place.given }),
            },
            chooseAgain: {
                label: t("bookPage.open.chooseAgain"),
                onSelect: chooseAgain,
            },
            reload: {
                label: t("bookPage.viewer.reload"),
                onSelect: () => window.location.reload(),
            },
        };
        return { text, action: actions[recovery], isRetrying: isOpening };
    }

    const waitingAt = (here: boolean) => (here ? opening : null);
    const failureAt = (here: boolean) => (here && !isOpening ? failureLine() : null);

    function giveFailure() {
        if (refusal !== null) return { of: "paste" as const, line: { text: refusal } };
        const of = buttonOf(failure);
        const line = failureLine();
        return of && line && { of, line };
    }
    const waitingButton = buttonOf(opening);

    /** 許可を待つ定跡を先頭に出し、開いたときの局面を添える。 */
    const listed = books
        ?.filter((book) => !isUnseen(book))
        .map((book) => {
            // 渡された局面か、選び直しが要ることを出している札には、見ていた所が出ていない。
            const shown = handed || book.access === "choose" ? null : lastIn(book);
            const others = handed ? [] : otherPlaces(book, shown);
            const isAt = (what: Opening | OpenFailure | null, place: SeenPlace | null) =>
                isIn(book, what) && placeAt(others, what?.view) === place;
            return { book, shown, others, isAt };
        })
        .sort((a, b) => Number(b.book.id === asking?.id) - Number(a.book.id === asking?.id));
    // URL の定跡がすぐに開くとき、一覧を一瞬だけ見せない。
    const resuming = !pressed && opening !== null && opening.progress === null;

    return (
        <GiveProvider
            target={{
                openRecord: openGiven,
                openImage: openGiven,
                openBook: open,
                refuse: setRefusal,
            }}
            surface={phone ? "sheet" : "popover"}
        >
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/", hideOnMobile: true },
                    { label: t("bookPage.open.title") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer className={FRAME_CLASS}>
                {/* 上の帯に同じ題がある。 */}
                <h1 ref={heading} tabIndex={-1} className="sr-only">
                    {t("bookPage.open.title")}
                </h1>
                {trouble && (
                    <p role="alert" className="text-sm text-destructive">
                        {troubles[trouble]}
                    </p>
                )}
                {!listed || isArriving || resuming ? (
                    <LoadingIndicator />
                ) : (
                    <>
                        {/* 前に開いた定跡の有無で場所を変えない。見ずに押すと、別のものが開く。 */}
                        <GiveRow
                            waiting={opening && waitingButton && { ...opening, of: waitingButton }}
                            failure={giveFailure()}
                            onPlace={() =>
                                open(sampleSource(), {
                                    view: setPanel(sampleView(null), "place").view,
                                })
                            }
                            onChooseFile={() => void chooseFile()}
                        />
                        {listed.length > 0 && (
                            <RecentBooks
                                listed={listed}
                                handed={handed}
                                other={({ book, isAt }, place, view) => ({
                                    opening: waitingAt(isAt(opening, place)),
                                    isLocked: isIn(book, opening),
                                    failure: isAt(failure, place) ? failureLine(book) : null,
                                    onOpen: () => void openIn(book, { view }),
                                    onForget: () =>
                                        void forgetPlace(book, place, isAt(failure, place)),
                                })}
                                item={({ book, shown, isAt }) => ({
                                    opening: waitingAt(isAt(opening, null)),
                                    isLocked: isIn(book, opening),
                                    work: works.get(book.id) ?? null,
                                    failure:
                                        (isAt(failure, null) ? failureLine(book) : null) ??
                                        workFailure(book),
                                    asking: asking?.id === book.id,
                                    onOpen: (fromStart) => void openRecent(book, fromStart),
                                    onStore: () => void store(book),
                                    onSave: () => void recent.save(book),
                                    onRemoveStored: (trigger) => {
                                        returnFocus.current = trigger;
                                        askRemoval({ book, of: "stored", shown: null });
                                    },
                                    onForget: (trigger) => {
                                        returnFocus.current = trigger;
                                        forget(book, shown);
                                    },
                                })}
                            />
                        )}
                        <ul className={GRID_CLASS}>
                            {handed ? (
                                <HandedCard
                                    handed={handed}
                                    waiting={waitingAt(cardOf(opening) !== null)}
                                    failure={failureAt(cardOf(failure) !== null)}
                                    onOpen={() => open(sampleSource())}
                                />
                            ) : (
                                [undefined, ...SAMPLE_OPENINGS].map((name) => {
                                    const place = name ?? "hirate";
                                    return (
                                        <OpeningCard
                                            key={place}
                                            opening={name}
                                            waiting={waitingAt(cardOf(opening) === place)}
                                            failure={failureAt(cardOf(failure) === place)}
                                            onOpen={() => openCard(name)}
                                        />
                                    );
                                })
                            )}
                        </ul>
                        <p className="text-xs text-wafuu-sumi-light">
                            <a
                                href={SAMPLE_SOURCE.url}
                                target="_blank"
                                rel="noreferrer"
                                className={TEXT_LINK_CLASS}
                            >
                                {t("bookPage.open.source")}
                            </a>
                        </p>
                    </>
                )}
            </PageContainer>
            <RemoveDialog
                removal={removal}
                onRemove={(chosen) => void remove(chosen)}
                onCancel={() => setRemoval(null)}
                returnFocus={() => returnFocus.current}
            />
        </GiveProvider>
    );
}
