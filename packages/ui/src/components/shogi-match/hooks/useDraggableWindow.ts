/**
 * ドラッグ・リサイズ可能なウィンドウの状態管理フック
 *
 * position と size を useReducer で統合し、
 * mousemove/mouseup グローバルリスナーを内包する。
 */
import { useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef } from "react";

interface Position {
    x: number;
    y: number;
}

interface Size {
    width: number;
    height: number;
}

type DragMode =
    | "none"
    | "move"
    | "resize-n"
    | "resize-s"
    | "resize-e"
    | "resize-w"
    | "resize-ne"
    | "resize-nw"
    | "resize-se"
    | "resize-sw";

export interface WindowGeometry {
    position: Position;
    size: Size;
}

interface WindowState extends WindowGeometry {
    /** 最後に置き場所から決めた大きさ。これより広い下限は、縮める向きに動かしたときに窓が跳ねるので使わない。 */
    placedSize: Size;
    /** 利用者が動かすか大きさを変えたか。 */
    adjusted: boolean;
}

type GeometryAction =
    | { type: "PLACE"; geometry: WindowGeometry }
    | { type: "MOVE"; position: Position }
    | { type: "RESIZE_SIZE"; size: Size }
    | { type: "RESIZE_BOTH"; position: Position; size: Size };

function geometryReducer(state: WindowState, action: GeometryAction): WindowState {
    switch (action.type) {
        case "PLACE":
            return state.adjusted
                ? { ...state, ...fitToViewport(state) }
                : placedState(action.geometry);
        case "MOVE":
            return { ...state, position: action.position, adjusted: true };
        case "RESIZE_SIZE":
            return { ...state, size: action.size, adjusted: true };
        case "RESIZE_BOTH":
            return { ...state, position: action.position, size: action.size, adjusted: true };
    }
}

/** 画面に収まる位置と大きさ。画面より大きい窓は縮め、外に出る分は内側へ戻す。 */
function fitToViewport({ position, size }: WindowGeometry): WindowGeometry {
    const width = Math.min(size.width, window.innerWidth);
    const height = Math.min(size.height, window.innerHeight);
    return {
        position: {
            x: Math.max(0, Math.min(position.x, window.innerWidth - width)),
            y: Math.max(0, Math.min(position.y, window.innerHeight - height)),
        },
        size: { width, height },
    };
}

function placedState(geometry: WindowGeometry): WindowState {
    return { ...fitToViewport(geometry), placedSize: geometry.size, adjusted: false };
}

interface DraggableWindowHandlers {
    onMoveStart: (e: React.MouseEvent) => void;
    createResizeHandler: (mode: DragMode) => (e: React.MouseEvent) => void;
}

interface UseDraggableWindowOptions {
    minWidth: number;
    minHeight: number;
    /** 置き場所にする要素。替わったら置き直す。 */
    anchor?: HTMLElement | null;
    /** ウィンドウが開いているか（false の場合リスナーを登録しない） */
    open?: boolean;
}

/**
 * @param getPlacement 窓の置き場所を測って返す。開くとき・画面の大きさが変わったとき・`anchor` が替わった
 * ときに呼び、利用者が動かした窓には使わない。
 */
