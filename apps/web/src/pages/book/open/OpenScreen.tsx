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
    openingOf,
    SAMPLE_ID,
    SAMPLE_OPENINGS,
    SAMPLE_SOURCE_URL,
    type SampleOpening,
    sampleUrl,
    sampleView,
} from "../sample";
import { TEXT_LINK_CLASS } from "../textLink";
import { type BookView, setPanel } from "../view";
import { openFailure } from "./failure";
import { GiveRow } from "./GiveRow";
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

/** `view` を見ていたのが、最後より前なら、その所。 */
const earlierAt = ({ earlier }: RecentBook, view: BookView | undefined): SeenPlace | null =>
    (view && earlier.find(({ id }) => id === seenPlace(view).id)) ?? null;

/** 定跡を開く前の画面。 */
export function OpenScreen({
    client,
    opening,
    failure,
    asking,
    trouble,
    onOpen,
}: OpenScreenProps): ReactElement {
    // 開けなかった定跡は、選び直さないと開けなくなっていることがある。
    const recent = useRecentBooks(client, failure);
    const { books, works } = recent;
    const phone = useIsMobile();
    const [removal, setRemoval] = useState<Removal | null>(null);
    const [pressed, setPressed] = useState(false);
    /** この画面で棋譜か画像を渡した。ほかの画面から渡されたのでない。 */
    const [gave, setGave] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    const troubles = {
        missing: t("bookPage.open.missing"),
        forgotten: t("bookPage.open.forgotten"),
        unreadable: t("bookPage.give.unreadable"),
    };
    /** 渡されて、まだ開けていない棋譜か画像。どの定跡を選んでも、それで開く。 */
    const given = opening?.given ?? failure?.given ?? asking?.given;
    const handed: RecentBook["last"] =
        !gave && given && !(given instanceof File) && given.ply !== undefined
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
        setGave(true);
        // 見えているのは見本の盤。前に開いた定跡で開くと、どの定跡で調べたのか分からなくなる。
        open(sampleSource(), { given: record });
    }

    const openCard = (name?: SampleOpening) =>
        open(sampleSource(), name ? { opening: name } : { view: sampleView(null) });

    async function chooseFile() {
        const picked = await pickBookFile();
        if (picked) open({ kind: "file", ...picked });
    }

    /**
     * 許可を待っているか、開けなかった定跡で、開こうとしていた所。前に見ていた所は、その札で開き直す。
     * 見本の札は、消す所も指すので、最後に見ていた所から替えない。
     */
    function waitingPlace(book: RecentBook): Pick<OpenOptions, "view" | "link"> {
        if (book.id === SAMPLE_ID) return {};
        const place = asking?.id === book.id ? asking : isAt(failure, book, null) && failure;
        return place ? { view: place.view, link: place.link } : {};
    }

    /** 開いたときに見える局面。 */
    function lastIn(book: RecentBook): RecentBook["last"] {
        const { view, link } = waitingPlace(book);
        if (view) return seenPlace(view);
        return link?.ply !== undefined && book.last ? { ...book.last, ply: link.ply } : book.last;
    }

    async function openRecent(book: RecentBook, fromStart = false, choose = false) {
        await openIn(book, fromStart ? { fromStart } : waitingPlace(book), choose);
    }

    async function openIn({ id, access }: RecentBook, options: OpenOptions, choose = false) {
        if (access !== "choose" && !choose) return open({ kind: "recent", id }, options);
        const picked = await pickBookFile();
        if (picked) open({ kind: "recent", id, ...picked }, options);
    }

    async function forgetPlace(...of: Parameters<typeof recent.forgetPlace>) {
        await recent.forgetPlace(...of);
        heading.current?.focus();
    }

    /** 見本の札は、見ていた所 1 つを指す。ほかの札が残るあいだは、見本ごと消さない。 */
    function forget(book: RecentBook, shown: SeenPlace | null) {
        if (book.id === SAMPLE_ID && shown && otherPlaces(book, shown).length > 0) {
            return void forgetPlace(book, shown);
        }
        askRemoval({ book, of: "row", shown });
    }

    async function store(book: RecentBook) {
        const picked = book.access === "choose" ? await pickBookFile() : undefined;
        if (picked !== null) await recent.store(book, picked);
    }

    async function remove({ book, of, shown }: Removal) {
        setRemoval(null);
        const left = await (of === "stored" ? recent.removeStored(book) : recent.forget(book));
        if (left) return of === "row" ? forget(left, shown) : askRemoval({ book: left, of, shown });
        // 行ごと消えるボタンに、フォーカスを残さない。
        if (of === "row") heading.current?.focus();
    }

    function askRemoval(next: Removal) {
        if (!isLasting(next)) return void remove(next);
        setRemoval(next);
    }

    function workFailure(book: RecentBook): Failure | null {
        const work = works.get(book.id);
        if (work?.state !== "failed") return null;
        if (!work.retryable) return { text: work.text };
        const retry = () => void (work.of === "store" ? store(book) : recent.save(book));
        return { text: work.text, action: { label: t("bookPage.open.retry"), onSelect: retry } };
    }

    /** `book` の、`place` の札で開こうとしているか。前に見ていた所のほかは、定跡の札 (null)。 */
    function isAt(
        what: Opening | OpenFailure | null,
        book: RecentBook,
        place: SeenPlace | null,
    ): boolean {
        if (what?.source.kind !== "recent" || what.source.id !== book.id) return false;
        return earlierAt(book, what.view) === place;
    }

    /** 見本を開く進みか失敗を出す所。戦型の名前は、その札。 */
    function samplePlace(what: Opening | OpenFailure | null) {
        if (what?.source.kind !== "sample") return null;
        const { opening: name, view } = what;
        if (view?.panel === "place") return "place";
        if (what.given && gave) return "give";
        return name ?? (view && openingOf(view.line)) ?? "hirate";
    }
    const openingPlace = samplePlace(opening);
    const failurePlace = samplePlace(failure);

    function failureLine(book?: RecentBook): Failure | null {
        if (!failure) return null;
        const { source, opening: name, view, link, code } = failure;
        const { text, recovery } = openFailure(code, source.kind);
        const actions = {
            retry: {
                label: t("bookPage.open.retry"),
                onSelect: () => open(source, { opening: name, view, link }),
            },
            chooseOther: {
                label: t("bookPage.open.chooseOther"),
                onSelect: () => void chooseFile(),
            },
            chooseAgain: {
                label: t("bookPage.open.chooseAgain"),
                onSelect: () => book && void openIn(book, { view, link }, true),
            },
            reload: {
                label: t("bookPage.viewer.reload"),
                onSelect: () => window.location.reload(),
            },
        };
        return { text, action: actions[recovery] };
    }

    const waitingAt = (here: boolean) => (here ? opening : null);
    const failureAt = (here: boolean) => (here ? failureLine() : null);

    /** 一番上のボタンから開けなかったなら、その理由とボタン。 */
    function giveFailure() {
        if (refusal !== null) return { of: "give" as const, text: refusal };
        const at = failure?.source.kind === "file" ? "file" : failurePlace;
        const of = (["give", "place", "file"] as const).find((button) => button === at);
        const line = failureLine();
        return of && line ? { ...line, of } : null;
    }

    /** 許可を待つ定跡を先頭に出し、開いたときの局面を添える。 */
    const listed = books
        ?.map((book) => ({ ...book, last: lastIn(book) }))
        .sort((a, b) => Number(b.id === asking?.id) - Number(a.id === asking?.id));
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
                {!listed || resuming ? (
                    <LoadingIndicator />
                ) : (
                    <>
                        {/* 前に開いた定跡の有無で場所を変えない。見ずに押すと、別のものが開く。 */}
                        <GiveRow
                            waiting={waitingAt(openingPlace === "give" || openingPlace === "place")}
                            fileWaiting={waitingAt(opening?.source.kind === "file")}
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
                                books={listed}
                                handed={handed}
                                earlier={(book, place, view) => ({
                                    opening: waitingAt(isAt(opening, book, place)),
                                    failure: isAt(failure, book, place) ? failureLine(book) : null,
                                    onOpen: () => void openIn(book, { view }),
                                    onForget: () => void forgetPlace(book, place),
                                })}
                                item={(book) => ({
                                    opening: waitingAt(isAt(opening, book, null)),
                                    work: works.get(book.id) ?? null,
                                    failure:
                                        (isAt(failure, book, null) ? failureLine(book) : null) ??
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
                                        forget(book, handed ? null : book.last);
                                    },
                                })}
                            />
                        )}
                        <ul className={GRID_CLASS}>
                            {handed ? (
                                <HandedCard
                                    handed={handed}
                                    waiting={waitingAt(openingPlace !== null)}
                                    failure={failureAt(failurePlace !== null)}
                                    onOpen={() => open(sampleSource())}
                                />
                            ) : (
                                [undefined, ...SAMPLE_OPENINGS].map((name) => {
                                    const place = name ?? "hirate";
                                    return (
                                        <OpeningCard
                                            key={place}
                                            opening={name}
                                            waiting={waitingAt(openingPlace === place)}
                                            failure={failureAt(failurePlace === place)}
                                            onOpen={() => openCard(name)}
                                        />
                                    );
                                })
                            )}
                        </ul>
                        <p className="text-xs text-wafuu-sumi-light">
                            <a
                                href={SAMPLE_SOURCE_URL}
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
