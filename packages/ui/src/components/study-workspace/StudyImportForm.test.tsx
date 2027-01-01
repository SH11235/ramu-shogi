import { STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UsageTrackingProvider } from "../../providers/UsageContext";
import { StudyImportForm, StudyStartFromHirateButton } from "./StudyImportForm";
import { createStudyFromKifuSource } from "./studyEntry";

describe("StudyImportForm", () => {
    const dropFile = (file: File): void => {
        const zone = screen.getByRole("group", { name: "棋譜のファイル" });
        fireEvent.dragEnter(zone, { dataTransfer: { files: [file], types: ["Files"] } });
        fireEvent.drop(zone, { dataTransfer: { files: [file], types: ["Files"] } });
    };

    it("棋譜が空で押せない間は、作るボタンに押せる条件を説明として結び付ける", () => {
        render(<StudyImportForm onImport={vi.fn()} />);
        const button = screen.getByRole("button", { name: "研究ノートを作る" });
        expect(button.getAttribute("aria-describedby")).not.toBeNull();
        expect(
            document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent,
        ).toMatch(/棋譜を貼り付けると押せます/);
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: "+7776FU" },
        });
        expect(button.getAttribute("aria-describedby")).toBeNull();
        // 押せるようになっても場所は残す（下の行を動かさない）。
        expect(screen.getByText("棋譜を貼り付けると押せます").classList.contains("invisible")).toBe(
            true,
        );
    });

    it("読めない棋譜は、失敗の種類だけを計測に送る", async () => {
        const track = vi.fn();
        const onImport = vi.fn();
        render(
            <UsageTrackingProvider track={track}>
                <StudyImportForm onImport={onImport} />
            </UsageTrackingProvider>,
        );
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: "これは棋譜ではありません" },
        });
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));
        await waitFor(() => expect(track).toHaveBeenCalledWith("failure", { kind: "kifu_load" }));
        expect(onImport).not.toHaveBeenCalled();
    });

    it("指せない手を含む棋譜で断られたら、棋譜の読み込みの失敗に数える", async () => {
        const track = vi.fn();
        const onImport = async (source: Parameters<typeof createStudyFromKifuSource>[0]) => {
            await createStudyFromKifuSource(source, {
                replayMovesStrict: async () => ({ applied: [], error: "illegal" }),
                sync: {
                    createStudy: async () => {},
                    findLocalByOrigin: async () => null,
                    getSession: () => null,
                },
            });
        };
        render(
            <UsageTrackingProvider track={track}>
                <StudyImportForm onImport={onImport} />
            </UsageTrackingProvider>,
        );
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: "1 ７六歩(77)" },
        });
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));
        await waitFor(() => expect(track.mock.calls).toEqual([["failure", { kind: "kifu_load" }]]));
    });

    it("読めた棋譜の保存に失敗しても、棋譜の読み込みの失敗としては数えない", async () => {
        const track = vi.fn();
        const onImport = vi.fn().mockRejectedValue(new Error("QuotaExceededError"));
        render(
            <UsageTrackingProvider track={track}>
                <StudyImportForm onImport={onImport} />
            </UsageTrackingProvider>,
        );
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: "V2.2\nPI\n+\n+7776FU\n" },
        });
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));
        await screen.findByText("QuotaExceededError");
        expect(onImport).toHaveBeenCalledTimes(1);
        expect(track).not.toHaveBeenCalled();
    });

    it("ファイルを貼り付けの欄に落とすと、その時点で読み込む", async () => {
        const onImport = vi.fn().mockResolvedValue(undefined);
        render(<StudyImportForm onImport={onImport} />);
        dropFile(new File(["V2.2\nPI\n+\n+7776FU\n-3334FU\n"], "game.csa"));
        await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
        expect(onImport.mock.calls[0][0]).toMatchObject({ kind: "csa" });
    });

    it("読み込み・保存の途中にもう一度落としても、1 回だけ取り込む", async () => {
        let finish: () => void = () => {};
        const onImport = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        render(<StudyImportForm onImport={onImport} />);
        const csa = "V2.2\nPI\n+\n+7776FU\n";
        dropFile(new File([csa], "a.csa"));
        dropFile(new File([csa], "b.csa"));
        await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
        dropFile(new File([csa], "c.csa"));
        finish();
        await waitFor(() =>
            expect(
                screen.getByRole<HTMLButtonElement>("button", { name: "ファイルを選ぶ" }).disabled,
            ).toBe(false),
        );
        expect(onImport).toHaveBeenCalledTimes(1);
    });

    it("呼び出し側で保存が進んでいる間は、落としても取り込まない", () => {
        const onImport = vi.fn().mockResolvedValue(undefined);
        render(<StudyImportForm onImport={onImport} busy />);
        const csa = "V2.2\nPI\n+\n+7776FU\n";
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: csa },
        });
        const file = new File([csa], "a.csa");
        const read = vi.spyOn(file, "arrayBuffer");
        dropFile(file);
        expect(read).not.toHaveBeenCalled();
        expect(onImport).not.toHaveBeenCalled();
        expect(
            screen.getByRole<HTMLButtonElement>("button", { name: "ファイルを選ぶ" }).disabled,
        ).toBe(true);
        expect(
            screen.getByRole<HTMLButtonElement>("button", { name: "研究ノートを作る" }).disabled,
        ).toBe(true);
        expect(screen.queryByText("取り込み中…")).toBeNull();
    });

    it("貼り付けた棋譜の保存中は、貼り付けのボタンにだけ進行状況を出す", async () => {
        let finish: () => void = () => {};
        const onImport = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        render(<StudyImportForm onImport={onImport} />);
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: "V2.2\nPI\n+\n+7776FU\n" },
        });
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));
        expect(
            screen.getByRole<HTMLButtonElement>("button", { name: "取り込み中…" }).disabled,
        ).toBe(true);
        expect(
            screen.getByRole<HTMLButtonElement>("button", { name: "ファイルを選ぶ" }).disabled,
        ).toBe(true);
        finish();
        expect(
            (await screen.findByRole<HTMLButtonElement>("button", { name: "研究ノートを作る" }))
                .disabled,
        ).toBe(false);
    });

    it("文字だけのドラッグは止めず、貼り付けの欄の既定の動作に任せる", () => {
        const onImport = vi.fn().mockResolvedValue(undefined);
        render(<StudyImportForm onImport={onImport} />);
        const zone = screen.getByRole("group", { name: "棋譜のファイル" });
        const textOnly = { dataTransfer: { files: [], types: ["text/plain"], dropEffect: "none" } };
        // fireEvent は preventDefault されると false を返す。
        expect(fireEvent.dragEnter(zone, textOnly)).toBe(true);
        expect(fireEvent.dragOver(zone, textOnly)).toBe(true);
        expect(fireEvent.drop(zone, textOnly)).toBe(true);
        expect(onImport).not.toHaveBeenCalled();
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("ファイルのドラッグは既定の動作を止める", () => {
        render(<StudyImportForm onImport={vi.fn()} />);
        const zone = screen.getByRole("group", { name: "棋譜のファイル" });
        const withFile = { dataTransfer: { files: [], types: ["Files"], dropEffect: "none" } };
        expect(fireEvent.dragEnter(zone, withFile)).toBe(false);
        expect(fireEvent.dragOver(zone, withFile)).toBe(false);
    });

    it("複数のファイルを落としたら、取り込まずに 1 つずつ落とすよう知らせる", () => {
        const onImport = vi.fn().mockResolvedValue(undefined);
        render(<StudyImportForm onImport={onImport} />);
        const zone = screen.getByRole("group", { name: "棋譜のファイル" });
        const files = [
            new File(["V2.2"], "a.csa", { type: "text/plain" }),
            new File(["V2.2"], "b.csa", { type: "text/plain" }),
        ];
        fireEvent.drop(zone, { dataTransfer: { files, types: ["Files"] } });
        expect(screen.getByRole("alert").textContent).toBe(
            "ファイルは 1 つずつドロップしてください。",
        );
        expect(onImport).not.toHaveBeenCalled();
    });

    it("読めないファイルを落としたら理由を出す", async () => {
        const onImport = vi.fn().mockResolvedValue(undefined);
        render(<StudyImportForm onImport={onImport} />);
        dropFile(new File(["これは棋譜ではありません"], "memo.txt"));
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toBe(
            "棋譜として読めません。1 行目から貼り付けてください（CSA / KIF / SFEN / 定跡 JSON）",
        );
        // 2 行で切れても、全文を確かめられる。
        expect(alert.title).toBe(alert.textContent);
        // 欄が空で押せない理由は、読み上げに残す。
        const submit = screen.getByRole("button", { name: "研究ノートを作る" });
        expect(
            document.getElementById(submit.getAttribute("aria-describedby") ?? "")?.textContent,
        ).toBe("棋譜を貼り付けると押せます");
        expect(onImport).not.toHaveBeenCalled();
    });

    it("大きすぎるファイル・読めないファイルは、読み込みの失敗に 1 回ずつ数える", async () => {
        const track = vi.fn();
        const onImport = vi.fn();
        render(
            <UsageTrackingProvider track={track}>
                <StudyImportForm onImport={onImport} />
            </UsageTrackingProvider>,
        );
        dropFile({ name: "huge.csa", size: 64 * 1024 * 1024 } as unknown as File);
        await screen.findByRole("alert");
        dropFile({
            name: "broken.csa",
            size: 10,
            arrayBuffer: async () => {
                throw new Error("read failed");
            },
        } as unknown as File);
        await waitFor(() => expect(track).toHaveBeenCalledTimes(2));
        expect(track.mock.calls).toEqual([
            ["failure", { kind: "kifu_load" }],
            ["failure", { kind: "kifu_load" }],
        ]);
        expect(onImport).not.toHaveBeenCalled();
    });

    it("受け付ける形式をファイルの入力に結び付ける", () => {
        render(<StudyImportForm onImport={vi.fn()} />);
        expect(
            screen.getByLabelText(
                "棋譜のファイル（.csa / .kif / .kifu / .sfen / .txt / .json / .jsonl）",
            ),
        ).toBeTruthy();
        expect(screen.getByRole("button", { name: "研究ノートを作る" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "ファイルを選ぶ" })).toBeTruthy();
    });
});

