import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DragOrigin, DragPayload, DropTarget } from "./types";
import { usePieceDnd } from "./usePieceDnd";

// 当たり判定は elementFromPoint を使う（jsdom に無い）ので、離した先を試験の側で決める。
let target: DropTarget | null = null;
/** 座標ごとに離した先を変える試験で、`target` の代わりに使う */
let targetAt: ((x: number, y: number) => DropTarget | null) | null = null;
vi.mock("./hitDetection", () => ({
    getDropTarget: (x: number, y: number) => (targetAt ? targetAt(x, y) : target),
    dropTargetEquals: (a: unknown, b: unknown) => a === b,
}));

const ORIGIN: DragOrigin = { type: "board", square: "7g" };
const PAYLOAD: DragPayload = { owner: "sente", pieceType: "P", isPromoted: false };
const POINTER_ID = 1;

/** 入力の時刻。event.timeStamp に入れる */
let now = 0;

const pointerEvent = (
    type: string,
    clientX: number,
    clientY: number,
    shiftKey = false,
): PointerEvent => {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY, shiftKey });
    Object.defineProperties(event, { pointerId: { value: POINTER_ID }, timeStamp: { value: now } });
    return event as PointerEvent;
};

const click = (element: Element) => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "timeStamp", { value: now });
    element.dispatchEvent(event);
};

/** 盤のマスに見立てたボタン。click が届いた回数を数える。 */
const addButton = () => {
    const button = document.createElement("button");
    const piece = document.createElement("span");
    button.append(piece);
    document.body.append(button);
    const onClick = vi.fn();
    button.addEventListener("click", onClick);
    return { button, piece, onClick };
};

beforeEach(() => {
    now = 1_000;
    target = null;
    targetAt = null;
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

function setup(options: Parameters<typeof usePieceDnd>[0] = {}) {
    const hook = renderHook((changed: Parameters<typeof usePieceDnd>[0]) =>
        usePieceDnd({ ...options, ...changed }),
    );
    const source = addButton();
    const other = addButton();

    /** 駒（ボタンの中の要素）を押す */
    const press = (pointerType = "mouse") => {
        act(() => {
            hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                pointerId: POINTER_ID,
                isPrimary: true,
                pointerType,
                clientX: 0,
                clientY: 0,
                target: source.piece,
            } as unknown as PointerEvent);
        });
    };
    /** 押して、スロップを超えるまで動かす＝ドラッグ開始 */
    const startDrag = (pointerType?: string) => {
        press(pointerType);
        act(() => {
            document.dispatchEvent(pointerEvent("pointermove", 40, 40));
        });
    };
    const endDrag = () => {
        act(() => {
            document.dispatchEvent(pointerEvent("pointerup", 40, 40));
        });
    };
    return { hook, source, other, press, startDrag, endDrag };
}

describe("usePieceDnd: ドラッグ直後の click", () => {
    it("ドラッグを終えた直後にドラッグ元へ届く click は、盤のハンドラへ届かない", () => {
        const t = setup();
        t.startDrag();
        expect(t.hook.result.current.state.isDragging).toBe(true);
        t.endDrag();
        expect(t.hook.result.current.state.isDragging).toBe(false);

        click(t.source.button);
        expect(t.source.onClick).not.toHaveBeenCalled();

        // 捨てるのは 1 回だけ。続けて押した click は届く。
        click(t.source.button);
        expect(t.source.onClick).toHaveBeenCalledTimes(1);
    });

    it("掴んでいる間に局面が変わってやめたドラッグの click も、変わった局面の駒を選ばない", () => {
        const onDrop = vi.fn();
        const t = setup({ onDrop, positionKey: "before" });
        t.startDrag();
        t.hook.rerender({ positionKey: "after" });
        expect(t.hook.result.current.state.isDragging).toBe(false);
        t.endDrag();
        click(t.source.button);
        expect(t.source.onClick).not.toHaveBeenCalled();
        expect(onDrop).not.toHaveBeenCalled();
    });

    it("click が pointerup とは別のタスクで届いても捨てる", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const t = setup();
        t.startDrag();
        t.endDrag();

        // タスクを 1 つまたぎ、少し時間も進める（タッチの長押しドラッグの後の click を想定）。
        await vi.advanceTimersByTimeAsync(50);
        now += 50;

        // 駒（ボタンの中の要素）に届いた click も、ドラッグ元のボタンへの click として扱う。
        click(t.source.piece);
        expect(t.source.onClick).not.toHaveBeenCalled();
    });

    it("ドロップの描画に時間がかかって click の処理が遅れても捨てる", () => {
        const t = setup();
        t.startDrag();
        t.endDrag();

        vi.spyOn(performance, "now").mockReturnValue(performance.now() + 10_000);
        click(t.source.button);
        expect(t.source.onClick).not.toHaveBeenCalled();
    });

    it("click を伴わずに終わったドラッグの後、時間が経ってからのクリックは届く", () => {
        const t = setup();
        t.startDrag();
        t.endDrag();

        now += 1_000;
        click(t.source.button);

        expect(t.source.onClick).toHaveBeenCalledTimes(1);
    });

    it("ドラッグ直後でも、別の要素へのクリックは届く", () => {
        const t = setup();
        t.startDrag();
        t.endDrag();

        click(t.other.button);
        expect(t.other.onClick).toHaveBeenCalledTimes(1);

        // 別の要素を押した時点で「ドラッグ由来の click 待ち」は終わり。ドラッグ元も普通に押せる。
        click(t.source.button);
        expect(t.source.onClick).toHaveBeenCalledTimes(1);
    });

    it("ドラッグにならなかった押下（クリック）の click は捨てない", () => {
        const t = setup();
        act(() => {
            t.hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                pointerId: POINTER_ID,
                isPrimary: true,
                pointerType: "mouse",
                clientX: 0,
                clientY: 0,
                target: t.source.piece,
            } as unknown as PointerEvent);
            document.dispatchEvent(pointerEvent("pointerup", 0, 0));
        });

        click(t.source.button);

        expect(t.source.onClick).toHaveBeenCalledTimes(1);
    });
});

