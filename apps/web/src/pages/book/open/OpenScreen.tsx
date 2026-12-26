import type { BookClient, BookSource, RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactElement, useRef, useState } from "react";
import { HeaderNav } from "../../../components/HeaderNav";
import { PageContainer } from "../../../components/PageContainer";
import { PageHeader } from "../../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../../components/PageHeading";
import { LoadingIndicator } from "../../../components/PageLoading";
import type { OpenFailure, Opening, OpenOptions } from "../BookPage";
import { GiveProvider } from "../give/GiveProvider";
import { SAMPLE_ID, sampleUrl } from "../sample";
import { ForgetDialog } from "./ForgetDialog";
import { openFailure } from "./failure";
import { pickBookFile } from "./pickFile";
import { RecentBooks, type RowFailure } from "./RecentBooks";
import { SampleBook } from "./SampleBook";
import { useRecentBooks } from "./useRecentBooks";
import { FailureLine, Waiting } from "./Waiting";

interface OpenScreenProps {
    client: BookClient;
    /** 開いている途中の定跡。 */
    opening: Opening | null;
    failure: OpenFailure | null;
    /** URL の印の定跡が、この端末に無い。 */
    missing: boolean;
    onOpen: (source: BookSource, options?: OpenOptions) => void;
}

/** 定跡を開く前の画面。 */
export function OpenScreen({
    client,
    opening,
    failure,
    missing,
    onOpen,
}: OpenScreenProps): ReactElement {
    // 開けなかった定跡は、選び直さないと開けなくなっていることがある。
    const recent = useRecentBooks(client, failure);
    const { books, storing, storeFailure } = recent;
    const [forgetting, setForgetting] = useState<RecentBook | null>(null);
    const [pressed, setPressed] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const returnFocus = useRef<HTMLElement | null>(null);

    function open(source: BookSource, options?: OpenOptions) {
        setPressed(true);
        setRefusal(null);
        onOpen(source, options);
    }

    /** 渡された棋譜や画像を、選び直さずに開ける最後の定跡で開く。無ければ見本で開く。 */
    function openGiven(given: OpenOptions["given"]) {
        const ready = books?.find(({ id, access }) => access === "ready" && id !== SAMPLE_ID);
        const source: BookSource = ready
            ? { kind: "recent", id: ready.id }
            : { kind: "sample", url: sampleUrl() };
        open(source, { given });
    }

    async function chooseFile() {
        const picked = await pickBookFile();
        if (picked) open({ kind: "file", ...picked });
    }

    async function openRecent({ id, access }: RecentBook, options: OpenOptions, choose = false) {
        if (access !== "choose" && !choose) return open({ kind: "recent", id }, options);
        const picked = await pickBookFile();
        if (picked) open({ kind: "recent", id, file: picked.file }, options);
    }

    async function store(book: RecentBook) {
        if (book.access !== "choose") return recent.store(book);
        const picked = await pickBookFile();
        if (picked) await recent.store(book, picked.file);
    }

    function forget({ id }: RecentBook) {
        setForgetting(null);
        // 行ごと消えるボタンに、フォーカスを残さない。
        returnFocus.current = heading.current;
        heading.current?.focus();
        void recent.forget(id);
    }

    /** どの行のものか。一覧にまだ無い見本は、見本の欄に出す。 */
    const sample = books?.find(({ id }) => id === SAMPLE_ID);
    const isAt = (source: BookSource | undefined, book: RecentBook) =>
        source?.kind === "recent" && source.id === book.id;
    const isSample = (source: BookSource | undefined) => source?.kind === "sample";

    function failureLine(book?: RecentBook): RowFailure | null {
        if (!failure) return null;
        const { source, opening: name, given, code } = failure;
        const { text, recovery } = openFailure(code, source.kind);
        const actions = {
            retry: {
                label: t("bookPage.open.retry"),
                onSelect: () => open(source, { opening: name, given }),
            },
            chooseOther: {
                label: t("bookPage.open.chooseOther"),
                onSelect: () => void chooseFile(),
            },
            chooseAgain: {
                label: t("bookPage.open.chooseAgain"),
                onSelect: () => book && void openRecent(book, { given }, true),
            },
        };
        return { text, action: actions[recovery] };
    }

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
            }}
            surface="none"
        >
            <PageHeader
                items={[{ label: t("seo.siteName"), to: "/" }, { label: t("bookPage.open.title") }]}
                right={<HeaderNav />}
            />
            <PageContainer className="gap-8">
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                        <h1 ref={heading} tabIndex={-1} className={PAGE_TITLE_CLASS}>
                            {t("bookPage.open.title")}
                        </h1>
                        <span className="relative">
                            <Button data-usage-action="book.open" onClick={() => void chooseFile()}>
                                {t("bookPage.open.chooseFile")}
                            </Button>
                            {opening?.source.kind === "file" && (
                                <Waiting progress={opening.progress} />
                            )}
                        </span>
                    </div>
                    <p className="text-right text-xs text-wafuu-sumi-light">
                        {t("bookPage.open.fileNote")}
                    </p>
                    {(refusal || missing) && (
                        <p role="alert" className="text-sm text-destructive">
                            {refusal ?? t("bookPage.open.missing")}
                        </p>
                    )}
                    {fileFailure && <FailureLine {...fileFailure} />}
                </div>
                {books === null || resuming ? (
                    <LoadingIndicator />
                ) : (
                    <>
                        {books.length > 0 && (
                            <RecentBooks
                                books={books}
                                row={(book) => ({
                                    waiting: isAt(opening?.source, book)
                                        ? opening
                                        : storing?.id === book.id
                                          ? storing
                                          : null,
                                    failure:
                                        (isAt(failure?.source, book) ? failureLine(book) : null) ??
                                        (storeFailure?.id === book.id
                                            ? {
                                                  text: storeFailure.text,
                                                  action: {
                                                      label: t("bookPage.open.retry"),
                                                      onSelect: () => void store(book),
                                                  },
                                              }
                                            : null),
                                    onOpen: (fromStart) => void openRecent(book, { fromStart }),
                                    onStore: () => void store(book),
                                    onRemoveStored: () => void recent.removeStored(book.id),
                                    onForget: (trigger) => {
                                        if (book.addedMoves === 0) return forget(book);
                                        returnFocus.current = trigger;
                                        setForgetting(book);
                                    },
                                })}
                            />
                        )}
                        <SampleBook
                            downloaded={sample?.stored ?? false}
                            waiting={opening && isSample(opening.source) ? opening : null}
                            failure={isSample(failure?.source) ? failureLine() : null}
                            onOpen={(name) =>
                                open({ kind: "sample", url: sampleUrl() }, { opening: name })
                            }
                        />
                    </>
                )}
            </PageContainer>
            <ForgetDialog
                book={forgetting}
                onForget={forget}
                onCancel={() => setForgetting(null)}
                returnFocus={() => returnFocus.current}
            />
        </GiveProvider>
    );
}