describe("StudyStartFromHirateButton", () => {
    it("別の操作が進んでいる間は、文言を変えずにボタンを無効にする", () => {
        const onImport = vi.fn();
        render(<StudyStartFromHirateButton onImport={onImport} onErrorChange={vi.fn()} busy />);
        const button = screen.getByRole<HTMLButtonElement>("button", {
            name: "平手から研究ノートを作る",
        });
        expect(button.disabled).toBe(true);
        fireEvent.click(button);
        expect(onImport).not.toHaveBeenCalled();
    });

    it("平手の開始局面で、指し手の無いノートを作る", async () => {
        const onImport = vi.fn().mockResolvedValue(undefined);
        render(<StudyStartFromHirateButton onImport={onImport} onErrorChange={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", { name: "平手から研究ノートを作る" }));
        await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
        expect(onImport).toHaveBeenCalledWith({
            kind: "moves",
            startSfen: STUDY_HIRATE_SFEN,
            moves: [],
        });
    });

    it("作っている間は、ボタンを押せない", async () => {
        let finish: () => void = () => {};
        const onImport = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        render(<StudyStartFromHirateButton onImport={onImport} onErrorChange={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", { name: "平手から研究ノートを作る" }));
        const busy = await screen.findByRole<HTMLButtonElement>("button", { name: "作成中…" });
        expect(busy.disabled).toBe(true);
        fireEvent.click(busy);
        expect(onImport).toHaveBeenCalledTimes(1);
        finish();
        const ready = await screen.findByRole<HTMLButtonElement>("button", {
            name: "平手から研究ノートを作る",
        });
        expect(ready.disabled).toBe(false);
    });

    it("作れなかった理由は、差し込まずに呼び出し側へ渡す", async () => {
        const onImport = vi.fn().mockRejectedValue(new Error("上限を超えています"));
        const onErrorChange = vi.fn();
        render(<StudyStartFromHirateButton onImport={onImport} onErrorChange={onErrorChange} />);
        fireEvent.click(screen.getByRole("button", { name: "平手から研究ノートを作る" }));
        await waitFor(() => expect(onErrorChange).toHaveBeenLastCalledWith("上限を超えています"));
        // ボタンの下に差し込むと、下の操作が動く。
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
