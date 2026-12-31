/**
 * 将棋盤 編集モード DnD 本体 hook
 *
 * ref + rAF でパフォーマンス最適化
 * PointerEvents を使用し、タッチ・マウス両対応
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isPromotable } from "../utils/constants";
import { dropTargetEquals, getDropTarget } from "./hitDetection";
import type {
    DndConfig,
    DndState,
    DragOrigin,
    DragPayload,
    DragRuntime,
    DropResult,
    DropTarget,
} from "./types";
import { DEFAULT_DND_CONFIG } from "./types";

/** ゴーストのサイズ (px) - DragGhost.tsx の h-12 w-12 と同期 */
const GHOST_SIZE = 48;
/** ゴースト位置オフセット（中心に配置するため） */
const GHOST_OFFSET = GHOST_SIZE / 2;
/**
 * ドラッグ終了からこの時間 (ms) のうちにドラッグ元へ届いた click を、ドラッグ由来として捨てる。
 * ブラウザが pointerup の後に click を出すまでの遅れを覆えて、人が続けて押し直すより短い長さ。
 */
const DRAG_CLICK_SUPPRESS_MS = 400;

interface UsePieceDndOptions {
    /** ドラッグが始まったとき（マウスは少し動かした後、指は長押しの後） */
    onStart?: (origin: DragOrigin) => void;
    /** ドロップ時のコールバック */
    onDrop?: (result: DropResult) => void;
    /** キャンセル時のコールバック */
    onCancel?: (origin: DragOrigin, reason: string) => void;
    /** 設定 */
    config?: Partial<DndConfig>;
    /** 無効化 */
    disabled?: boolean;
}

export interface PieceDndController {
    /** React state（低頻度更新） */
    state: DndState;
    /** ゴースト要素の ref */
    ghostRef: React.RefObject<HTMLElement | null>;
    /** ドラッグ開始（PointerEvent から呼び出す） */
    startDrag: (
        origin: DragOrigin,
        payload: DragPayload,
        e: PointerEvent | React.PointerEvent,
    ) => void;
    /** ドラッグキャンセル */
    cancelDrag: (reason: string) => void;
    /** クリーンアップ（useEffect 用） */
    cleanup: () => void;
}

function createInitialRuntime(): DragRuntime {
    return {
        active: false,
        pointerId: null,
        pointerType: null,
        captureTarget: null,
        startClient: { x: 0, y: 0 },
        lastClient: { x: 0, y: 0 },
        longPressTimer: null,
        raf: null,
        origin: null,
        payload: null,
        basePromoted: false,
        hover: null,
    };
}

