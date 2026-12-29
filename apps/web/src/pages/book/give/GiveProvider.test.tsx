import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred } from "../book-test-support";
import type { Give } from "./context";
import type { GiveTarget } from "./useReceive";

const pickWithInput = vi.hoisted(() => vi.fn());
vi.mock("../open/pickFile", () => ({ pickWithInput }));
vi.mock("../viewer/useOverlay", () => ({ useCloseOnBack: () => undefined }));
const { GiveProvider } = await import("./GiveProvider");
const { GiveRow } = await import("../open/GiveRow");

const KIF = "手合割：平手\n   1 ７六歩(77)\n   2 ３四歩(33)\n";

let clipboard = "";
const readText = vi.fn(async () => clipboard);

function show(surface: Give["surface"] = "popover") {
    const target = {
        openRecord: vi.fn(),
        openImage: vi.fn(),
        openBook: vi.fn(),
        refuse: vi.fn(),
    } satisfies GiveTarget;
    const { unmount } = render(
        <GiveProvider target={target} surface={surface}>
            <GiveRow
                waiting={null}
                failure={null}
                onPlace={() => undefined}
                onChooseFile={() => undefined}
            />
            <button type="button">盤</button>
        </GiveProvider>,
    );
    return { ...target, unmount };
}

function paste(element: Element, text: string) {
    fireEvent.paste(element, { clipboardData: { getData: () => text, files: [] } });
}

const dropped = (file: File, getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>) => ({
    dataTransfer: {
        types: ["Files"],
        items: [{ kind: "file", getAsFile: () => file, getAsFileSystemHandle }],
    },
});

const field = () =>
    screen.findByRole("textbox", { name: "棋譜・局面（KIF・KI2・CSA・SFEN）か画像を貼り付ける" });

beforeEach(() => {
    clipboard = "";
    vi.stubGlobal("navigator", { ...navigator, clipboard: { readText } });
});
afterEach(() => vi.unstubAllGlobals());

describe("棋譜を貼る", () => {
    const press = () => fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
    const open = () => fireEvent.click(screen.getByRole("button", { name: "開く" }));

    it("クリップボードに棋譜があっても、開くを押すまでいまの画面を替えない", async () => {
        const target = show();
        clipboard = KIF;
        press();
        const input = (await field()) as HTMLTextAreaElement;
        await waitFor(() => expect(input.value).toBe(KIF));
        expect(target.openRecord).not.toHaveBeenCalled();

        open();
        await waitFor(() => expect(target.openRecord).toHaveBeenCalled());
        expect(target.openRecord.mock.calls[0][0].line.moves).toEqual(["7g7f", "3c3d"]);
        await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    });

    it("前の写しが入っている欄に貼ると、途中に混ぜずに入れ替える。書き始めた後は混ぜない", async () => {
        show();
        clipboard = KIF;
        press();
        const input = (await field()) as HTMLTextAreaElement;
        await waitFor(() => expect(input.value).toBe(KIF));
        // Enter で開けるように、「開く」へ移っている。そこで貼り直しても、欄に入る。
        const submit = document.activeElement as HTMLButtonElement;
        expect(submit.type).toBe("submit");
        paste(submit, "position startpos moves 2g2f");
        expect(input.value).toBe("position startpos moves 2g2f");
        fireEvent.change(input, { target: { value: "position startpos" } });
        // カーソルの所に入れるのは、ブラウザに任せる。
        paste(input, KIF);
        expect(input.value).toBe("position startpos");
    });

    it("貼ると「開く」に移るので、続けて Enter で開ける。貼った字は消えない", async () => {
        const target = show();
        press();
        const input = (await field()) as HTMLTextAreaElement;
        await act(async () => undefined);
        expect(document.activeElement).toBe(input);
        paste(input, KIF);
        expect(input.value).toBe(KIF);
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "開く" }));
        // ボタンの上の Enter は、ブラウザが click にする。
        fireEvent.click(document.activeElement as HTMLElement);
        await waitFor(() => expect(target.openRecord).toHaveBeenCalled());
    });

    it("棋譜でない写しは欄に入れず、断りも出さない", async () => {
        show("sheet");
        clipboard = "今日の天気";
        press();
        const input = (await field()) as HTMLTextAreaElement;
        await act(async () => undefined);
        expect([input.value, screen.queryByRole("alert")]).toEqual(["", null]);
        expect(screen.getByRole("button", { name: "ファイルを選ぶ" })).toBeTruthy();
    });

    it("書き始めた後に写しが届いても、書いた字を替えない", async () => {
        show();
        let finishReading = (_text: string) => {};
        readText.mockReturnValueOnce(
            new Promise((resolve) => {
                finishReading = resolve;
            }),
        );
        press();
        const input = (await field()) as HTMLTextAreaElement;
        fireEvent.change(input, { target: { value: "position" } });
        await act(async () => finishReading(KIF));
        expect(input.value).toBe("position");
    });

    it.each([
        ["棋譜", () => paste(screen.getByText("盤"), "position startpos moves 2g2f")],
        ["画像", () => fireEvent.click(screen.getByRole("button", { name: "画像から" }))],
    ])("読んでいる間に%sを渡したら、後から届いた字で替えない", async (kind, giveOther) => {
        const target = show();
        let finishReading = (_text: string) => {};
        readText.mockReturnValueOnce(
            new Promise((resolve) => {
                finishReading = resolve;
            }),
        );
        const image = new File([], "board.png");
        pickWithInput.mockResolvedValue(image);
        press();
        await act(async () => giveOther());
        await act(async () => finishReading(KIF));
        const records = target.openRecord.mock.calls.map(([{ line }]) => line.moves);
        expect(records).toEqual(kind === "棋譜" ? [["2g2f"]] : []);
        expect(target.openImage.mock.calls).toEqual(kind === "画像" ? [[image]] : []);
    });

    it("クリップボードを読めなければ、空の欄に貼って開ける", async () => {
        const target = show();
        readText.mockRejectedValueOnce(new Error("denied"));
        press();
        const input = await field();
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.change(input, { target: { value: KIF } });
        open();
        await waitFor(() => expect(target.openRecord).toHaveBeenCalled());
    });

    it("棋譜として読めない字は、欄に残して理由を書く", async () => {
        const target = show("sheet");
        press();
        const input = (await field()) as HTMLTextAreaElement;
        fireEvent.change(input, { target: { value: "今日の天気" } });
        open();
        expect((await screen.findByRole("alert")).textContent).toBe(
            "KIF・KI2・CSA・SFEN の棋譜や局面として読めませんでした",
        );
        expect(input.value).toBe("今日の天気");
        expect(target.openRecord).not.toHaveBeenCalled();
    });
});

