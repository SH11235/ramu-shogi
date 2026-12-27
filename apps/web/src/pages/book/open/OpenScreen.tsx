import type { BookClient, BookSource, RecentBook } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useIsMobile } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { type ReactElement, useRef, useState } from "react";
import { HeaderNav } from "../../../components/HeaderNav";
import { PageContainer } from "../../../components/PageContainer";
import { PageHeader } from "../../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../../components/PageHeading";
import { LoadingIndicator } from "../../../components/PageLoading";
import type { Asking, OpenFailure, Opening, OpenOptions } from "../BookPage";
import { GiveProvider } from "../give/GiveProvider";
import { seenPlace } from "../link";
import {
    openingOf,
    SAMPLE_ID,
    SAMPLE_OPENINGS,
    type SampleOpening,
    sampleUrl,
    sampleView,
} from "../sample";
import { setPanel } from "../view";
import { FileLink } from "./FileLink";
import { openFailure } from "./failure";
import { GiveRow } from "./GiveRow";
import { HandedCard, OpeningCard } from "./OpeningCards";
import { pickBookFile } from "./pickFile";
import { RecentBooks } from "./RecentBooks";
import { isLasting, type Removal, RemoveDialog } from "./RemoveDialog";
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
 * 盤の大きさは窓の大きさだけで決め、前に開いた定跡の行があっても下のボタンまで 1 画面に収める。
 * 横長では 4 枚 2 段、縦長では 3 枚 3 段で、9 つ目の枠に自分の棋譜・局面の入口を置く。
 */
const FRAME_CLASS =
    "gap-3 py-3 md:gap-4 md:py-4 md:landscape:max-w-[calc(4*min(max(10.5rem,(100svh-21.25rem)/2),32rem)+5rem)] md:portrait:max-w-[calc(3*min(max(10.5rem,(100svh-17rem)/3),32rem)+4rem)]";
const GRID_CLASS =
    "grid grid-cols-2 gap-x-3 gap-y-4 md:gap-4 md:landscape:grid-cols-4 md:portrait:grid-cols-3";
const GIVE_CLASS =
    "col-span-full flex flex-col gap-2 md:landscape:flex-row md:landscape:flex-wrap md:landscape:items-center md:landscape:justify-between md:landscape:border-t md:landscape:border-border md:landscape:pt-4 md:portrait:col-span-1";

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

    /** 選び直さずに開ける最後の定跡で開く。無ければ見本で開く。 */
    function openInLast(options: OpenOptions) {
        const ready = books?.find(({ id, access }) => access === "ready" && id !== SAMPLE_ID);
        open(ready ? { kind: "recent", id: ready.id } : sampleSource(), options);
    }

    function openGiven(record: OpenOptions["given"]) {
        setGave(true);
        openInLast({ given: record });
    }

    const openCard = (name?: SampleOpening) =>
        open(sampleSource(), name ? { opening: name } : { view: sampleView(null) });

    async function chooseFile() {
        const picked = await pickBookFile();
        if (picked) open({ kind: "file", ...picked });
    }

    /** 許可を待っているか、開けなかった定跡で、開こうとしていた所。 */
    function waitingPlace(book: RecentBook): Pick<OpenOptions, "view" | "link"> {
        const place = asking?.id === book.id ? asking : isAt(failure?.source, book) && failure;
        return place ? { view: place.view, link: place.link } : {};
    }

    /** 開いたときに見える局面。 */
    function lastIn(book: RecentBook): RecentBook["last"] {
        const { view, link } = waitingPlace(book);
        if (view) return seenPlace(view);
        return book.last && { ...book.last, ply: link?.ply ?? book.last.ply };
    }

    async function openRecent(book: RecentBook, fromStart = false, choose = false) {
        await openIn(book, fromStart ? { fromStart } : waitingPlace(book), choose);
    }

    async function openIn({ id, access }: RecentBook, options: OpenOptions, choose = false) {
        if (access !== "choose" && !choose) return open({ kind: "recent", id }, options);
        const picked = await pickBookFile();
        if (picked) open({ kind: "recent", id, ...picked }, options);
    }

    async function store(book: RecentBook) {
        const picked = book.access === "choose" ? await pickBookFile() : undefined;
        if (picked !== null) await recent.store(book, picked);
    }

    async function remove({ book, of }: Removal) {
        setRemoval(null);
        const left = await (of === "stored" ? recent.removeStored(book) : recent.forget(book));
        if (left) return askRemoval({ book: left, of });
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

    const isAt = (source: BookSource | undefined, book: RecentBook) =>
        source?.kind === "recent" && source.id === book.id;

    /** 見本を開く進みか失敗を出す所。戦型の名前は、その札。 */
    function samplePlace(what: Opening | OpenFailure | null) {
        if (what?.source.kind !== "sample") return null;
        const { opening: name, view } = what;
        if ((what.given && gave) || view?.panel === "place") return "give";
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
                onSelect: () => book && void openRecent(book, false, true),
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

    /** 許可を待つ定跡を先頭に出し、開いたときの局面を添える。 */
    const listed = books
        ?.map((book) => ({ ...book, last: lastIn(book) }))
        .sort((a, b) => Number(b.id === asking?.id) - Number(a.id === asking?.id));
    // URL の定跡がすぐに開くとき、一覧を一瞬だけ見せない。
    const resuming = !pressed && opening !== null && opening.progress === null;

    const giveRow = (
        <GiveRow
            waiting={waitingAt(openingPlace === "give")}
            failure={refusal === null ? failureAt(failurePlace === "give") : { text: refusal }}
            onPlace={() => openInLast({ view: setPanel(sampleView(null), "place").view })}
        />
    );
    const fileLink = (
        <FileLink
            waiting={waitingAt(opening?.source.kind === "file")}
            failure={failureAt(failure?.source.kind === "file")}
            onChoose={() => void chooseFile()}
        />
    );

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
                <h1 ref={heading} tabIndex={-1} className={cn(PAGE_TITLE_CLASS, "max-md:sr-only")}>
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
                        {listed.length > 0 && (
                            <RecentBooks
                                books={listed}
                                handed={handed}
                                onOpenEarlier={(book, view) => void openIn(book, { view })}
                                item={(book) => ({
                                    opening: waitingAt(isAt(opening?.source, book)),
                                    work: works.get(book.id) ?? null,
                                    failure:
                                        (isAt(failure?.source, book) ? failureLine(book) : null) ??
                                        workFailure(book),
                                    asking: asking?.id === book.id,
                                    onOpen: (fromStart) => void openRecent(book, fromStart),
                                    onStore: () => void store(book),
                                    onSave: () => void recent.save(book),
                                    onRemoveStored: (trigger) => {
                                        returnFocus.current = trigger;
                                        askRemoval({ book, of: "stored" });
                                    },
                                    onForget: (trigger) => {
                                        returnFocus.current = trigger;
                                        askRemoval({ book, of: "row" });
                                    },
                                })}
                            />
                        )}
                        <div className={GRID_CLASS}>
                            {phone && <div className={GIVE_CLASS}>{giveRow}</div>}
                            <ul className="contents">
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
                            <div className={GIVE_CLASS}>
                                {!phone && giveRow}
                                {fileLink}
                            </div>
                        </div>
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
