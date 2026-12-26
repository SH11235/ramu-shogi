import type { BookProgress } from "@shogi/book-client";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import type { AfterOpen } from "./afterOpen";
import { OpenNotices } from "./OpenNotices";

const NOTHING: AfterOpen = { different: false, inherit: null, offersStore: false, given: null };
const STORE = "次も開けるようにブラウザに残す (4.0 GB)";

function show(after: Partial<AfterOpen>) {
    const inherit = vi.fn(async () => 5);
    const store = vi.fn(async (_onProgress: (progress: BookProgress) => void) => undefined);
    const notify = vi.fn();
    const openImage = vi.fn();
    const opened = { ...NOTHING, ...after };
    let view = startView({ start: "S", startPly: 0, moves: ["2g2f"] });
    const viewer = () =>
        ({
            view,
            book: { id: "b", bytes: 4 * 2 ** 30, additions: { inherit }, store },
            after: opened,
            actions: { notify, openImage },
        }) as unknown as BookViewer;
    const notices = (hidden: boolean) => (
        <BookViewerContext value={viewer()}>
            <OpenNotices hidden={hidden} />
        </BookViewerContext>
    );
    const { rerender, unmount } = render(notices(false));
    const comeBack = () => {
        unmount();
        render(notices(false));
    };
    return {
        inherit,
        store,
        notify,
        openImage,
        comeBack,
        hide: (hidden: boolean) => rerender(notices(hidden)),
        step() {
            view = { ...view, ply: view.ply + 1 };
            rerender(notices(false));
        },
    };
}

const press = async (name: string) =>
    act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("開いた後の知らせ", () => {
    it("足した手の引き継ぎを先に尋ね、済んだらブラウザに残すかを尋ねる", async () => {
        const { inherit, store, notify } = show({
            different: true,
            inherit: { from: "a", moves: 5 },
            offersStore: true,
        });
        expect(screen.getByRole("status").textContent).toContain("前と違うファイル");
        expect(screen.queryByRole("button", { name: STORE })).toBeNull();
        expect(notify).not.toHaveBeenCalled();

        await press("前の足した手 5 を引き継ぐ");
        expect(inherit).toHaveBeenCalledWith("a");
        await press(STORE);
        expect(store).toHaveBeenCalled();
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("× で閉じると、尋ねたことはせずに次を出す", async () => {
        const { inherit, store } = show({
            different: true,
            inherit: { from: "a", moves: 5 },
            offersStore: true,
        });
        await press("閉じる");
        await press("閉じる");
        expect(screen.queryByRole("status")).toBeNull();
        expect(inherit).not.toHaveBeenCalled();
        expect(store).not.toHaveBeenCalled();
    });

    it("引き継ぐ手が無ければ、違うファイルだったことは消える知らせで出す", () => {
        const { notify } = show({ different: true });
        expect(notify).toHaveBeenCalledWith({ message: "前と違うファイル" });
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("写している割合を出し、閉じても写し続けて、失敗したら知らせる", async () => {
        const { store, notify } = show({ offersStore: true });
        let fail: (error: Error) => void = () => undefined;
        store.mockImplementationOnce(
            (onProgress) =>
                new Promise((_, reject) => {
                    onProgress({ done: 1, total: 4 });
                    fail = reject;
                }),
        );
        await press(STORE);
        expect(screen.getByRole("status").textContent).toContain("ブラウザに残している 25%");
        await press("閉じる");
        expect(screen.queryByRole("status")).toBeNull();
        await act(async () => fail(new Error("closed")));
        const [{ message, action }] = notify.mock.calls[0];
        expect(message).toBe("ブラウザに残せなかった");
        await act(async () => action.onSelect());
        expect(store).toHaveBeenCalledTimes(2);
    });

    it("手を進めたら、残すかの問いはしまい、引き継ぎの問いは残す", () => {
        const { step } = show({
            different: true,
            inherit: { from: "a", moves: 5 },
            offersStore: true,
        });
        step();
        expect(screen.getByRole("button", { name: "前の足した手 5 を引き継ぐ" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("ほかの知らせの間は隠れ、終わったら、まだ答えていないものから出す", async () => {
        const { hide } = show({
            different: true,
            inherit: { from: "a", moves: 5 },
            offersStore: true,
        });
        await press("閉じる");
        hide(true);
        expect(screen.queryByRole("status")).toBeNull();
        hide(false);
        expect(screen.getByRole("button", { name: STORE })).toBeTruthy();
    });

    it("開く前に渡された棋譜と画像を、一度だけ知らせて開く", () => {
        const image = new File([], "a.png");
        const { notify, openImage, comeBack } = show({
            given: { message: "24手の棋譜を読んだ", image },
            offersStore: true,
        });
        comeBack();
        expect(notify).toHaveBeenCalledTimes(1);
        expect(notify).toHaveBeenCalledWith({ message: "24手の棋譜を読んだ" });
        expect(openImage).toHaveBeenCalledTimes(1);
        expect(openImage).toHaveBeenCalledWith(image);
        expect(screen.queryByRole("status")).toBeNull();
    });
});
