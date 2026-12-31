import { t } from "@shogi/i18n";
import type { RshogiGameBrowserSearch, RshogiReadGameLists } from "@shogi/ui";
import { RshogiCsaGameBrowser } from "@shogi/ui";
import { returnToListRow } from "@shogi/ui/components/list-scroll";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactElement, useRef } from "react";

// import.meta.env はビルド時定数なのでコンポーネント外で確定できる。
const apiBaseUrl =
    (import.meta.env.VITE_RSHOGI_API_BASE as string | undefined)?.trim() || undefined;

export interface RshogiViewerListTarget {
    gameId: string;
    live: boolean;
    /** 押したときの、行の上端の画面上の高さ。 */
    viewportTop: number;
}

interface Props {
    returnTo?: RshogiViewerListTarget;
    /** 読んであった一覧。開いた時点のものを出す。 */
    lists?: RshogiReadGameLists;
    onListsChange?: (change: RshogiReadGameLists) => void;
    search: RshogiGameBrowserSearch;
    onSearchChange: (search: RshogiGameBrowserSearch) => void;
    onBackToLocal: () => void;
    /** 対局を選んだとき。 */
    onSelectGame: (target: RshogiViewerListTarget) => void;
}

/**
 * Desktop 用の rshogi viewer 一覧ビュー。
 *
 * 中身は Web の `/rshogi-viewer` と同じ `RshogiCsaGameBrowser`。一覧の欄の中だけを送る。
 */
export function RshogiViewerListView({
    search,
    onSearchChange,
    returnTo,
    lists,
    onListsChange,
    onBackToLocal,
    onSelectGame,
}: Props): ReactElement {
    const restoredFocus = useRef(false);
    const restoreFocus = (element: HTMLElement | null) => {
        if (!element || restoredFocus.current) return;
        restoredFocus.current = true;
        // 行の読み込みを待つ間に、別の操作へ移ったフォーカスは奪わない。
        if (returnTo && element.ownerDocument.activeElement === element.ownerDocument.body)
            returnToListRow(element, returnTo.viewportTop);
    };
    const selectGame = (gameId: string, live: boolean, element: HTMLElement) =>
        onSelectGame({ gameId, live, viewportTop: element.getBoundingClientRect().top });

    return (
        <div className="flex flex-1 flex-col gap-3 page-fill:min-h-0">
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={onBackToLocal}>
                    {t("desktop.viewer.backToLocalButton")}
                </Button>
                <span className="text-sm font-semibold text-wafuu-sumi">rshogi viewer</span>
            </div>

            <RshogiCsaGameBrowser
                apiBaseUrl={apiBaseUrl}
                returnFocus={returnTo ? { ...returnTo, ref: restoreFocus } : undefined}
                initialRecentGames={lists?.recent}
                onExpandRecentGames={(recent) => onListsChange?.({ recent })}
                initialLiveGames={lists?.live}
                onLiveGamesChange={(live) => onListsChange?.({ live })}
                initialDraft={lists?.draft}
                onDraftChange={(draft) => onListsChange?.({ draft })}
                search={search}
                onSearchChange={onSearchChange}
                onSelectGame={(gameId, element) => selectGame(gameId, false, element)}
                onSelectLiveGame={(gameId, element) => selectGame(gameId, true, element)}
            />
        </div>
    );
}
