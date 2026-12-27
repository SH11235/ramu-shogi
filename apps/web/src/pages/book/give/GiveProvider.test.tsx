import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
        isOpen: vi.fn(() => false),
    } satisfies GiveTarget;
    render(
        <GiveProvider target={target} surface={surface}>
            <GiveRow waiting={null} failure={null} onPlace={() => undefined} />
            <button type="button">盤</button>
        </GiveProvider>,
    );
    return target;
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

const field = () => screen.findByRole("textbox", { name: "棋譜か局面を貼り付ける" });

beforeEach(() => {
    clipboard = "";
    vi.stubGlobal("navigator", { ...navigator, clipboard: { readText } });
});
afterEach(() => vi.unstubAllGlobals());

describe("棋譜を貼る", () => {
    it("クリップボードに棋譜があれば、押すだけで開く", async () => {
        const target = show();
        clipboard = KIF;
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        await waitFor(() => expect(target.openRecord).toHaveBeenCalled());
        expect(target.openRecord.mock.calls[0][0].line.moves).toEqual(["7g7f", "3c3d"]);
        expect(screen.queryByRole("textbox")).toBeNull();
    });

    it("もう開いている棋譜が残っているだけなら、別の棋譜を渡す欄を開く", async () => {
        const target = show("sheet");
        target.isOpen.mockReturnValue(true);
        clipboard = KIF;
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        expect(((await field()) as HTMLTextAreaElement).value).toBe("");
        expect(screen.getByRole("button", { name: "ファイルを選ぶ" })).toBeTruthy();
        expect(target.openRecord).not.toHaveBeenCalled();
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
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        await act(async () => giveOther());
        await act(async () => finishReading(KIF));
        const records = target.openRecord.mock.calls.map(([{ line }]) => line.moves);
        expect(records).toEqual(kind === "棋譜" ? [["2g2f"]] : []);
        expect(target.openImage.mock.calls).toEqual(kind === "画像" ? [[image]] : []);
    });

    it("クリップボードを読めなければ、貼り付け欄を開く", async () => {
        const target = show();
        readText.mockRejectedValueOnce(new Error("denied"));
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        const input = await field();
        expect(screen.queryByRole("alert")).toBeNull();

        paste(input, KIF);
        fireEvent.change(input, { target: { value: KIF } });
        await waitFor(() => expect(target.openRecord).toHaveBeenCalled());
        await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    });

    it("棋譜でない字は、貼り付け欄に残して理由を書く", async () => {
        const target = show("sheet");
        clipboard = "今日の天気";
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        const input = await field();
        expect((input as HTMLTextAreaElement).value).toBe("今日の天気");
        expect(screen.getByRole("alert").textContent).toBe("棋譜か局面として読めませんでした");
        expect(target.openRecord).not.toHaveBeenCalled();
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