export function usePieceDnd(options: UsePieceDndOptions): PieceDndController {
    const { onStart, onDrop, onCancel, config: configOverrides, disabled = false } = options;

    const config: DndConfig = { ...DEFAULT_DND_CONFIG, ...configOverrides };

    // React state（低頻度更新）
    const [state, setState] = useState<DndState>({
        isDragging: false,
        payload: null,
        hoverTarget: null,
        mode: null,
    });

    // Mutable runtime（高頻度更新）
    const runtimeRef = useRef<DragRuntime>(createInitialRuntime());
    const ghostRef = useRef<HTMLElement | null>(null);
    /** いまのドラッグを始めた要素（押した駒のボタン。子要素を押していればそのボタンまで遡る） */
    const dragElementRef = useRef<Element | null>(null);
    /** 直近に終えたドラッグ。そのドラッグが引き起こす click を 1 回だけ捨てるために覚えておく */
    const dragEndRef = useRef<{ at: number; element: Element } | null>(null);

    // ドラッグが始まるのを待つ間のリスナー（始まる前にやめたとき外す）
    const pendingListenersRef = useRef<{
        checkSlop: ((e: PointerEvent) => void) | null;
        cancelOnUp: ((e: PointerEvent) => void) | null;
    }>({ checkSlop: null, cancelOnUp: null });

    // クリーンアップ関数
    const cleanup = () => {
        const rt = runtimeRef.current;

        // タイマー解除
        if (rt.longPressTimer !== null) {
            clearTimeout(rt.longPressTimer);
        }

        // rAF 解除
        if (rt.raf !== null) {
            cancelAnimationFrame(rt.raf);
        }

        // 待っている間のリスナーを外す
        const tl = pendingListenersRef.current;
        if (tl.checkSlop) {
            document.removeEventListener("pointermove", tl.checkSlop);
            tl.checkSlop = null;
        }
        if (tl.cancelOnUp) {
            document.removeEventListener("pointerup", tl.cancelOnUp);
            document.removeEventListener("pointercancel", tl.cancelOnUp);
            tl.cancelOnUp = null;
        }

        // ゴースト非表示
        if (ghostRef.current) {
            ghostRef.current.style.display = "none";
        }

        // Pointer capture 解放（既に失われていても例外にしない）
        if (rt.pointerId !== null && rt.captureTarget) {
            try {
                rt.captureTarget.releasePointerCapture(rt.pointerId);
            } catch {
                // 既に解放済み
            }
        }

        // Runtime リセット
        runtimeRef.current = createInitialRuntime();

        // React state 更新
        setState({
            isDragging: false,
            payload: null,
            hoverTarget: null,
            mode: null,
        });
    };

    // ゴースト位置更新（rAF 経由）
    const updateGhostPosition = (x: number, y: number) => {
        if (ghostRef.current) {
            ghostRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }
    };

    // ホバーターゲット更新（変化時のみ state 更新）
    const updateHoverTarget = (target: DropTarget | null) => {
        const rt = runtimeRef.current;
        if (!dropTargetEquals(rt.hover, target)) {
            rt.hover = target;

            // モード計算
            let mode: DndState["mode"] = null;
            if (target) {
                mode = target.type === "delete" ? "delete" : "valid";
            }

            setState((prev) => ({
                ...prev,
                hoverTarget: target,
                mode,
            }));
        }
    };

    const updatePayloadPromotion = (nextPromoted: boolean) => {
        const rt = runtimeRef.current;
        if (!rt.payload) return;
        if (rt.payload.isPromoted === nextPromoted) return;

        rt.payload = { ...rt.payload, isPromoted: nextPromoted };
        setState((prev) => (prev.payload ? { ...prev, payload: rt.payload } : prev));
    };

    const resolvePromotedByShift = (
        payload: DragPayload,
        shiftKey: boolean,
        basePromoted: boolean,
    ) => {
        if (!isPromotable(payload.pieceType)) {
            return basePromoted;
        }
        return basePromoted || shiftKey;
    };

    // PointerMove ハンドラ
    const handlePointerMove = useEffectEvent((e: PointerEvent) => {
        const rt = runtimeRef.current;
        if (!rt.active || rt.pointerId !== e.pointerId) return;

        rt.lastClient = { x: e.clientX, y: e.clientY };

        // rAF でゴースト更新
        if (rt.raf === null) {
            rt.raf = requestAnimationFrame(() => {
                rt.raf = null;
                const { x, y } = rt.lastClient;

                // ゴースト位置更新（中心に配置）
                updateGhostPosition(x - GHOST_OFFSET, y - GHOST_OFFSET);

                // ヒットテスト（DOM の data 属性から直接判定）
                const target = getDropTarget(x, y, config.outsideAreaBehavior);
                updateHoverTarget(target);

                if (rt.payload) {
                    const promoted = resolvePromotedByShift(
                        rt.payload,
                        e.shiftKey,
                        rt.basePromoted,
                    );
                    updatePayloadPromotion(promoted);
                }
            });
        }
    });

    // PointerUp ハンドラ（ドロップ）
    const handlePointerUp = useEffectEvent((e: PointerEvent) => {
        const rt = runtimeRef.current;
        if (!rt.active || rt.pointerId !== e.pointerId) return;

        const origin = rt.origin;
        // 表示用の移動先と成りは描画のたびにしか更新しないので、離した点で決め直す
        const target = getDropTarget(e.clientX, e.clientY, config.outsideAreaBehavior);
        const payload = rt.payload && {
            ...rt.payload,
            isPromoted: resolvePromotedByShift(rt.payload, e.shiftKey, rt.basePromoted),
        };

        cleanup();

        // このドラッグが引き起こす click を捨てられるよう、終えた時刻とドラッグ元を覚えておく
        // （捨てる側は handleClickCapture）。処理が遅れても差が延びないよう、入力そのものの時刻を使う。
        dragEndRef.current = dragElementRef.current
            ? { at: e.timeStamp, element: dragElementRef.current }
            : null;
        dragElementRef.current = null;

        if (origin && payload && target && onDrop) {
            onDrop({ origin, payload, target });
        }
    });

    // ドラッグを終えた直後には、ポインタを捕まえていたドラッグ元の要素へ click が届く。
    // これを通すと「ドラッグ元の駒をクリックで選んだ」扱いになり、ドロップが弾かれたときに
    // その選択が残って、次の操作で駒が勝手に動く。ドラッグ由来の click は 1 回だけ捨てる。
    //
    // click が pointerup と同じタスクで届くとは限らない（タッチの長押しドラッグの後など）ので、
    // 「次のタスクまで」ではなく「ドラッグ元の要素へ、ドラッグ終了から短時間のうちに届いた click」で
    // 見分ける。ドラッグ元以外への click と、時間が経ってからの click は利用者の操作なので通す。
    const handleClickCapture = useEffectEvent((clickEvent: MouseEvent) => {
        const dragEnd = dragEndRef.current;
        if (!dragEnd) return;
        // 当たっても外れても、覚えておくのは次の click 1 回まで
        dragEndRef.current = null;

        if (clickEvent.timeStamp - dragEnd.at > DRAG_CLICK_SUPPRESS_MS) return;
        const target = clickEvent.target;
        if (!(target instanceof Node) || !dragEnd.element.contains(target)) return;

        clickEvent.stopPropagation();
        clickEvent.preventDefault();
    });

    // PointerCancel / LostPointerCapture ハンドラ
    const handlePointerCancel = useEffectEvent((e: PointerEvent) => {
        const rt = runtimeRef.current;
        if (rt.pointerId !== e.pointerId) return;

        const origin = rt.origin;
        cleanup();

        if (origin && onCancel) {
            onCancel(origin, "pointercancel");
        }
    });

    // VisibilityChange ハンドラ
    const handleVisibilityChange = useEffectEvent(() => {
        if (document.visibilityState === "hidden") {
            const rt = runtimeRef.current;
            if (rt.active) {
                const origin = rt.origin;
                cleanup();
                if (origin && onCancel) {
                    onCancel(origin, "visibilitychange");
                }
            }
        }
    });

    // Resize ハンドラ（ドラッグ中はキャンセル）
    const handleResize = useEffectEvent(() => {
        const rt = runtimeRef.current;
        if (rt.active) {
            const origin = rt.origin;
            cleanup();
            if (origin && onCancel) {
                onCancel(origin, "resize");
            }
        }
    });

    const cleanupEvent = useEffectEvent(cleanup);
    // イベントリスナー登録
    useEffect(() => {
        if (disabled) {
            // 掴んでいる間に使えなくなったら（時間切れなど）、離したことを受け取れないので、ここでやめる。
            if (runtimeRef.current.active || pendingListenersRef.current.checkSlop) cleanupEvent();
            return;
        }

        document.addEventListener("pointermove", handlePointerMove);
        document.addEventListener("pointerup", handlePointerUp);
        document.addEventListener("pointercancel", handlePointerCancel);
        document.addEventListener("lostpointercapture", handlePointerCancel);
        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("resize", handleResize);

        return () => {
            document.removeEventListener("pointermove", handlePointerMove);
            document.removeEventListener("pointerup", handlePointerUp);
            document.removeEventListener("pointercancel", handlePointerCancel);
            document.removeEventListener("lostpointercapture", handlePointerCancel);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("resize", handleResize);
        };
    }, [disabled]);

    // ドロップした結果で無効になる（成るかどうかを選ぶ・相手の番になる）ことがあり、click はその後に届く。
    useEffect(() => {
        document.addEventListener("click", handleClickCapture, { capture: true });
        return () => {
            document.removeEventListener("click", handleClickCapture, { capture: true });
        };
    }, []);

    // アンマウント時のクリーンアップ
    useEffect(() => {
        return () => {
            cleanupEvent();
        };
    }, []);

    // ドラッグ開始
    const startDrag = (
        origin: DragOrigin,
        payload: DragPayload,
        e: PointerEvent | React.PointerEvent,
    ) => {
        if (disabled) return;

        const rt = runtimeRef.current;

        // 既にドラッグ中なら無視
        if (rt.active) return;

        const pointerId = e.pointerId;
        const pointerType = e.pointerType as "mouse" | "touch" | "pen";
        const clientX = e.clientX;
        const clientY = e.clientY;

        const activateDrag = (shiftKey = false) => {
            const basePromoted = payload.isPromoted;
            const resolvedPromoted = resolvePromotedByShift(payload, shiftKey, basePromoted);
            const resolvedPayload = { ...payload, isPromoted: resolvedPromoted };

            rt.active = true;
            rt.pointerId = pointerId;
            rt.pointerType = pointerType;
            rt.origin = origin;
            rt.payload = resolvedPayload;
            rt.basePromoted = basePromoted;
            rt.startClient = { x: clientX, y: clientY };
            rt.lastClient = { x: clientX, y: clientY };

            // Pointer capture
            const captureEl = e.target as Element;
            dragElementRef.current = captureEl.closest?.("button") ?? captureEl;
            dragEndRef.current = null;
            try {
                captureEl.setPointerCapture(pointerId);
                rt.captureTarget = captureEl;
            } catch {
                // 失敗しても続行
                rt.captureTarget = null;
            }

            // ゴースト表示
            if (ghostRef.current) {
                ghostRef.current.style.display = "block";
                updateGhostPosition(clientX - GHOST_OFFSET, clientY - GHOST_OFFSET);
            }

            // 初期ヒットテスト（DOM の data 属性から直接判定）
            const dropTarget = getDropTarget(clientX, clientY, config.outsideAreaBehavior);
            rt.hover = dropTarget;

            // React state 更新
            setState({
                isDragging: true,
                payload: resolvedPayload,
                hoverTarget: rt.hover,
                mode: rt.hover?.type === "delete" ? "delete" : "valid",
            });
            onStart?.(origin);
        };

        if (pointerType === "touch") {
            // タッチ: ロングプレス + スロップ判定
            rt.startClient = { x: clientX, y: clientY };

            // リスナークリーンアップ用のヘルパー
            const cleanupTouchListeners = () => {
                const tl = pendingListenersRef.current;
                if (tl.checkSlop) {
                    document.removeEventListener("pointermove", tl.checkSlop);
                    tl.checkSlop = null;
                }
                if (tl.cancelOnUp) {
                    document.removeEventListener("pointerup", tl.cancelOnUp);
                    document.removeEventListener("pointercancel", tl.cancelOnUp);
                    tl.cancelOnUp = null;
                }
            };

            const checkSlop = (moveEvent: PointerEvent) => {
                if (moveEvent.pointerId !== pointerId) return;
                const dx = moveEvent.clientX - rt.startClient.x;
                const dy = moveEvent.clientY - rt.startClient.y;
                const distance = Math.sqrt(dx * dx + dy * dy);

                if (distance > config.slopPx) {
                    // スロップ超過 → キャンセル（スクロールに譲る）
                    if (rt.longPressTimer !== null) {
                        clearTimeout(rt.longPressTimer);
                        rt.longPressTimer = null;
                    }
                    cleanupTouchListeners();
                }
            };

            const cancelOnUp = (upEvent: PointerEvent) => {
                if (upEvent.pointerId !== pointerId) return;
                if (rt.longPressTimer !== null) {
                    clearTimeout(rt.longPressTimer);
                    rt.longPressTimer = null;
                }
                cleanupTouchListeners();
            };

            // ref に保存してクリーンアップ時にアクセス可能にする
            pendingListenersRef.current.checkSlop = checkSlop;
            pendingListenersRef.current.cancelOnUp = cancelOnUp;

            document.addEventListener("pointermove", checkSlop);
            document.addEventListener("pointerup", cancelOnUp);
            document.addEventListener("pointercancel", cancelOnUp);

            rt.longPressTimer = setTimeout(() => {
                rt.longPressTimer = null;
                cleanupTouchListeners();
                activateDrag(false);
            }, config.longPressMs);
        } else {
            // マウス/ペン: スロップ判定後に開始（クリックとドラッグを区別）
            rt.startClient = { x: clientX, y: clientY };
            rt.pointerId = pointerId;
            rt.pointerType = pointerType;
            rt.origin = origin;
            rt.payload = payload;

            const checkMouseSlop = (moveEvent: PointerEvent) => {
                if (moveEvent.pointerId !== pointerId) return;
                const dx = moveEvent.clientX - rt.startClient.x;
                const dy = moveEvent.clientY - rt.startClient.y;
                const distance = Math.sqrt(dx * dx + dy * dy);

                if (distance > config.slopPx) {
                    // スロップ超過 → DnD開始
                    document.removeEventListener("pointermove", checkMouseSlop);
                    document.removeEventListener("pointerup", cancelMouseOnUp);
                    activateDrag(moveEvent.shiftKey);
                }
            };

            const cancelMouseOnUp = (upEvent: PointerEvent) => {
                if (upEvent.pointerId !== pointerId) return;
                // クリック扱い（DnD開始せずに終了）
                document.removeEventListener("pointermove", checkMouseSlop);
                document.removeEventListener("pointerup", cancelMouseOnUp);
                // runtimeをリセット
                rt.pointerId = null;
                rt.pointerType = null;
                rt.origin = null;
                rt.payload = null;
            };

            pendingListenersRef.current = {
                checkSlop: checkMouseSlop,
                cancelOnUp: cancelMouseOnUp,
            };
            document.addEventListener("pointermove", checkMouseSlop);
            document.addEventListener("pointerup", cancelMouseOnUp);
        }
    };

    // キャンセル
    const cancelDrag = (reason: string) => {
        const rt = runtimeRef.current;
        if (!rt.active) return;

        const origin = rt.origin;
        cleanup();

        if (origin && onCancel) {
            onCancel(origin, reason);
        }
    };

    return {
        state,
        ghostRef,
        startDrag,
        cancelDrag,
        cleanup,
    };
}
