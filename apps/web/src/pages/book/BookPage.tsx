import { type BookProgress, type BookSource, isBookError, type OpenBook } from "@shogi/book-client";
import type { BookHandoff } from "@shogi/ui";
import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { bookClient } from "./client";
import { abandonExport, confirmLeave } from "./export/leave";
import { handedRecord } from "./give/handoff";
import { receivedView, receiveRecord } from "./give/receive";
import type { GivenRecord } from "./give/record";
import { type AfterOpen, afterOpen } from "./open/afterOpen";
import type { OpenFailureCode } from "./open/failure";
import { OpenScreen } from "./open/OpenScreen";
import { isOutdated } from "./outdated";
import {
    isSampleOpening,
    SAMPLE_FILE_BYTES,
    SAMPLE_ID,
    type SampleOpening,
    sampleLine,
    sampleUrl,
    searchFor,
} from "./sample";
import { unsavedView } from "./unsaved";
import { type BookView, goTo, lastView, panelAfterReload, restoreView, startView } from "./view";
import { BookViewer } from "./viewer/BookViewer";

export interface OpenOptions {
    /** 見本の戦型。その局面から始める。 */
    opening?: SampleOpening;
    /** 最後に見ていた手順でなく、最初の局面から始める。 */
    fromStart?: boolean;
    /** この手順と局面から始める。 */
    view?: BookView;
    /** 開いた定跡で、渡された棋譜か画像を開く。 */
    given?: GivenRecord | File;
    /** いまの定跡に残したまま開く、足した手の数。 */
    left?: number;
}

/** 開き直すときも変わらない、開く所。 */
type OpenPlace = Pick<OpenOptions, "opening" | "given" | "view">;

export interface Opening extends OpenPlace {
    source: BookSource;
    progress: BookProgress | null;
}

export interface OpenFailure extends OpenPlace {
    source: BookSource;
    code: OpenFailureCode;
}

/** 開くには、ファイルを読む許可がもう一度要る定跡。許可は、押したときにしか尋ねられない。 */
export interface Asking extends OpenPlace {
    id: string;
}

interface Opened {
    book: OpenBook;
    view: BookView;
    after: AfterOpen;
    serial: number;
}

const routeApi = getRouteApi("/book");

