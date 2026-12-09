import { t } from "@shogi/i18n";
import type { EngineOption } from "@shogi/ui";
import { RshogiCsaViewer } from "@shogi/ui";
import { getRouteApi, Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageHeader } from "../../components/PageHeader";
import { usePlayFromPosition } from "../../hooks/usePlayFromPosition";
import { openStudyFromViewerPosition } from "../../lib/studyEntry";
import { createWebWasmEngineClient } from "../../platform/wasm-engine-client";

function createEngineOptions(): EngineOption[] {
    return [
        {
            id: "wasm",
            label: t("common.internalEngineLabel"),
            createClient: createWebWasmEngineClient,
            kind: "internal",
        },
    ];
}

const routeApi = getRouteApi("/rshogi-viewer/$gameId");

export default function RshogiViewerPage(): ReactElement {
    const { gameId } = routeApi.useParams();
    return <GamePage key={gameId} gameId={gameId} />;
}

function GamePage({ gameId }: { gameId: string }): ReactElement {
    const [engineOptions] = useState(createEngineOptions);
    const playFromPosition = usePlayFromPosition();
    const [title, setTitle] = useState(t("viewerPage.record.recordTitle"));
    const apiBaseUrl =
        (import.meta.env.VITE_RSHOGI_API_BASE as string | undefined)?.trim() || undefined;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.viewer.label"), to: "/rshogi-viewer" },
                    { label: title },
                ]}
                right={<HeaderNav />}
            />
            <RshogiCsaViewer
                gameId={gameId}
                onGameLoaded={(game) => {
                    const { senteName, goteName } = game.meta;
                    setTitle(
                        senteName.trim() && goteName.trim()
                            ? t("viewerPage.record.matchTitle", { senteName, goteName })
                            : t("viewerPage.record.recordTitle"),
                    );
                }}
                engineOptions={engineOptions}
                manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                apiBaseUrl={apiBaseUrl}
                // 同じ棋譜の研究ノートがあればそれを開き、無ければ対局時の評価値ごと取り込んで作る。
                // この画面から先へ進む操作は 2 つ。主が「研究ノートで開く」、従が「この局面から対局」。
                renderGameAction={(game, { compact, getPosition }) => (
                    <OpenStudyButton
                        open={() => openStudyFromViewerPosition(game, getPosition())}
                        // スマホの盤の下の 1 行に収めるため、短い名前にする。
                        label={compact ? t("seo.feature.studies.label") : undefined}
                        size={compact ? "compact" : "default"}
                    />
                )}
                // いま表示している局面を `/play` へ引き継ぐ（対局は始めず、設定を選べる状態で開く）。
                onPlayFromPosition={playFromPosition}
                unavailableAction={
                    <Link
                        to="/rshogi-viewer"
                        className="inline-flex min-h-9 items-center rounded-md border border-current px-3 font-medium"
                    >
                        {t("viewerPage.record.viewerListLink")}
                    </Link>
                }
            />
        </>
    );
}
