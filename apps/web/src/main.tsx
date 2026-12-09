import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { initLocale } from "./platform/locale";
import { initializePositionService } from "./platform/position-service-bootstrap";
import {
    installStaleDeployReloadHandlers,
    reloadOnStaleAsset,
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
        // デプロイで辞書のファイルが消えていれば新しい版を読み直す
        if (reloadOnStaleAsset(error)) return;
        // 辞書が無いので文は引けない。どの言語の人にも読めるよう日本語と英語を並べる
        const message = document.createElement("p");
        message.setAttribute("role", "alert");
        message.style.padding = "2rem 1rem";
        message.textContent =
            "画面を読み込めませんでした。ページを読み直してください。 / The page failed to load. Please reload.";
        rootElement.replaceChildren(message);
    },
);
