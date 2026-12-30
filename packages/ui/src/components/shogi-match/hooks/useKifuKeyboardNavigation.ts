/**
 * 棋譜キーボード・ホイールナビゲーションフック
 *
 * キーボードの矢印キーとマウスホイールで棋譜をナビゲート
 * 対局中は無効化される
 */

import { useEffect, useEffectEvent, useRef } from "react";
import { isPlainKifuInput, KIFU_NAVIGATION_KEYS } from "../utils/kifuNavigation";

interface UseKifuKeyboardNavigationOptions {
    /** 有効なキー・ホイール操作で手を送る直前に呼ぶ。 */
    onNavigateInput?: (repeat: boolean) => void;
    /** 1手進む */
    onForward: () => void;
    /** 1手戻る */
    onBack: () => void;
    /** 最初へ */
    onToStart: () => void;
    /** 最後へ */
    onToEnd: () => void;
    /** ナビゲーション無効化（対局中など） */
    disabled?: boolean;
    /** ホイールイベントを受け取るコンテナ要素 */
    containerRef?: React.RefObject<HTMLElement | null>;
    /** マウスホイールナビゲーションを有効にするか（デフォルト: true） */
    enableWheelNavigation?: boolean;
}

/**
 * 棋譜のキーボード・ホイールナビゲーションを提供するフック
 *
 * - ←/↑: 1手戻る
 * - →/↓: 1手進む
 * - Home: 開始局面へ
 * - End: 最終局面へ
 * - マウスホイール上: 1手戻る
 * - マウスホイール下: 1手進む
 */
export function useKifuKeyboardNavigation({
    onNavigateInput,
    onForward,
    onBack,
    onToStart,
    onToEnd,
    disabled = false,
    containerRef,
    enableWheelNavigation = true,
}: UseKifuKeyboardNavigationOptions): void {
    // キーボードイベントハンドラ
    const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
        if (
            disabled ||
            !KIFU_NAVIGATION_KEYS.has(event.key) ||
            !isPlainKifuInput(event) ||
            document.querySelector(
                '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
            )
        )
            return;

        // 入力フィールドにフォーカスがある場合は無視
        const target = event.target as HTMLElement;
        if (
            target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            // 選択欄では、矢印キーは選択肢を選ぶ操作
            target.tagName === "SELECT" ||
            target.isContentEditable
        ) {
            return;
        }

        // 高さを絞った候補手欄では上下・先頭・末尾を欄内のスクロールに残す。
        // 左右のキーなら欄からフォーカスを動かさず手を送れる。
        if (
            event.key !== "ArrowLeft" &&
            event.key !== "ArrowRight" &&
            target.closest?.("[data-kifu-scroll]")
        ) {
            return;
        }

        onNavigateInput?.(event.repeat);
        switch (event.key) {
            case "ArrowLeft":
            case "ArrowUp":
                event.preventDefault();
                onBack();
                break;
            case "ArrowRight":
            case "ArrowDown":
                event.preventDefault();
                onForward();
                break;
            case "Home":
                event.preventDefault();
                onToStart();
                break;
            case "End":
                event.preventDefault();
                onToEnd();
                break;
        }
    });

    // ホイールイベントハンドラ
    const handleWheel = useEffectEvent((event: WheelEvent) => {
        if (disabled || !isPlainKifuInput(event) || event.deltaY === 0) return;

        // 縦スクロールのみ処理
        if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;

        event.preventDefault();

        onNavigateInput?.(false);
        if (event.deltaY > 0) {
            // 下にスクロール = 1手進む
            onForward();
        } else if (event.deltaY < 0) {
            // 上にスクロール = 1手戻る
            onBack();
        }
    });

    // キーボードイベントの登録（document全体）
    useEffect(() => {
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, []);

    // 幅に応じて盤が入れ替わっても ref 自体は同じ。描画後に実際の要素が変わったときだけ購読を移す。
    const wheelBinding = useRef<{ container: HTMLElement; unsubscribe: () => void } | null>(null);
    useEffect(() => {
        const container = !disabled && enableWheelNavigation ? containerRef?.current : null;
        if (wheelBinding.current?.container === container) return;
        wheelBinding.current?.unsubscribe();
        wheelBinding.current = null;
        if (!container) return;

        const listener = (event: WheelEvent) => handleWheel(event);
        container.addEventListener("wheel", listener, { passive: false });
        wheelBinding.current = {
            container,
            unsubscribe: () => container.removeEventListener("wheel", listener),
        };
    });
    useEffect(() => {
        return () => {
            wheelBinding.current?.unsubscribe();
            wheelBinding.current = null;
        };
    }, []);
}