export function useDraggableWindow(
    getPlacement: (anchor: HTMLElement | null) => WindowGeometry,
    options: UseDraggableWindowOptions,
): { geometry: WindowGeometry; handlers: DraggableWindowHandlers } {
    const { anchor = null, open = true } = options;

    const [geometry, dispatch] = useReducer(geometryReducer, undefined, () =>
        placedState(getPlacement(anchor)),
    );
    const minWidth = Math.min(options.minWidth, geometry.placedSize.width);
    const minHeight = Math.min(options.minHeight, geometry.placedSize.height);

    const dragMode = useRef<DragMode>("none");
    const dragStart = useRef<Position>({ x: 0, y: 0 });
    const initialPositionRef = useRef<Position>({ x: 0, y: 0 });
    const initialSizeRef = useRef<Size>({ width: 0, height: 0 });
    // 最新のジオメトリを参照するためのref（useEffect のクロージャ問題回避）
    const geometryRef = useRef(geometry);
    geometryRef.current = geometry;

    const onMoveStart = (e: React.MouseEvent) => {
        e.preventDefault();
        dragMode.current = "move";
        dragStart.current = { x: e.clientX, y: e.clientY };
        initialPositionRef.current = { ...geometryRef.current.position };
    };

    const createResizeHandler = (mode: DragMode) => (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragMode.current = mode;
        dragStart.current = { x: e.clientX, y: e.clientY };
        initialPositionRef.current = { ...geometryRef.current.position };
        initialSizeRef.current = { ...geometryRef.current.size };
    };

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (dragMode.current === "none") return;

            const deltaX = e.clientX - dragStart.current.x;
            const deltaY = e.clientY - dragStart.current.y;
            const { size, position } = geometryRef.current;

            if (dragMode.current === "move") {
                const newX = initialPositionRef.current.x + deltaX;
                const newY = initialPositionRef.current.y + deltaY;
                const maxX = window.innerWidth - size.width;
                const maxY = window.innerHeight - size.height;
                dispatch({
                    type: "MOVE",
                    position: {
                        x: Math.max(0, Math.min(newX, maxX)),
                        y: Math.max(0, Math.min(newY, maxY)),
                    },
                });
            } else if (dragMode.current === "resize-e") {
                const newWidth = initialSizeRef.current.width + deltaX;
                const maxWidth = window.innerWidth - position.x;
                dispatch({
                    type: "RESIZE_SIZE",
                    size: {
                        ...size,
                        width: Math.max(minWidth, Math.min(newWidth, maxWidth)),
                    },
                });
            } else if (dragMode.current === "resize-w") {
                const newX = initialPositionRef.current.x + deltaX;
                const maxX = initialPositionRef.current.x + initialSizeRef.current.width - minWidth;
                const clampedX = Math.max(0, Math.min(newX, maxX));
                const clampedWidth =
                    initialPositionRef.current.x + initialSizeRef.current.width - clampedX;
                dispatch({
                    type: "RESIZE_BOTH",
                    size: { ...size, width: Math.max(minWidth, clampedWidth) },
                    position: { ...position, x: clampedX },
                });
            } else if (dragMode.current === "resize-s") {
                const newHeight = initialSizeRef.current.height + deltaY;
                const maxHeight = window.innerHeight - position.y;
                dispatch({
                    type: "RESIZE_SIZE",
                    size: {
                        ...size,
                        height: Math.max(minHeight, Math.min(newHeight, maxHeight)),
                    },
                });
            } else if (dragMode.current === "resize-n") {
                const newY = initialPositionRef.current.y + deltaY;
                const maxY =
                    initialPositionRef.current.y + initialSizeRef.current.height - minHeight;
                const clampedY = Math.max(0, Math.min(newY, maxY));
                const clampedHeight =
                    initialPositionRef.current.y + initialSizeRef.current.height - clampedY;
                dispatch({
                    type: "RESIZE_BOTH",
                    size: { ...size, height: Math.max(minHeight, clampedHeight) },
                    position: { ...position, y: clampedY },
                });
            } else if (dragMode.current === "resize-se") {
                const newWidth = initialSizeRef.current.width + deltaX;
                const newHeight = initialSizeRef.current.height + deltaY;
                const maxWidth = window.innerWidth - position.x;
                const maxHeight = window.innerHeight - position.y;
                dispatch({
                    type: "RESIZE_SIZE",
                    size: {
                        width: Math.max(minWidth, Math.min(newWidth, maxWidth)),
                        height: Math.max(minHeight, Math.min(newHeight, maxHeight)),
                    },
                });
            } else if (dragMode.current === "resize-ne") {
                const newWidth = initialSizeRef.current.width + deltaX;
                const newY = initialPositionRef.current.y + deltaY;
                const maxWidth = window.innerWidth - position.x;
                const clampedWidth = Math.max(minWidth, Math.min(newWidth, maxWidth));
                const maxY =
                    initialPositionRef.current.y + initialSizeRef.current.height - minHeight;
                const clampedY = Math.max(0, Math.min(newY, maxY));
                const clampedHeight =
                    initialPositionRef.current.y + initialSizeRef.current.height - clampedY;
                dispatch({
                    type: "RESIZE_BOTH",
                    size: { width: clampedWidth, height: Math.max(minHeight, clampedHeight) },
                    position: { ...position, y: clampedY },
                });
            } else if (dragMode.current === "resize-sw") {
                const newX = initialPositionRef.current.x + deltaX;
                const newHeight = initialSizeRef.current.height + deltaY;
                const maxX = initialPositionRef.current.x + initialSizeRef.current.width - minWidth;
                const clampedX = Math.max(0, Math.min(newX, maxX));
                const clampedWidth =
                    initialPositionRef.current.x + initialSizeRef.current.width - clampedX;
                const maxHeight = window.innerHeight - position.y;
                dispatch({
                    type: "RESIZE_BOTH",
                    size: {
                        width: Math.max(minWidth, clampedWidth),
                        height: Math.max(minHeight, Math.min(newHeight, maxHeight)),
                    },
                    position: { ...position, x: clampedX },
                });
            } else if (dragMode.current === "resize-nw") {
                const newX = initialPositionRef.current.x + deltaX;
                const newY = initialPositionRef.current.y + deltaY;
                const maxX = initialPositionRef.current.x + initialSizeRef.current.width - minWidth;
                const clampedX = Math.max(0, Math.min(newX, maxX));
                const clampedWidth =
                    initialPositionRef.current.x + initialSizeRef.current.width - clampedX;
                const maxY =
                    initialPositionRef.current.y + initialSizeRef.current.height - minHeight;
                const clampedY = Math.max(0, Math.min(newY, maxY));
                const clampedHeight =
                    initialPositionRef.current.y + initialSizeRef.current.height - clampedY;
                dispatch({
                    type: "RESIZE_BOTH",
                    size: {
                        width: Math.max(minWidth, clampedWidth),
                        height: Math.max(minHeight, clampedHeight),
                    },
                    position: { x: clampedX, y: clampedY },
                });
            }
        };

        const handleMouseUp = () => {
            dragMode.current = "none";
        };

        if (open) {
            document.addEventListener("mousemove", handleMouseMove);
            document.addEventListener("mouseup", handleMouseUp);
        }

        return () => {
            document.removeEventListener("mousemove", handleMouseMove);
            document.removeEventListener("mouseup", handleMouseUp);
        };
    }, [open, minWidth, minHeight]);

    const place = useEffectEvent((anchor: HTMLElement | null) =>
        dispatch({ type: "PLACE", geometry: getPlacement(anchor) }),
    );
    // 閉じている間に置き場所が動くので、開くたびに測り直す。前の位置が一瞬見えないよう、描く前に行う。
    useLayoutEffect(() => {
        if (!open) return;
        const update = () => place(anchor);
        update();
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, [open, anchor]);

    return {
        geometry,
        handlers: { onMoveStart, createResizeHandler },
    };
}
