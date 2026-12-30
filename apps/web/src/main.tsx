import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { initLocale } from "./platform/locale";
import { initializePositionService } from "./platform/position-service-bootstrap";
import {
    installStaleDeployReloadHandlers,
    isStaleReloadPending,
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

// 表示言語の辞書を読んでから描く (公開ページは Worker が書いた本文を、それまで出しておく)
initLocale().then(
    () => {
        createRoot(rootElement).render(
            <StrictMode>
                <RouterProvider router={router} />
            </StrictMode>,
        );
    },
    (error: unknown) => {
        console.error(error);
        // デプロイで辞書のファイルが消えていれば新しい版を読み直す。preload の失敗で先に予約されていると、
        // ここに届くエラーは stale の文言を持たない
        if (reloadOnStaleAsset(error, true) || isStaleReloadPending()) return;
        showStartupFailure();
    },
);
