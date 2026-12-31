import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { hasMissingRouteFile } from "./platform/lazy-route-component";
import { initLocale } from "./platform/locale";
import { initializePositionService } from "./platform/position-service-bootstrap";
import {
    installStaleDeployReloadHandlers,
    reloadForStaleDeploy,
    reloadOnStaleAsset,
    showStartupFailure,
} from "./platform/stale-deploy-reload";
import { applyThemeColor } from "./platform/theme-color";
import { router } from "./router";

// デプロイ更新後に旧バンドルが消えた chunk/wasm を要求して 404 になる場合の自動回復を仕込む
installStaleDeployReloadHandlers();

// スマホのアドレスバーの色を、ヘッダーの背景に合わせる（スタイルを読み込んだあとに読む）
applyThemeColor();

// PositionService を初期化（React レンダリング前に実行）
initializePositionService();

const rootElement = document.getElementById("root");

if (!rootElement) {
    throw new Error("Root element not found");
}

const render = () =>
    createRoot(rootElement).render(
        <StrictMode>
            <RouterProvider router={router} />
        </StrictMode>,
    );

/**
 * 公開ページは Worker が書いた本文を、画面の JS とデータがそろうまで出しておき、そこから画面へ 1 回で
 * 置き換える。待つ時間に上限は無い (本文は読めて、リンクも押せる)。
 */
const renderAfterLoad = async () => {
    // 失敗しても描く。画面ごとのエラーは load が投げずに持ち、ここに来るのはそれ以外だけ
    await router.load().catch(console.error);
    // 消えた JS を取り直すために読み直すときも、読み直すまで本文を残す
    if (hasMissingRouteFile() && reloadForStaleDeploy(true)) return;
    render();
};

// 表示言語の辞書を読んでから描く
initLocale().then(
    () => (rootElement.hasChildNodes() ? renderAfterLoad() : render()),
    (error: unknown) => {
        console.error(error);
        // デプロイで辞書のファイルが消えていれば新しい版を読み直す
        if (!reloadOnStaleAsset(error, true)) showStartupFailure();
    },
);
