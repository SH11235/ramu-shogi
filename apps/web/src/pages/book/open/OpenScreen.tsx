import type { BookClient, BookSource, RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useIsMobile } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactElement, useRef, useState } from "react";
import { HeaderNav } from "../../../components/HeaderNav";
import { PageContainer } from "../../../components/PageContainer";
import { PageHeader } from "../../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../../components/PageHeading";
import { LoadingIndicator } from "../../../components/PageLoading";
import type { Asking, OpenFailure, Opening, OpenOptions } from "../BookPage";
import { GiveProvider } from "../give/GiveProvider";
import { SAMPLE_ID, sampleUrl } from "../sample";
import { openFailure } from "./failure";
import { GiveRow } from "./GiveRow";
import { pickBookFile } from "./pickFile";
import { RecentBooks, type RowFailure } from "./RecentBooks";
import { isLasting, type Removal, RemoveDialog } from "./RemoveDialog";
import { SampleBook } from "./SampleBook";
import { useRecentBooks } from "./useRecentBooks";
import { FailureLine, Waiting } from "./Waiting";

interface OpenScreenProps {
    client: BookClient;
    /** 開いている途中の定跡。 */
    opening: Opening | null;
    failure: OpenFailure | null;
    /** 開くのに、ファイルを読む許可が要る定跡。 */
    asking: Asking | null;
    /** URL の印の定跡がこの端末に無い、または渡された棋譜を開けない。 */
    trouble: "missing" | "unreadable" | null;
    onOpen: (source: BookSource, options?: OpenOptions) => void;
}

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
    const { books, work } = recent;
    const phone = useIsMobile();
    const [removal, setRemoval] = useState<Removal | null>(null);
    const [pressed, setPressed] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    const alert =
        refusal ??
        (trouble === "missing"
            ? t("bookPage.open.missing")
            : trouble && t("bookPage.give.unreadable"));
    /** 渡されて、まだ開けていない棋譜か画像。どの定跡を選んでも、それで開く。 */
    const given = opening?.given ?? failure?.given ?? asking?.given;
    const handed: RecentBook["last"] =
        given && !(given instanceof File) && given.ply !== undefined
            ? { line: given.line, ply: given.ply }
            : null;
    const heading = useRef<HTMLHeadingElement>(null);
    const returnFocus = useRef<HTMLElement | null>(null);

    function open(source: BookSource, options?: OpenOptions) {
        setPressed(true);
        setRefusal(null);
        const elsewhere = options?.given || options?.fromStart || options?.opening;
        onOpen(source, given && !elsewhere ? { ...options, given } : options);
    }

    /** 渡された棋譜や画像を、選び直さずに開ける最後の定跡で開く。無ければ見本で開く。 */
    function openGiven(record: OpenOptions["given"]) {
        const ready = books?.find(({ id, access }) => access === "ready" && id !== SAMPLE_ID);
        const source: BookSource = ready
            ? { kind: "recent", id: ready.id }
            : { kind: "sample", url: sampleUrl() };
        open(source, { given: record });
    }

    async function chooseFile() {
        const picked = await pickBookFile();
        if (picked) open({ kind: "file", ...picked });
    }

    /** 許可を待っているか、開けなかった定跡で、開こうとしていた手順。 */
    function waitingView(book: RecentBook) {
        if (asking?.id === book.id) return asking.view;
        return isAt(failure?.source, book) ? failure?.view : undefined;
    }

    async function openRecent(book: RecentBook, fromStart = false, choose = false) {
        const { id, access } = book;
        const options = fromStart ? { fromStart } : { view: waitingView(book) };
        if (access !== "choose" && !choose) return open({ kind: "recent", id }, options);
        const picked = await pickBookFile();
        if (picked) open({ kind: "recent", id, ...picked }, options);
    }

    async function store(book: RecentBook) {
        if (book.access !== "choose") return recent.store(book);
        const picked = await pickBookFile();
        if (picked) await recent.store(book, picked);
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

    function workFailure(book: RecentBook): RowFailure | null {
        if (work?.id !== book.id || work.state !== "failed") return null;
        const retry = work.of === "store" ? store : recent.save;
        const action = { label: t("bookPage.open.retry"), onSelect: () => void retry(book) };
        return { text: work.text, action };
    }

    /** どの行のものか。一覧にまだ無い見本は、見本の欄に出す。 */
    const sample = books?.find(({ id }) => id === SAMPLE_ID);
    const isAt = (source: BookSource | undefined, book: RecentBook) =>
        source?.kind === "recent" && source.id === book.id;
    const isSample = (source: BookSource | undefined) => source?.kind === "sample";

    function failureLine(book?: RecentBook): RowFailure | null {
        if (!failure) return null;
        const { source, opening: name, view, code } = failure;
        const { text, recovery } = openFailure(code, source.kind);
        const actions = {
            retry: {
                label: t("bookPage.open.retry"),
                onSelect: () => open(source, { opening: name, view }),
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

    /** 許可を待つ定跡を先頭に出し、開いたときの局面を添える。 */
    const listed = books
        ?.map((book) => {
            const view = waitingView(book);
            return view ? { ...book, last: { line: view.line, ply: view.ply } } : book;
        })
        .sort((a, b) => Number(b.id === asking?.id) - Number(a.id === asking?.id));
    const fileFailure = failure?.source.kind === "file" ? failureLine() : null;
    // URL の定跡がすぐに開くとき、一覧を一瞬だけ見せない。
    const resuming = !pressed && opening !== null && opening.progress === null;

    return (
        <GiveProvider
            target={{
                openRecord: openGiven,
                openImage: openGiven,
                openBook: open,
                refuse: setRefusal,
                isOpen: () => false,
            }}
            surface={phone ? "sheet" : "popover"}
        >
            <PageHeader
                items={[{ label: t("seo.siteName"), to: "/" }, { label: t("bookPage.open.title") }]}
                right={<HeaderNav />}
            />
            <PageContainer className="gap-8">
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h1 ref={heading} tabIndex={-1} className={PAGE_TITLE_CLASS}>
                            {t("bookPage.open.title")}
                        </h1>
                        <span className="relative">
                            <Button
                                variant={asking ? "outline" : "default"}
                                data-usage-action="book.open"
                                onClick={() => void chooseFile()}
                            >
                                {t("bookPage.open.chooseFile")}
                            </Button>
                            {opening?.source.kind === "file" && (
                                <Waiting progress={opening.progress} />
                            )}
                        </span>
                    </div>
                    <div className="flex flex-col gap-2 md:flex-row-reverse md:justify-between">
                        <p className="text-right text-xs text-wafuu-sumi-light">
                            {t("bookPage.open.fileNote")}
                        </p>
                        <GiveRow />
                    </div>
                    {alert && (
                        <p role="alert" className="text-sm text-destructive">
                            {alert}
                        </p>
                    )}
                    {fileFailure && <FailureLine {...fileFailure} />}
                </div>
                {!listed || resuming ? (
                    <LoadingIndicator />
                ) : (
                    <>
                        {listed.length > 0 && (
                            <RecentBooks
                                books={listed}
                                handed={handed}
                                row={(book) => ({
                                    waiting: isAt(opening?.source, book)
                                        ? opening
                                        : work?.id === book.id && work.state === "running"
                                          ? work
                                          : null,
                                    saved:
                                        work?.id === book.id && work.state === "done"
                                            ? work.text
                                            : null,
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
                        <SampleBook
                            downloaded={sample?.stored ?? false}
                            handed={handed}
                            waiting={opening && isSample(opening.source) ? opening : null}
                            failure={isSample(failure?.source) ? failureLine() : null}
                            onOpen={(name) =>
                                open({ kind: "sample", url: sampleUrl() }, { opening: name })
                            }
                        />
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
