import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useState } from "react";
import { Card } from "../../card";
import { MobileGameInfo } from "../../mobile-game-info";
import { KifuNavigationToolbar } from "../components/KifuNavigationToolbar";
import { PCBoardSection } from "../components/PCBoardSection";
import { PCKifuSection } from "../components/PCKifuSection";
import { useProvideDetailPanelHost } from "../contexts/DetailPanelHostContext";
import { useViewerColumns } from "../hooks/useMediaQuery";
import { useToolbarNavigation } from "../hooks/useToolbarNavigation";

interface ReviewColumnsProps {
    /** 対局情報（長ければ中で送る） */
    leftContent?: ReactNode;
    /** 主な操作。3 列では対局情報の上、2 列では盤の上の行に出す */
    primaryAction?: ReactNode;
    /** ほかの操作。3 列では主な操作の下、2 列では対局情報のシートの下端に置く */
    secondaryActions?: ReactNode;
    /** 列の上に全幅で出すもの（観戦のスコアボード） */
    topContent?: ReactNode;
    candidateNote: string | null;
    onOpenAbout: () => void;
}

/**
 * 棋譜を見る画面（再生・観戦・公開棋譜）の PC の並び。
 *
 * 1280px 以上は「対局情報 | 盤 | 棋譜」、それより狭い窓は「盤 | 棋譜」で、対局情報は盤の上の行から開く。
 * どちらも画面の高さに収め、ページは送らせない。
 */
export function ReviewColumns({
    leftContent,
    primaryAction,
    secondaryActions,
    topContent,
    candidateNote,
    onOpenAbout,
}: ReviewColumnsProps): ReactElement {
    const setInfoColumn = useProvideDetailPanelHost("window");
    const [kifuColumn, setKifuColumn] = useState<HTMLElement | null>(null);
    const hasInfo = Boolean(leftContent || primaryAction || secondaryActions);
    const threeColumns = useViewerColumns() === "three" && hasInfo;
    const about = (
        <button
            type="button"
            onClick={onOpenAbout}
            className="self-start text-xs text-wafuu-sumi-light transition-colors hover:text-wafuu-sumi hover:underline"
        >
            {t("match.matchLayout.aboutButton")}
        </button>
    );

    return (
        // 盤 553px + 棋譜 400px + 対局情報 + 間が 1240px に収まる。盤の列は max-content で盤の幅に合わせる（auto だと盤が縮む）。
        <div className="flex w-full max-w-[1240px] flex-col gap-4 p-4 text-wafuu-sumi">
            {topContent}
            <div
                className={cn(
                    "grid items-start gap-4",
                    threeColumns
                        ? "justify-between grid-cols-[minmax(210px,240px)_max-content_var(--panel-width)]"
                        : "justify-center grid-cols-[max-content_var(--panel-width)] max-[1279px]:[--panel-width:360px]",
                )}
            >
                {threeColumns && (
                    // 中身を絶対配置にして、列の高さを盤と棋譜だけで決める。情報は後から届いて伸びるので、
                    // 操作を先に置いて動かさず、長いときは情報の中だけを送る。
                    // 棋譜の一覧は手が増えると伸びるので、伸びきった高さ（292.5px は一覧の上下のグラフ・見出し・手送り）を
                    // 先に取り、下端のボタンを動かさない。
                    <div className="relative min-h-[calc(var(--kifu-panel-max-h)+292.5px)] self-stretch">
                        <div className="absolute inset-0 flex flex-col gap-2">
                            <div className="flex shrink-0 flex-col gap-2">
                                {primaryAction}
                                {secondaryActions}
                            </div>
                            {/* 拡大したグラフと読み筋はここに重ねる。上の操作は開いている間も押せる。 */}
                            <div
                                ref={setInfoColumn}
                                className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
                            >
                                {leftContent}
                            </div>
                            {about}
                        </div>
                    </div>
                )}
                <PCBoardSection
                    candidateNote={candidateNote}
                    hideClock={Boolean(topContent)}
                    statusActions={
                        threeColumns ? undefined : (
                            <>
                                <MobileGameInfo variant="inline" footer={secondaryActions}>
                                    <div className="flex flex-col gap-3">
                                        {leftContent}
                                        {about}
                                    </div>
                                </MobileGameInfo>
                                {primaryAction}
                            </>
                        )
                    }
                />
                <div className="relative">
                    <div ref={setKifuColumn}>
                        <PCKifuSection />
                    </div>
                    {!threeColumns && <DetailSheetPlace covered={kifuColumn} />}
                </div>
            </div>
        </div>
    );
}

/** 棋譜の列に重ねて、拡大したグラフと読み筋を出す場所。手送りだけは残す。 */
function DetailSheetPlace({ covered }: { covered: HTMLElement | null }): ReactElement {
    const setSheetPlace = useProvideDetailPanelHost("sheet", covered);
    const toolbarNavigation = useToolbarNavigation();
    return (
        <div className="absolute inset-0 z-10 hidden flex-col gap-2 bg-background has-[[data-docked-window]]:flex">
            <div ref={setSheetPlace} className="relative min-h-0 flex-1" />
            <Card elevation="raised" className="px-3 py-2">
                <KifuNavigationToolbar {...toolbarNavigation} />
            </Card>
        </div>
    );
}