describe("ファイルを選ぶ", () => {
    /** 押して、選び終わるのを待たせる。 */
    async function startChoosing(name: string) {
        const { promise, resolve } = deferred<File | null>();
        pickWithInput.mockReturnValueOnce(promise);
        fireEvent.click(await screen.findByRole("button", { name }));
        return async (file: File | null) => {
            await act(async () => resolve(file));
            await act(() => new Promise((done) => setTimeout(done, 20)));
        };
    }

    it("選んでいる間に画面を離れたら、選んだものは開かない", async () => {
        const kifu = show();
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        const chooseKifu = await startChoosing("ファイルを選ぶ");
        kifu.unmount();
        await chooseKifu(new File([KIF], "a.kif"));
        expect(kifu.openRecord).not.toHaveBeenCalled();

        const board = show();
        const chooseImage = await startChoosing("画像から");
        board.unmount();
        await chooseImage(new File([], "board.png"));
        expect(board.openImage).not.toHaveBeenCalled();
    });

    it("続けて 2 回押して、2 つ目をブラウザが取り消しても、1 つ目で選んだものを開く", async () => {
        const target = show();
        const image = new File([], "board.png");
        const chooseFirst = await startChoosing("画像から");
        const chooseSecond = await startChoosing("画像から");
        await chooseSecond(null);
        await chooseFirst(image);
        expect(target.openImage.mock.calls).toEqual([[image]]);
    });
});

describe("Ctrl+V", () => {
    it("画面のどこでも受け、字を入れる欄では受けない", async () => {
        const target = show();
        paste(screen.getByText("盤"), KIF);
        await waitFor(() => expect(target.openRecord).toHaveBeenCalledTimes(1));

        const other = document.createElement("input");
        document.body.append(other);
        paste(other, KIF);
        await act(async () => undefined);
        expect(target.openRecord).toHaveBeenCalledTimes(1);
        other.remove();
    });
});

describe("落とす", () => {
    it("ファイルが画面の上にある間だけ、受けることを示す", () => {
        show();
        fireEvent.dragEnter(document.body, dropped(new File([], "a.kif")));
        expect(screen.getByText("ここに落とす")).toBeTruthy();
        fireEvent.dragLeave(document.body, dropped(new File([], "a.kif")));
        expect(screen.queryByText("ここに落とす")).toBeNull();
    });

    it("後から貼った棋譜を、先に落としたファイルで替えない", async () => {
        const target = show();
        let giveHandle = (_handle: FileSystemHandle | null) => {};
        const handle = new Promise<FileSystemHandle | null>((resolve) => {
            giveHandle = resolve;
        });
        fireEvent.drop(
            document.body,
            dropped(new File([KIF], "a.kif"), () => handle),
        );
        await act(async () => paste(screen.getByText("盤"), "position startpos moves 2g2f"));
        await act(async () => giveHandle(null));
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
        expect(target.openRecord.mock.calls.map(([{ line }]) => line.moves)).toEqual([["2g2f"]]);
    });

    it("画面を離れた後に読み終わった棋譜は、開かない", async () => {
        const target = show();
        let giveHandle = (_handle: FileSystemHandle | null) => {};
        const handle = new Promise<FileSystemHandle | null>((resolve) => {
            giveHandle = resolve;
        });
        fireEvent.drop(
            document.body,
            dropped(new File([KIF], "a.kif"), () => handle),
        );
        target.unmount();
        await act(async () => giveHandle(null));
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
        expect(target.openRecord).not.toHaveBeenCalled();
    });

    it("落とした定跡ファイルは、次も選び直さずに開けるハンドルと一緒に渡す", async () => {
        const target = show();
        const file = new File(["#YANEURAOU-DB2016 1.00\n"], "a.db");
        const handle = { kind: "file" } as FileSystemHandle;
        fireEvent.drop(
            document.body,
            dropped(file, async () => handle),
        );
        await waitFor(() => expect(target.openBook).toHaveBeenCalled());
        expect(target.openBook).toHaveBeenCalledWith({ kind: "file", file, handle });
    });

    it("定跡ファイルは別の定跡として開き、どれでもないファイルは断る", async () => {
        const target = show();
        const book = new File(["#YANEURAOU-DB2016 1.00\n"], "名前.txt");
        fireEvent.drop(document.body, dropped(book));
        await waitFor(() => expect(target.openBook).toHaveBeenCalled());
        expect(target.openBook).toHaveBeenCalledWith({ kind: "file", file: book });

        fireEvent.drop(document.body, dropped(new File([new Uint8Array([0, 1, 2])], "a.bin")));
        await waitFor(() =>
            expect(target.refuse).toHaveBeenCalledWith(
                "棋譜・画像・定跡のどれでもないファイルです",
            ),
        );
        expect(screen.queryByText("ここに落とす")).toBeNull();
    });
});