describe("usePieceDnd: 描画を待たずに離したとき", () => {
    /** 40 の所で掴み上げ、描画が 1 度も走らないうちに `x` まで引いて離す */
    const dropBeforePaint = (x: number, options: { shiftKey?: boolean } = {}) => {
        vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
        targetAt = (at) => {
            if (at <= 40) return { type: "board", square: "3h" };
            return at <= 100 ? { type: "board", square: "4h" } : null;
        };
        const onDrop = vi.fn();
        const hook = renderHook(() => usePieceDnd({ onDrop }));
        act(() => {
            hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                pointerId: POINTER_ID,
                isPrimary: true,
                pointerType: "mouse",
                clientX: 0,
                clientY: 0,
                target: addButton().piece,
            } as unknown as PointerEvent);
            document.dispatchEvent(pointerEvent("pointermove", 40, 0));
            document.dispatchEvent(pointerEvent("pointermove", x, 0));
            document.dispatchEvent(pointerEvent("pointerup", x, 0, options.shiftKey));
        });
        return onDrop;
    };

    it("途中で通ったマスではなく、離したマスに落とす", () => {
        expect(dropBeforePaint(100)).toHaveBeenCalledExactlyOnceWith({
            origin: ORIGIN,
            payload: PAYLOAD,
            target: { type: "board", square: "4h" },
        });
    });

    it("盤の外で離したら、途中で通ったマスに落とさない", () => {
        expect(dropBeforePaint(200)).not.toHaveBeenCalled();
    });

    it("離したときに Shift を押していれば、成った駒として落とす", () => {
        expect(dropBeforePaint(100, { shiftKey: true })).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ payload: { ...PAYLOAD, isPromoted: true } }),
        );
    });
});

describe("usePieceDnd: ドロップの結果で無効になったとき", () => {
    it("その直後にドラッグ元へ届く click も捨てる", () => {
        const source = addButton();
        const hook = renderHook(() => {
            const [disabled, setDisabled] = useState(false);
            return usePieceDnd({
                disabled,
                config: { outsideAreaBehavior: "delete" },
                onDrop: () => setDisabled(true),
            });
        });
        target = { type: "delete" };
        act(() => {
            hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                pointerId: POINTER_ID,
                isPrimary: true,
                pointerType: "mouse",
                clientX: 0,
                clientY: 0,
                target: source.piece,
            } as unknown as PointerEvent);
            document.dispatchEvent(pointerEvent("pointermove", 40, 40));
        });
        act(() => {
            document.dispatchEvent(pointerEvent("pointerup", 40, 40));
        });
        click(source.button);
        expect(source.onClick).not.toHaveBeenCalled();
        click(source.button);
        expect(source.onClick).toHaveBeenCalledTimes(1);
    });
});

describe("usePieceDnd: 指の長押し", () => {
    const setupTouch = () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const { hook, source } = setup();
        const press = () =>
            act(() => {
                hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                    pointerId: POINTER_ID,
                    isPrimary: true,
                    pointerType: "touch",
                    clientX: 0,
                    clientY: 0,
                    target: source.piece,
                } as unknown as PointerEvent);
            });
        /** 画面の送りと長押しのメニューが止められたか */
        const blocked = () =>
            ["touchmove", "contextmenu"].map((type) => {
                const event = new Event(type, { bubbles: true, cancelable: true });
                source.piece.dispatchEvent(event);
                return event.defaultPrevented;
            });
        const hold = () => act(() => vi.advanceTimersByTime(300));
        return {
            hook,
            press,
            hold,
            blocked,
            isDragging: () => hook.result.current.state.isDragging,
        };
    };

    it("掴むまでは画面の送りを妨げず、掴んでいる間だけ止める", () => {
        const t = setupTouch();
        t.press();
        expect(t.isDragging()).toBe(false);
        expect(t.blocked()).toEqual([false, false]);
        t.hold();
        expect(t.isDragging()).toBe(true);
        expect(t.blocked()).toEqual([true, true]);
        act(() => {
            document.dispatchEvent(pointerEvent("pointerup", 0, 0));
        });
        expect(t.blocked()).toEqual([false, false]);
    });

    it("長押しの前に指を動かしたら、画面の送りとみなして掴まない", () => {
        const t = setupTouch();
        t.press();
        act(() => {
            document.dispatchEvent(pointerEvent("pointermove", 0, 30));
        });
        t.hold();
        expect(t.isDragging()).toBe(false);
    });
});

