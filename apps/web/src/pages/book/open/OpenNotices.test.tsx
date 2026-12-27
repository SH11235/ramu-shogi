import type { BookErrorCode, BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import type { AfterOpen } from "./afterOpen";
import { OpenNotices } from "./OpenNotices";

const NOTHING: AfterOpen = {
    different: false,
    inherit: null,
    left: null,
    unstored: null,
    offersStore: false,
    given: null,
};
const STORE = "次も開けるようにブラウザに残す (4.0 GB)";

function show(after: Partial<AfterOpen>) {
    const client = {};
    const inherit = vi.fn(async () => 5);
    const store = vi.fn(async (_onProgress: (progress: BookProgress) => void) => undefined);
    const notify = vi.fn();
    const openImage = vi.fn();
    const returnTo = vi.fn();
    let failure: BookErrorCode | null = null;
    const opened = { ...NOTHING, ...after };
    let view = startView({ start: "S", startPly: 0, moves: ["2g2f"] });
    const viewer = () =>
        ({
            client,
            view,
            failure,
            book: { id: "b", bytes: 4 * 2 ** 30, additions: { inherit }, store },
            after: opened,
            actions: { notify, openImage, returnTo },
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
        returnTo,
        comeBack,
        hide: (hidden: boolean) => rerender(notices(hidden)),
        breakDown(code: BookErrorCode) {
            failure = code;
            rerender(notices(false));
        },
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
        expect(screen.getByRole("status").textContent).toContain("前と違うファイルです");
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
        expect(notify).toHaveBeenCalledWith({ message: "前と違うファイルです" });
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
        expect(screen.getByRole("status").textContent).toContain("ブラウザに残しています 25%");
        await press("閉じる");
        expect(screen.queryByRole("status")).toBeNull();
        await act(async () => fail(new Error("closed")));
        const [{ message, action }] = notify.mock.calls[0];
        expect(message).toBe("ブラウザに残せませんでした");
        await act(async () => action.onSelect());
        expect(store).toHaveBeenCalledTimes(2);
    });

    it("定跡が替わって残せないなら、やり直しは勧めない", async () => {
        const { store, notify } = show({ offersStore: true });
        store.mockRejectedValueOnce(
            Object.assign(new Error(), { name: "BookError", code: "replaced" }),
        );
        await press(STORE);
        expect(notify).toHaveBeenCalledWith({
            message: "定跡ファイルが替わったので、ブラウザに残せません",
            persistent: true,
        });
    });

    it("同じ名前の定跡の手を引き継ぐときは、違うファイルだとは言わない", () => {
        show({ inherit: { from: "a", moves: 5 } });
        expect(screen.getByRole("status").textContent).toBe("前の足した手 5 を引き継ぐ");
    });

    it("残せずに開いた切り出しは、ファイルに保存でき、保存先を選ばなければまた出す", async () => {
        const written = vi.fn();
        const picker = vi
            .fn()
            .mockRejectedValueOnce(new DOMException("", "AbortError"))
            .mockResolvedValue({
                name: "切り出し.ybb",
                createWritable: async () => new WritableStream({ write: written }),
            });
        vi.stubGlobal("showSaveFilePicker", picker);
        const { notify, step } = show({ unstored: new File(["cut"], "a 1手目から.ybb") });
        const text = () => screen.getByRole("status").textContent;
        expect(text()).toContain("ブラウザに残せませんでした");
        step();
        await press("ファイルに保存");
        expect(picker).toHaveBeenCalledWith({ suggestedName: "a 1手目から.ybb" });
        expect(text()).toContain("ブラウザに残せませんでした");
        await press("ファイルに保存");
        await vi.waitFor(() =>
            expect(notify).toHaveBeenCalledWith({
                message: t("bookPage.export.savedAs", { name: "切り出し.ybb" }),
            }),
        );
        expect(written).toHaveBeenCalled();
        expect(screen.queryByRole("status")).toBeNull();
        vi.unstubAllGlobals();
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

    it("開けない定跡だと分かったら、残すかを尋ねない", () => {
        const { breakDown } = show({ offersStore: true });
        breakDown("unsorted");
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("元の定跡に手が残っていれば先に伝え、押すと戻る", async () => {
        const { returnTo } = show({ left: { from: "a", moves: 2 }, offersStore: true });
        expect(screen.getByRole("status").textContent).toContain(
            "書き出した後に足した2手は、元の定跡に残っています",
        );
        await press("元の定跡へ戻る");
        expect(returnTo).toHaveBeenCalledWith("a");
        expect(screen.getByRole("button", { name: STORE })).toBeTruthy();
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
            given: { message: "2手目までを開きました", image },
            offersStore: true,
        });
        comeBack();
        expect(notify).toHaveBeenCalledTimes(1);
        expect(notify).toHaveBeenCalledWith({
            message: "2手目までを開きました",
            persistent: true,
        });
        expect(openImage).toHaveBeenCalledTimes(1);
        expect(openImage).toHaveBeenCalledWith(image);
        expect(screen.queryByRole("status")).toBeNull();
    });
});
