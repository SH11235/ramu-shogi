import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cardVariants } from "./card";
import { CloseIconButton } from "./close-icon-button";
import { useDraggableWindow } from "./shogi-match/hooks/useDraggableWindow";

interface WindowSize {
    width: number;
    height: number;
}

/** 窓を出す場所にする列。 */
export interface FloatingWindowHost {
    element: HTMLElement;
    /** "window" は列に重ねて小窓で開く（動かせる）。"sheet" は列いっぱいに固定して出す。 */
    mode: "window" | "sheet";
    /** "sheet" で覆う側。出している間は操作の対象から外す。 */
    covered?: HTMLElement | null;
}

interface FloatingWindowProps {
    /** 見出しの帯の左側。文字列なら太字の見出しにする。 */
    title: ReactNode;
    onClose: () => void;
    initialPosition: { x: number; y: number };
    initialSize: WindowSize;
    minWidth: number;
    minHeight: number;
    /**
     * 閉じている間も位置と大きさを覚えておくときに渡す。
     * 呼ぶ側で描くのをやめると、次に開いたときに初めの位置へ戻る。
     */
    open?: boolean;
    /** 窓を出す列。渡すと位置と幅はこの列に合わせ、`initialSize` は高さの上限だけに使う。 */
    host?: FloatingWindowHost | null;
    /**
     * "sheet" を閉じたときにフォーカスを戻す先。開いた後に手を進めて、開いたボタンが今の手のものでなくなる
     * ときに渡す。省くか null なら、開いたときにフォーカスのあった所へ戻す。
     */
    findReturnFocus?: (covered: HTMLElement) => HTMLElement | null;
    /** 見出しの帯の高さ。省くと中身に合わせる（見出しが折り返せば伸びる）。 */
    headerClassName?: string;
    bodyClassName?: string;
    /** 中身を窓の大きさに合わせて描くときは関数で渡す。 */
    children: ReactNode | ((size: WindowSize) => ReactNode);
}

const EDGE_HANDLE_SIZE = 6;

const FLOATING_CLOSE_BUTTON_CLASS =
    "cursor-pointer rounded p-0 px-1.5 py-0.5 hover:bg-accent hover:text-wafuu-sumi-light transition-none";

/** 列に重ねる小窓の、列からはみ出してよい幅（盤には掛からない）と、画面の端との間。 */
const HOST_OVERHANG = 8;
const VIEWPORT_MARGIN = 8;
const HOST_WINDOW_MAX_WIDTH = 320;

/** 列の右端に合わせ、左の余白へ広げた小窓の位置と大きさ。 */
function geometryOverHost(
    rect: DOMRect,
    maxHeight: number,
): {
    position: { x: number; y: number };
    size: WindowSize;
} {
    const right = rect.right + HOST_OVERHANG;
    const x = Math.max(VIEWPORT_MARGIN, right - HOST_WINDOW_MAX_WIDTH);
    const y = Math.max(VIEWPORT_MARGIN, rect.top);
    return {
        position: { x, y },
        size: {
            width: right - x,
            height: Math.min(rect.height, maxHeight, window.innerHeight - VIEWPORT_MARGIN - y),
        },
    };
}

function useCloseOnEscape(open: boolean, onClose: () => void): void {
    useEffect(() => {
        if (!open) return;
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || e.defaultPrevented) return;
            // 手前に開いているダイアログの Esc で、後ろの窓まで閉じない。
            if (document.querySelector('[role$="dialog"][data-state="open"]')) return;
            e.preventDefault();
            onClose();
        };
        document.addEventListener("keydown", handleEscape);
        return () => document.removeEventListener("keydown", handleEscape);
    }, [open, onClose]);
}

function WindowTitle({ title }: { title: ReactNode }): ReactNode {
    return typeof title === "string" ? (
        <span className="text-sm font-semibold">{title}</span>
    ) : (
        title
    );
}

/**
 * 盤の上に重ねて置く、動かせて大きさも変えられる小窓。
 * 背景の操作は止めない（モーダルではない）。Esc で閉じる。
 */
export function FloatingWindow({
    host,
    open = true,
    findReturnFocus,
    ...props
}: FloatingWindowProps): ReactElement | null {
    // 列の位置は開くときに測る。一度開いた後は、閉じている間も位置を覚えておく。
    const [opened, setOpened] = useState(open);
    if (open && !opened) setOpened(true);
    if (!open && !opened) return null;
    if (host?.mode === "sheet") {
        return open ? (
            <SheetWindow {...props} host={host} findReturnFocus={findReturnFocus} />
        ) : null;
    }
    return <DraggableWindow {...props} open={open} host={host} />;
}