describe("usePieceDnd: ペン", () => {
    it("画面を送れる盤では、すぐ動かしても掴まず、長押しで掴む", () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const t = setup();
        t.startDrag("pen");
        act(() => vi.advanceTimersByTime(300));
        expect(t.hook.result.current.state.isDragging).toBe(false);
        t.press("pen");
        act(() => vi.advanceTimersByTime(300));
        expect(t.hook.result.current.state.isDragging).toBe(true);
    });

    it("画面を送らせない盤では、動かすとすぐ掴む", () => {
        const t = setup({ config: { penLongPress: false } });
        t.startDrag("pen");
        expect(t.hook.result.current.state.isDragging).toBe(true);
    });
});

describe("usePieceDnd: Esc", () => {
    const pressKey = (key: string) => {
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
        act(() => {
            document.body.dispatchEvent(event);
        });
        return event;
    };
    /** document の capture で Esc を受けて閉じるダイアログ */
    const openDialog = () => {
        const close = vi.fn();
        document.addEventListener("keydown", close, { capture: true, once: true });
        return close;
    };

    it.each(["掴んだ後", "掴むのを待つ間"])(
        "%sに押すと、離しても落とさず、離したときの click で駒を選ばない",
        (when) => {
            target = { type: "board", square: "7f" };
            const [onDrop, onCancel, close] = [vi.fn(), vi.fn(), openDialog()];
            const t = setup({ onDrop, onCancel });
            (when === "掴んだ後" ? t.startDrag : t.press)();
            expect(pressKey("Escape").defaultPrevented).toBe(true);
            expect(t.hook.result.current.state.isDragging).toBe(false);
            expect(onCancel).toHaveBeenCalledExactlyOnceWith(ORIGIN, "escape");
            expect(close).not.toHaveBeenCalled();
            act(() => {
                document.dispatchEvent(pointerEvent("pointermove", 80, 80));
            });
            now += 5_000;
            t.endDrag();
            expect(onDrop).not.toHaveBeenCalled();
            click(t.source.button);
            expect(t.source.onClick).not.toHaveBeenCalled();
            // やめた後の Esc は、ダイアログに届く
            pressKey("Escape");
            expect(close).toHaveBeenCalledOnce();
        },
    );

    it("掴んでいる間のほかのキーと、クリックで終わった後の Esc は止めない", () => {
        const t = setup();
        t.startDrag();
        expect(pressKey("Shift").defaultPrevented).toBe(false);
        expect(t.hook.result.current.state.isDragging).toBe(true);
        t.endDrag();
        t.press();
        t.endDrag();
        expect(pressKey("Escape").defaultPrevented).toBe(false);
    });
});

describe("usePieceDnd: cleanup", () => {
    it("動かし始める前にやめたら、そのあと動かしてもドラッグが始まらない", () => {
        const t = setup();
        act(() => {
            t.hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                pointerId: POINTER_ID,
                isPrimary: true,
                pointerType: "mouse",
                clientX: 0,
                clientY: 0,
                target: t.source.piece,
            } as unknown as PointerEvent);
            t.hook.result.current.cleanup();
            document.dispatchEvent(pointerEvent("pointermove", 100, 100));
        });
        expect(t.hook.result.current.state.isDragging).toBe(false);
    });
});

describe("usePieceDnd: disabled", () => {
    it("無効のときは、押して動かしてもドラッグが始まらない", () => {
        const t = setup({ disabled: true });
        t.startDrag();
        expect(t.hook.result.current.state.isDragging).toBe(false);

        t.endDrag();
        click(t.source.button);
        expect(t.source.onClick).toHaveBeenCalledTimes(1);
    });

    it("掴んでいる間に無効になったら、ドラッグをやめて有効に戻しても続けない", () => {
        const onStart = vi.fn();
        const onDrop = vi.fn();
        const hook = renderHook(({ disabled }) => usePieceDnd({ disabled, onStart, onDrop }), {
            initialProps: { disabled: false },
        });
        const { piece } = addButton();
        act(() => {
            hook.result.current.startDrag(ORIGIN, PAYLOAD, {
                pointerId: POINTER_ID,
                isPrimary: true,
                pointerType: "mouse",
                clientX: 0,
                clientY: 0,
                target: piece,
            } as unknown as PointerEvent);
        });
        expect(onStart).not.toHaveBeenCalled();
        act(() => {
            document.dispatchEvent(pointerEvent("pointermove", 40, 40));
        });
        expect(onStart).toHaveBeenCalledExactlyOnceWith(ORIGIN);

        hook.rerender({ disabled: true });
        expect(hook.result.current.state.isDragging).toBe(false);
        hook.rerender({ disabled: false });
        act(() => {
            document.dispatchEvent(pointerEvent("pointerup", 40, 40));
        });
        expect(onDrop).not.toHaveBeenCalled();
    });
});
