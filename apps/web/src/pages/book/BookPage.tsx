import {
    type BookClient,
    type BookLine,
    type BookProgress,
    type BookSource,
    isBookError,
    type OpenBook,
    type RecentBook,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import type { BookHandoff } from "@shogi/ui";
import { getRouteApi, trimPathRight, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { parseSearch } from "../../router-search";
import { bookClient } from "./client";
import { abandonExport, agreedOn, confirmLeave } from "./export/leave";
import { handedRecord } from "./give/handoff";
import { receivedView, receiveRecord } from "./give/receive";
import type { GivenRecord } from "./give/record";
import { linkedView, rememberPlace, searchFor, seenView } from "./link";
import { type AfterOpen, afterOpen } from "./open/afterOpen";
import type { OpenFailureCode } from "./open/failure";
import { OpenScreen } from "./open/OpenScreen";
import { isOutdated } from "./outdated";
import { boardOf } from "./place/placement";
import { carryOver, placeAgain } from "./place/usePlacing";
import {
    hirateLine,
    isUnseenSample,
    SAMPLE_FILE_BYTES,
    SAMPLE_ID,
    type SampleOpening,
    sampleUrl,
    sampleView,
} from "./sample";
import type { BookSearch } from "./search";
import { unsavedView } from "./unsaved";
import {
    type BookView,
    fromEntrance,
    isBrowsing,
    lineEnd,
    newMark,
    openImage,
    panelAfterReload,
    restoreView,
    startView,
} from "./view";
import { BookViewer, type ViewerWork } from "./viewer/BookViewer";

export interface OpenOptions {
    /** 見本の戦型。その局面から始める。 */
    opening?: SampleOpening;
    /** 最後に見ていた手順でなく、最初の局面から始める。 */
    fromStart?: boolean;
    /** この手順と局面から始める。 */
    view?: BookView;
    /** 履歴で戻ってきた。離れただけの定跡なら、`view` で閉じてある欄も、開いたまま戻す。 */
    returns?: boolean;
    /** 開いた URL。見本の局面が書いてあれば、そこから始める。 */
    link?: BookSearch;
    /** 開いた定跡で、渡された棋譜か画像を開く。 */
    given?: GivenRecord | File;
    /** この画面で書き出したか切り出したファイル。 */
    made?: boolean;
    /** いまの画面から引き継ぐもの。開き直す間も盤は動かせるので、開き終えてから取り出す。 */
    carry?: () => ViewerWork & { view: BookView };
}

/** 開き直すときも変わらない、開く所。 */
type OpenPlace = Pick<OpenOptions, "opening" | "given" | "view" | "returns" | "link" | "fromStart">;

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
    /** 開き直す前の画面か、開く前の画面へ離れたときの画面から、引き継ぐもの。 */
    work?: ViewerWork;
    book: OpenBook;
    view: BookView;
    after: AfterOpen;
    serial: number;
}

/** 離れた定跡ごとの、その画面から引き継ぐもの。/book の外の画面へ移っても残す。 */
const leftWorks = new WeakMap<BookClient, ReadonlyMap<string, ViewerWork>>();

const routeApi = getRouteApi("/book");

/** 手順か手数の書かれたリンク。定跡だけのリンクでは、最後に見ていた所から続ける。 */
const pointsAt = ({ opening, start, moves, ply }: BookSearch) =>
    [opening, start, moves, ply].some((written) => written !== undefined);

/** 初めの手順の終わりの、定跡が分かれる局面から始める。 */
const fromBranch = (line: BookLine) => startView(line, lineEnd(line));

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
    /** URL の印の定跡か棋譜がこの端末に無い、または渡された棋譜を開けない。 */
    const [trouble, setTrouble] = useState<"missing" | "forgotten" | "unreadable" | null>(null);
    /** 着いた所で何を出すかを、まだ決めていない。 */
    const [isArriving, setIsArriving] = useState(true);
    const running = useRef<AbortController>(undefined);
    /** 履歴から開き直すか、選んで開くたびに進める番号。先に始めた開き直しが、後から割り込まないようにする。 */
    const turn = useRef(0);
    /** 利用者が開くものを選ぶたびに進める番号。離れてよいかを尋ねている間に選び直したら、後の方を開く。 */
    const choice = useRef(0);
    const shown = useRef<Opened>(undefined);

    async function openAt(
        source: BookSource,
        { fromStart, made, ...place }: Omit<OpenOptions, "carry">,
        signal: AbortSignal,
    ): Promise<Opened> {
        const { opening: name, view: kept, link, given } = place;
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
            const pointed = link && source.kind === "sample" && pointsAt(link);
            const linked = pointed && !kept ? await linkedView(book, link, signal) : null;
            const last = fromStart ? null : recent.find(({ id }) => id === book.id)?.last;
            const first = async () =>
                linked?.view ??
                (name && sampleView(name)) ??
                (last && seenView(last, book.id)) ??
                fromBranch(await book.opening());
            const image =
                given instanceof File ? { id: newMark(), file: given, unread: true } : null;
            const seen = async () =>
                kept ?? { ...(await first()), panel: panelAfterReload(link?.view) };
            // 画像の後ろに、前に見ていた手順を置かない。画像の局面が、その続きに見える。
            const base = image ? openImage(startView(hirateLine()), image.id).view : await seen();
            // 渡された棋譜は、前に見ていた盤の向きに合わせない。
            const view = given ? { ...base, flipped: false } : base;
            const record =
                given && !(given instanceof File) ? await receiveRecord(book, given, signal) : null;
            signal.throwIfAborted();
            const readUntil = linked?.readUntil ?? null;
            const message =
                readUntil === null ? null : t("bookPage.open.brokenLink", { n: readUntil });
            const serial = (shown.current?.serial ?? 0) + 1;
            return {
                book,
                view: record ? receivedView(view, record) : view,
                after: afterOpen(source, recent, book, {
                    given: image || message ? { image, message } : null,
                    made,
                }),
                serial,
            };
        } catch (error) {
            book.close();
            throw error;
        }
    }

    /** 定跡 `id` の画面を前に離れていたら、そこから引き継ぐもの。いま見ている定跡には、離れたときの古いものを出さない。 */
    function leftWork(id: string) {
        const isShown = showing && shown.current?.book.id === id;
        return isShown ? undefined : leftWorks.get(client)?.get(id);
    }

    /**
     * いまの画面から引き継がずに開いたもの。離れた定跡へ戻ったなら、離れたときのまま出す。入口から同じ定跡を開いたときは、
     * 並べかけの盤と画像だけを残す。
     */
    function opensAnew(found: Opened, returns = false): Opened {
        const { id } = found.book;
        const left = leftWork(id);
        // 渡した見方では、画像と駒を並べる欄を閉じてある。離れたときの欄は、履歴に残っている。
        const at = returns ? savedView(id) : null;
        if (at && left) {
            return { ...found, view: at, work: { ...left, boards: carryOver(left.boards) } };
        }
        const kept = at ?? found.view;
        // 選び直したファイルが別の定跡なら、前の定跡で開いていた欄は開かない。
        const panel = returns ? panelAfterReload(at?.panel) : kept.panel;
        const view = fromEntrance({ ...kept, panel });
        if (!left) return { ...found, view };
        const places = view.panel === "place";
        const boards = places ? placeAgain(left.boards) : carryOver(left.boards);
        const image = found.after.given?.image ?? left.image;
        // 並べかけの盤の続きから始めるなら、並べていたときの向きで出す。
        const { flipped } = places && boardOf(boards.now).some(Boolean) ? left : view;
        return {
            ...found,
            view: { ...view, flipped },
            work: { ...left, boards, image, similar: null },
        };
    }

    /** 開いている途中のものを止める。 */
    function abort() {
        running.current?.abort();
        running.current = undefined;
    }

    /** 開いている途中のものを止め、その表示も消す。 */
    function stop() {
        abort();
        setOpening(null);
    }

    /** 前に開こうとしたものの表示を消す。 */
    function clear() {
        stop();
        setFailure(null);
        setTrouble(null);
        setIsArriving(false);
    }

    /** アプリの別の画面へ移ったかを、後で見分けるもの。移った先を読み込む間は、この画面が残る。 */
    function watchAway() {
        const path = () => trimPathRight(history.location.pathname);
        const from = path();
        return () => path() !== from;
    }

    /** 別のものを開き始めたら、前のは止める。 */
    async function open(
        source: BookSource,
        { carry, ...options }: OpenOptions = {},
        replace = false,
    ) {
        const current = shown.current?.book;
        const chosen = choice.current;
        const started = turn.current;
        const isAway = watchAway();
        const agreed = current ? await confirmLeave(current, showing ? [] : agreedOn(current)) : [];
        // 尋ねている間に別の所へ移ったら、着いた所を替えない。欄を閉じて履歴が戻っただけなら、続ける。
        if (!agreed || choice.current !== chosen || turn.current !== started || isAway()) return;
        turn.current += 1;
        clear();
        const controller = new AbortController();
        const { signal } = controller;
        running.current = controller;
        const { opening: name, given, view: kept, returns, link, fromStart } = options;
        const what = { source, opening: name, given, view: kept, returns, link, fromStart };
        setOpening({ ...what, progress: null });
        try {
            const found = await openAt(source, options, signal);
            const previous = shown.current;
            const isLeaving = !previous || (await confirmLeave(previous.book, agreed)) !== null;
            if (!isLeaving || signal.aborted || isAway()) {
                found.book.close();
                if (running.current === controller) stop();
                return;
            }
            const work = carry?.();
            const next = work ? { ...found, work, view: work.view } : opensAnew(found, returns);
            shown.current = next;
            setOpened(next);
            const { book, view } = next;
            const { bookOrigin, book: at } = history.location.state;
            // 開いたまま同じ定跡のファイルを選び直しただけなら、履歴は増やさない。
            const stays = showing && previous?.book.id === book.id;
            // 欄を閉じたときに、その欄を開いて積んだ履歴を戻せるようにする。
            const opensPanel = at?.id === book.id && at.opensPanel && !isBrowsing(view);
            rememberPlace(book, view);
            void navigate({
                to: "/book",
                search: searchFor(view, book.id),
                state: {
                    book: { id: book.id, view, ...(opensPanel && { opensPanel }) },
                    bookOrigin,
                },
                replace: replace || stays,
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
            // ほかの定跡を開けなくても、許可を待つ札は、開こうとしていた所のまま残す。
            const isOwn = (id: string) => source.kind === "recent" && source.id === id;
            setAsking((now) => (now && isOwn(now.id) ? null : now));
        }
        if (running.current === controller) stop();
    }

    /** 利用者が選んだものを開く。 */
    function choose(...args: Parameters<typeof open>) {
        choice.current += 1;
        return open(...args);
    }

    /** 履歴に残っている、`id` の定跡で見ていた手順。 */
    function savedView(id: string) {
        const { state } = history.location;
        return state.book?.id === id ? (unsavedView(state) ?? restoreView(state.book.view)) : null;
    }

    /** URL の印が指す、前に渡された棋譜か局面。 */
    function givenView(known: RecentBook | undefined) {
        if (!search.given || !known) return null;
        const places = [known.last, ...known.earlier];
        const place = places.find((at) => at?.id === search.given);
        return place ? seenView(place, known.id) : null;
    }

    /** 渡された棋譜を、最後に開いた定跡で開く。まだ無ければ見本で開く。 */
    async function openHanded(handoff: BookHandoff, last: RecentBook | undefined) {
        const given = handedRecord(handoff);
        if (!given) return setTrouble("unreadable");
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
        abort();
        const id = search.book;
        const placeOf = (at: BookView): OpenPlace => ({
            view: { ...at, panel: panelAfterReload(at.panel) },
            returns: true,
        });
        const here = id ? savedView(id) : null;
        // 読み終える前に札を押しても、書いてある所が開くようにする。
        if (id && here) setAsking((now) => (now?.id === id ? { id, ...placeOf(here) } : now));
        const isShown = id !== undefined && id === shown.current?.book.id;
        const handoff = id ? undefined : history.location.state.bookHandoff;
        const recent = handoff || (id && !isShown) ? await client.recent() : [];
        if (isStale()) return;
        // 読み終えるまでは前の表示を残す。先に消すと、一覧や札の並びが一瞬だけ替わる。
        clear();
        setAsking(null);
        if (handoff)
            return openHanded(
                handoff,
                recent.find((book) => !isUnseenSample(book)),
            );
        if (!id || isShown) return;
        const known = recent.find((book) => book.id === id);
        if (id !== SAMPLE_ID && !known) return setTrouble("missing");
        const saved = savedView(id) ?? givenView(known);
        if (search.given && !saved) return setTrouble("forgotten");
        const place = saved ? placeOf(saved) : { link: search };
        if (id !== SAMPLE_ID && known?.access === "ask") return setAsking({ id, ...place });
        const source: BookSource =
            id === SAMPLE_ID ? { kind: "sample", url: sampleUrl() } : { kind: "recent", id };
        if (id !== SAMPLE_ID && known?.access === "choose") {
            return setFailure({ source, ...place, code: "permission" });
        }
        await open(source, place, true);
    });
    /** URL の定跡は替わらないまま、入口か、まだ開いていない定跡の、別の所へ移ったか。 */
    const isWaiting = useEffectEvent((searched: string) => {
        const { book: id } = parseSearch(searched);
        return id === search.book && (id === undefined || id !== shown.current?.book.id);
    });
    /** 別の画面へ移ったら、まだ何も開いていない画面では、開いている途中のものを止める。表示は、移り終えるまで替えない。 */
    const leave = useEffectEvent(() => {
        if (!showing) abort();
    });
    useEffect(() => {
        let index = history.location.state.__TSR_index;
        const start = () => {
            turn.current += 1;
            const started = turn.current;
            const isAway = watchAway();
            void reopen(() => turn.current !== started || isAway());
        };
        start();
        const isAway = watchAway();
        const unsubscribe = history.subscribe(({ location: { state, search: searched } }) => {
            const moved = state.__TSR_index !== index;
            index = state.__TSR_index;
            if (!moved) return;
            if (isAway()) leave();
            else if (isWaiting(searched)) start();
        });
        return () => {
            turn.current += 1;
            unsubscribe();
        };
    }, [search.book, history]);
    const showing = opened !== null && search.book === opened.book.id;
    if (showing && !isArriving) setIsArriving(true);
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
                work={opened.work}
                opening={opening}
                openFailure={failure}
                onOpen={choose}
                onClose={() => {
                    const { bookOrigin } = history.location.state;
                    void navigate({ to: "/book", search: {}, state: { bookOrigin } });
                }}
                onLeave={(work) => {
                    leftWorks.set(client, new Map(leftWorks.get(client)).set(opened.book.id, work));
                    setOpened((now) => (now?.serial === opened.serial ? { ...now, work } : now));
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
            isArriving={isArriving}
            trouble={trouble}
            onOpen={(source, options) => {
                // 開けなかった履歴を残すと、戻ったときに開き直して、元の画面へ戻れない。
                const retried = source.kind === "recent" && source.id === search.book;
                const handed = history.location.state.bookHandoff !== undefined;
                void choose(source, options, retried || handed);
            }}
        />
    );
}