/** 列いっぱいに固定して出す。動かせない。 */
function SheetWindow({
    title,
    onClose,
    headerClassName,
    bodyClassName,
    children,
    findReturnFocus,
    host: { element, covered },
}: Pick<
    FloatingWindowProps,
    "title" | "onClose" | "headerClassName" | "bodyClassName" | "children" | "findReturnFocus"
> & { host: FloatingWindowHost }): ReactElement {
    useCloseOnEscape(true, onClose);
    const [size, setSize] = useState<WindowSize>({ width: 0, height: 0 });
    useEffect(() => {
        const observer = new ResizeObserver(() =>
            setSize({ width: element.clientWidth, height: element.clientHeight }),
        );
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const returnFocus = useEffectEvent((covered: HTMLElement, opener: HTMLElement | null) => {
        (findReturnFocus?.(covered) ?? opener)?.focus({ preventScroll: true });
    });
    // inert にした欄の中にフォーカスが残ると、ページの先頭へ飛ぶ。後片付けは、まだこの面があり、
    // フォーカスの場所が分かるうちに行う。
    useLayoutEffect(() => {
        if (!covered) return;
        const active = document.activeElement;
        const opener = active instanceof HTMLElement && covered.contains(active) ? active : null;
        covered.inert = true;
        if (opener) closeButtonRef.current?.focus({ preventScroll: true });
        // 面と一緒に出て一緒に消えるもの（手送りなど）も含む。
        const place = element.parentElement ?? element;
        return () => {
            const focusInside = place.contains(document.activeElement);
            covered.inert = false;
            if (focusInside) returnFocus(covered, opener);
        };
    }, [covered, element]);
    return createPortal(
        <section
            data-docked-window
            className={cn(
                cardVariants({ elevation: "raised" }),
                "absolute inset-0 flex flex-col overflow-hidden",
            )}
        >
            <div
                className={cn(
                    "flex items-center justify-between border-b border-border bg-muted px-3 py-2",
                    headerClassName,
                )}
            >
                <WindowTitle title={title} />
                <CloseIconButton
                    ref={closeButtonRef}
                    className={FLOATING_CLOSE_BUTTON_CLASS}
                    onClick={onClose}
                />
            </div>
            <div className={cn("min-h-0 flex-1", bodyClassName)}>
                {typeof children === "function" ? children(size) : children}
            </div>
        </section>,
        element,
    );
}

function DraggableWindow({
    title,
    onClose,
    initialPosition,
    initialSize,
    minWidth,
    minHeight,
    open,
    host,
    headerClassName,
    bodyClassName,
    children,
}: Omit<FloatingWindowProps, "open" | "findReturnFocus"> & { open: boolean }): ReactElement | null {
    const [initial] = useState(() =>
        host
            ? geometryOverHost(host.element.getBoundingClientRect(), initialSize.height)
            : { position: initialPosition, size: initialSize },
    );
    const { geometry, handlers } = useDraggableWindow(initial.position, initial.size, {
        minWidth: Math.min(minWidth, initial.size.width),
        minHeight: Math.min(minHeight, initial.size.height),
        open,
    });
    const { position, size } = geometry;
    const { onMoveStart, createResizeHandler } = handlers;
    useCloseOnEscape(open, onClose);

    if (!open) return null;

    return (
        <div
            className={cn(
                cardVariants({ elevation: "floating" }),
                "fixed z-window flex flex-col overflow-hidden",
            )}
            style={{
                left: position.x,
                top: position.y,
                width: size.width,
                height: size.height,
            }}
        >
            <div
                className={cn(
                    "flex cursor-move select-none items-center justify-between border-b border-border bg-muted px-3 py-2",
                    headerClassName,
                )}
                onMouseDown={onMoveStart}
                role="toolbar"
                aria-label={t("uiMisc.floatingWindow.dragHandleLabel")}
            >
                <WindowTitle title={title} />
                {/* 帯が bg-muted なので hover は一段濃い色にする。押せる範囲は 32x24px（文字の「✕」の頃と同じ）。 */}
                <CloseIconButton
                    className={FLOATING_CLOSE_BUTTON_CLASS}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={onClose}
                />
            </div>

            <div className={cn("min-h-0 flex-1", bodyClassName)}>
                {typeof children === "function" ? children(size) : children}
            </div>

            {/* マウスで大きさを変えるためのつまみ。キーボードでは操作しないので読み上げから外す。 */}
            <div
                className="absolute top-0 left-3 right-3 cursor-ns-resize"
                style={{ height: EDGE_HANDLE_SIZE }}
                onMouseDown={createResizeHandler("resize-n")}
                aria-hidden="true"
            />
            <div
                className="absolute bottom-0 left-3 right-3 cursor-ns-resize"
                style={{ height: EDGE_HANDLE_SIZE }}
                onMouseDown={createResizeHandler("resize-s")}
                aria-hidden="true"
            />
            <div
                className="absolute left-0 top-3 bottom-3 cursor-ew-resize"
                style={{ width: EDGE_HANDLE_SIZE }}
                onMouseDown={createResizeHandler("resize-w")}
                aria-hidden="true"
            />
            <div
                className="absolute right-0 top-3 bottom-3 cursor-ew-resize"
                style={{ width: EDGE_HANDLE_SIZE }}
                onMouseDown={createResizeHandler("resize-e")}
                aria-hidden="true"
            />
            <div
                className="absolute left-0 top-0 h-3 w-3 cursor-nwse-resize"
                onMouseDown={createResizeHandler("resize-nw")}
                aria-hidden="true"
            >
                <div className="absolute left-1 top-1 h-2 w-2 border-l-2 border-t-2 border-wafuu-sumi-light opacity-50" />
            </div>
            <div
                className="absolute right-0 top-0 h-3 w-3 cursor-nesw-resize"
                onMouseDown={createResizeHandler("resize-ne")}
                aria-hidden="true"
            >
                <div className="absolute right-1 top-1 h-2 w-2 border-r-2 border-t-2 border-wafuu-sumi-light opacity-50" />
            </div>
            <div
                className="absolute left-0 bottom-0 h-3 w-3 cursor-nesw-resize"
                onMouseDown={createResizeHandler("resize-sw")}
                aria-hidden="true"
            >
                <div className="absolute left-1 bottom-1 h-2 w-2 border-l-2 border-b-2 border-wafuu-sumi-light opacity-50" />
            </div>
            <div
                className="absolute right-0 bottom-0 h-3 w-3 cursor-nwse-resize"
                onMouseDown={createResizeHandler("resize-se")}
                aria-hidden="true"
            >
                <div className="absolute right-1 bottom-1 h-2 w-2 border-r-2 border-b-2 border-wafuu-sumi-light opacity-50" />
            </div>
        </div>
    );
}
