import { t } from "@shogi/i18n";
import { RshogiCsaLiveViewer } from "@shogi/ui";
import { getRouteApi, Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageHeader } from "../../components/PageHeader";
import { usePlayFromPosition } from "../../hooks/usePlayFromPosition";
import { createWebEngineOptions } from "../../platform/wasm-engine-client";

const routeApi = getRouteApi("/rshogi-viewer/live/$gameId");

/**
 * 進行中対局の live 観戦ページ。
 *
 * 静的単局 viewer (`/rshogi-viewer/$gameId`) は `fetchRshogiGame` で CSA 全文を
 * 1 回取得して表示するのに対し、本ページは `subscribeRshogiLiveGame` で WS 接続
 * し、snapshot replay → broadcast move を逐次表示する。
 */
export default function RshogiViewerLivePage(): ReactElement {
    const [engineOptions] = useState(createWebEngineOptions);
    const { gameId } = routeApi.useParams();
    const playFromPosition = usePlayFromPosition();
    const apiBaseUrl =
        (import.meta.env.VITE_RSHOGI_API_BASE as string | undefined)?.trim() || undefined;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.viewer.label"), to: "/rshogi-viewer" },
                    { label: t("viewerPage.live.breadcrumb") },
                ]}
                right={<HeaderNav />}
            />
            <RshogiCsaLiveViewer
                key={gameId}
                gameId={gameId}
                savedRecordLink={
                    <Link to="/rshogi-viewer/$gameId" params={{ gameId }}>
                        {t("viewerPage.live.openSavedRecord")}
                    </Link>
                }
                listLink={<Link to="/rshogi-viewer">{t("viewerPage.record.viewerListLink")}</Link>}
                engineOptions={engineOptions}
                manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                apiBaseUrl={apiBaseUrl}
                // いま表示している局面を `/play` へ引き継ぐ。
                onPlayFromPosition={playFromPosition}
            />
        </>
    );
}
