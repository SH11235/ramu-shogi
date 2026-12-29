import type { PositionState } from "@shogi/app-core";
import type {
    BookClient,
    BookErrorCode,
    BookLine,
    BookMove,
    BookProgress,
    BookSource,
    BookState,
    OpenBook,
    SimilarPosition,
} from "@shogi/book-client";
import type { ShogiBoardProps } from "@shogi/ui/components/shogi-board";
import { createContext, type Dispatch, type ReactNode, type SetStateAction, use } from "react";
import type { RecordOutcome } from "../give/useConclusion";
import type { ImageReview } from "../image/reading";
import type { BookLayout } from "../layout";
import type { AfterOpen } from "../open/afterOpen";
import type { Placing } from "../place/placement";
import type { BookPanel } from "../search";
import type { BookView, LineOrigin, OpenLineOptions } from "../view";

export interface ViewerPosition {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
    /** 手数を含まない SFEN。 */
    sfen: string;
    position: PositionState;
    /** 定跡に載っているか。届くまでは null。 */
    known: boolean | null;
    moves: BookMove[];
    /** 通った手か。1 位の手で延ばした先は false。 */
    passed: boolean;
}

/** 局面 `at` の、似た局面の探しについて頼まれたこと。別の局面へ移ると消える。 */
export interface SimilarRequest {
    at: string;
    /** 探すように頼まれた。 */
    asked: boolean;
    /** やめるように頼まれた。もう一度頼まれるまで始めない。 */
    stopped: boolean;
}

export interface Notice {
    message: string;
    /** 押すと知らせを閉じて行う操作 (`元に戻す` など)。 */
    action?: { label: string; onSelect: () => void };
    /** 時間で消さず、押すか × で閉じるまで出す。 */
    persistent?: boolean;
    /** この欄を開いたら、用が済むのでしまう。 */
    until?: BookPanel;
}

/** 盤の代わりに出す盤。出ている間は、手送りと、いまの盤で指すことができない。 */
export interface BoardOverride {
    position: PositionState;
    /** 省くと、いまの盤の向き。 */
    flipped?: boolean;
    /** 盤そのものを出さず、その場所の要素をここへ渡す。 */
    slot?: (element: HTMLElement | null) => void;
    /** 枠を付ける升。 */
    squares?: readonly string[];
    selectedSquare?: string | null;
    /** 読み取っている間、盤を薄くする。 */
    dimmed?: boolean;
    /** 盤の上に重ねて出すもの。 */
    overlay?: ReactNode;
    onSquare?: (square: string) => void;
    /** 盤の駒を引き始める。 */
    onPiecePointerDown?: ShogiBoardProps["onPiecePointerDown"];
    /** Esc で、選んだ駒を放す。 */
    onCancel?: () => void;
}

export interface BookViewer {
    client: BookClient;
    book: OpenBook;
    /** 定跡を開いた後に知らせること。 */
    after: AfterOpen;
    state: BookState;
    view: BookView;
    /** 開く前の画面から画像か駒を並べる欄へ直に来て、まだ局面を開いていない。 */
    entering: boolean;
    layout: BookLayout;
    /** 延ばした先も含む手順の各局面。 */
    line: readonly ViewerPosition[];
    /** 似た局面を探した元の局面までの手順。似た局面から来た手順でなければ空。 */
    origin: readonly ViewerPosition[];
    /** 指せない手があった手数。そこより先は出していない。 */
    brokenAt: number | null;
    current: ViewerPosition;
    /** いまの局面の候補手が、まだ届いていない。 */
    loading: boolean;
    /** 手順の全部と、延ばした先まで届いた。 */
    settled: boolean;
    /** 開いた棋譜の結論。棋譜を開いていなければ null。 */
    record: RecordOutcome | null;
    /** 確かめる画像。直した分も、欄を閉じても、この定跡を開いている間は残す。 */
    image: ImageReview | null;
    /** 並べている盤と、見つかった局面。欄を閉じても、この定跡を開いている間は残す。 */
    placing: Placing;
    similar: SimilarRequest | null;
    /** 戻ると着く、いまの局面を見つけた欄。ほかの所へ戻るなら null。 */
    returnsTo: "image" | "place" | null;
    /** いま評価値の替わった手 (`moveKey`)。少しの間だけ入れる。 */
    changed: ReadonlySet<string>;
    /** 定跡を読めなくなった理由。盤と手順は残す。 */
    failure: BookErrorCode | null;
    /** 開き直しているか、続けて別の定跡を開いている。 */
    opening: { progress: BookProgress | null } | null;
    actions: {
        goTo(ply: number): void;
        /**
         * `at` を省くと、いまの局面から。`then` は、続けて指す手。`rest` は、前に通ったことのある、その先の手。
         */
        choose(usi: string, at?: number, then?: readonly string[], rest?: readonly string[]): void;
        open(line: BookLine, from: LineOrigin, options?: OpenLineOptions): void;
        openSimilar(found: SimilarPosition[], index: number): void;
        /** 開いた手順から分かれる前の局面か、続きを押して進む前の手数か、これを開く前の画面へ。 */
        goBack(): void;
        /** 似た局面を探した元の手順の、手数 `ply` の局面へ。 */
        backToOrigin(ply: number): void;
        setPanel(panel: BookPanel): void;
        /** 欄を閉じて、欄を開いた所へ戻る。 */
        closePanel(): void;
        /** 画像の確認を開く。 */
        openImage(image: File): void;
        flip(): void;
        notify(notice: Notice): void;
        /** 時間で消える知らせを、用が済んだので先にしまう。 */
        settleNotice(): void;
        /** 評価値の替わった手 (`moveKey`) を、少しの間だけ光らせる。 */
        markChanged(keys: readonly string[]): void;
        /** `view` で開くか、`keepView` でいまの手順のまま開く。`left` は、いまの定跡に残す足した手の数。 */
        openBook(
            source: BookSource,
            options?: { keepView?: boolean; view?: BookView },
        ): Promise<void>;
        /** 開く前の画面へ。 */
        closeBook(): void;
    };
    setImage: Dispatch<SetStateAction<ImageReview | null>>;
    setPlacing: Dispatch<SetStateAction<Placing>>;
    setSimilar: Dispatch<SetStateAction<SimilarRequest | null>>;
    /** いまの局面で、マウスを載せているか、キーで選んでいる行の手。 */
    preview: string | null;
    /** `preview` を替える。盤に、その手の細い矢印を足す。 */
    setPreview(usi: string | null): void;
    /** 欄が出ている間だけ設定し、外れるときに null へ戻す。 */
    setBoardOverride(override: BoardOverride | null): void;
}

export const BookViewerContext = createContext<BookViewer | null>(null);

/** 開いた定跡と、いまの手順・局面。`/book` の欄はどれもこれを読む。 */
export function useBookViewer(): BookViewer {
    const viewer = use(BookViewerContext);
    if (!viewer) throw new Error("useBookViewer must be used inside BookViewer");
    return viewer;
}