/** 定跡ビューワー。開く前の画面と、開いた定跡の画面を切り替える。 */
export default function BookPage() {
    const client = bookClient();
    const search = routeApi.useSearch();
    const navigate = useNavigate();
    const { history } = useRouter();
    const [opened, setOpened] = useState<Opened | null>(null);
    const [opening, setOpening] = useState<Opening | null>(null);
    const [failure, setFailure] = useState<OpenFailure | null>(null);
    const [asking, setAsking] = useState<Asking | null>(null);
    /** URL の印の定跡がこの端末に無い、または渡された棋譜を開けない。 */
    const [trouble, setTrouble] = useState<"missing" | "unreadable" | null>(null);
    const running = useRef<AbortController>(undefined);
    const shown = useRef<Opened>(undefined);

    async function openAt(
        source: BookSource,
        { fromStart, left, ...place }: OpenOptions,
        signal: AbortSignal,
    ): Promise<Opened> {
        const { opening: name, view: kept, given } = place;
        const recent = await client.recent();
        const onProgress = ({ done, total }: BookProgress) => {
            if (signal.aborted) return;
            // サーバーが圧縮して送ると全体の量が届かず、受け取った量は展開した後の大きさになる。
            const whole = total || (source.kind === "sample" ? SAMPLE_FILE_BYTES : 0);
            const progress = { done: whole ? Math.min(done, whole) : done, total: whole };
            setOpening({ ...place, source, progress });
        };
        const book = await client.open(source, { signal, onProgress });
        try {
            const last = fromStart ? null : lastView(recent.find(({ id }) => id === book.id)?.last);
            const view =
                kept ??
                (name
                    ? startView(sampleLine(name), Infinity)
                    : (last ?? startView(await book.opening())));
            const image = given instanceof File ? given : null;
            const record =
                given && !(given instanceof File) ? await receiveRecord(book, given, signal) : null;
            signal.throwIfAborted();
            const current = shown.current;
            const serial = (current?.serial ?? 0) + 1;
            return {
                book,
                view: record ? receivedView(view, record) : view,
                after: afterOpen(
                    source,
                    recent,
                    book,
                    given ? { image, message: record?.message ?? null } : null,
                    current && left ? { from: current.book.id, moves: left } : null,
                ),
                serial,
            };
        } catch (error) {
            book.close();
            throw error;
        }
    }

    /** 開いている途中のものを止める。 */
    function stop() {
        if (!running.current) return;
        running.current.abort();
        running.current = undefined;
        setOpening(null);
    }

    /** 別のものを開き始めたら、前のは止める。 */
    async function open(source: BookSource, options: OpenOptions = {}, replace = false) {
        const current = shown.current?.book;
        if (current && !(await confirmLeave(current))) return;
        stop();
        const controller = new AbortController();
        const { signal } = controller;
        running.current = controller;
        const { opening: name, given, view: kept } = options;
        const what = { source, opening: name, given, view: kept };
        setFailure(null);
        setAsking(null);
        setTrouble(null);
        setOpening({ ...what, progress: null });
        try {
            const next = await openAt(source, options, signal);
            const previous = shown.current;
            shown.current = next;
            setOpened(next);
            const { book, view } = next;
            const { bookOrigin } = history.location.state;
            book.remember(view.line, view.ply);
            void navigate({
                to: "/book",
                search: searchFor(view, book.id),
                state: { book: { id: book.id, view }, bookOrigin },
                // 同じ定跡のファイルを選び直しただけなら、履歴は増やさない。
                replace: replace || previous?.book.id === book.id,
                ignoreBlocker: true,
            });
            if (previous) {
                abandonExport(previous.book);
                previous.book.close();
            }
        } catch (error) {
            const code = isBookError(error) ? error.code : "crashed";
            const outdated = code === "crashed" && (await isOutdated());
            if (signal.aborted) return;
            setFailure({ ...what, code: outdated ? "outdated" : code });
        }
        if (running.current === controller) stop();
    }

    /** 履歴に残っている、`id` の定跡で見ていた手順。 */
    function savedView(id: string) {
        const { state } = history.location;
        return state.book?.id === id ? (unsavedView(state) ?? restoreView(state.book.view)) : null;
    }

    /** 渡された棋譜を、最後に開いた定跡で開く。まだ無ければ見本で開く。 */
    async function openHanded(handoff: BookHandoff, isStale: () => boolean) {
        const given = handedRecord(handoff);
        if (!given) return setTrouble("unreadable");
        const last = (await client.recent()).at(0);
        if (isStale()) return;
        const source: BookSource =
            !last || last.id === SAMPLE_ID
                ? { kind: "sample", url: sampleUrl() }
                : { kind: "recent", id: last.id };
        if (last?.access === "choose") return setFailure({ source, given, code: "permission" });
        if (last?.access === "ask") return setAsking({ id: last.id, given });
        await open(source, { given }, true);
    }

    /** 読み込み直したとき、URL を直接開いたとき、別の定跡を見ていた所へ戻ったとき。 */
    const reopen = useEffectEvent(async (isStale: () => boolean) => {
        // 開いている途中に戻る・進むで移ったら、後から勝手に替わらないように止める。
        stop();
        setAsking(null);
        const id = search.book;
        const handoff = history.location.state.bookHandoff;
        if (!id && handoff) return openHanded(handoff, isStale);
        if (!id || id === shown.current?.book.id) return;
        const known = (await client.recent()).find((book) => book.id === id);
        if (isStale()) return;
        if (id !== SAMPLE_ID && !known) return setTrouble("missing");
        const saved = savedView(id);
        const linked = isSampleOpening(search.opening)
            ? startView(sampleLine(search.opening), Infinity)
            : lastView(known?.last);
        const from = saved ?? linked;
        const view = from
            ? {
                  ...goTo(from, (saved ? null : search.ply) ?? from.ply, from.line.moves).view,
                  panel: panelAfterReload(saved?.panel ?? search.view),
              }
            : undefined;
        if (id !== SAMPLE_ID && known?.access === "ask") return setAsking({ id, view });
        const source: BookSource =
            id === SAMPLE_ID ? { kind: "sample", url: sampleUrl() } : { kind: "recent", id };
        if (id !== SAMPLE_ID && known?.access === "choose") {
            return setFailure({ source, view, code: "permission" });
        }
        await open(source, { view }, true);
    });
    useEffect(() => {
        let stale = false;
        void reopen(() => stale);
        return () => {
            stale = true;
        };
    }, [search.book]);
    const showing = opened !== null && search.book === opened.book.id;
    useEffect(() => opened?.book.setShown(showing), [opened, showing]);
    useEffect(
        () => () => {
            running.current?.abort();
            if (shown.current) abandonExport(shown.current.book);
            shown.current?.book.close();
            shown.current = undefined;
        },
        [],
    );

    if (showing) {
        return (
            <BookViewer
                key={opened.serial}
                client={client}
                book={opened.book}
                after={opened.after}
                // 開く前の画面から進むで戻ってきたときは、離れたときの手順から続ける。
                initial={savedView(opened.book.id) ?? opened.view}
                openFailure={failure}
                onOpen={open}
                onClose={(next) => {
                    const { bookOrigin } = history.location.state;
                    const search = next ? { book: next } : {};
                    void navigate({ to: "/book", search, state: { bookOrigin } });
                }}
            />
        );
    }
    return (
        <OpenScreen
            client={client}
            opening={opening}
            failure={failure}
            asking={asking}
            trouble={trouble}
            onOpen={(source, options) => {
                // 開けなかった履歴を残すと、戻ったときに開き直して、元の画面へ戻れない。
                const retried = source.kind === "recent" && source.id === search.book;
                const handed = history.location.state.bookHandoff !== undefined;
                void open(source, options, retried || handed);
            }}
        />
    );
}
