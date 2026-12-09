import { t } from "@shogi/i18n";
import type { RshogiGameBrowserSearch } from "@shogi/ui";
import { RshogiCsaGameBrowser } from "@shogi/ui";
import { Button } from "@shogi/ui/components/button";
import type { ReactElement } from "react";

// import.meta.env はビルド時定数なのでコンポーネント外で確定できる。
const apiBaseUrl =
    (import.meta.env.VITE_RSHOGI_API_BASE as string | undefined)?.trim() || undefined;

interface Props {
    search: RshogiGameBrowserSearch;
    onSearchChange: (search: RshogiGameBrowserSearch) => void;
    onBackToLocal: () => void;
    /** 終局済みの対局を選んだとき。 */
    onSelectGame: (gameId: string) => void;
    /** 進行中の対局を選んだとき。 */
    onSelectLiveGame: (gameId: string) => void;
}

/**
 * Desktop 用の rshogi viewer 一覧ビュー。
 *
 * 中身は Web の `/rshogi-viewer` と同じ `RshogiCsaGameBrowser` (進行中の対局 +
 * 検索フォーム + 終局済み一覧)。
 */
export function RshogiViewerListView({
    search,
    onSearchChange,
    onBackToLocal,
    onSelectGame,
    onSelectLiveGame,
}: Props): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={onBackToLocal}>
                    {t("desktop.viewer.backToLocalButton")}
                </Button>
                <span className="text-sm font-semibold text-wafuu-sumi">rshogi viewer</span>
            </div>

            <RshogiCsaGameBrowser
                apiBaseUrl={apiBaseUrl}
                search={search}
                onSearchChange={onSearchChange}
                onSelectGame={onSelectGame}
                onSelectLiveGame={onSelectLiveGame}
            />
        </div>
    );
}
