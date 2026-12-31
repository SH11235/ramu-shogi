import { engineActivity } from "@shogi/app-controller";
import { NnueError, type NnueMeta, type NnueStorage, type PresetWithStatus } from "@shogi/app-core";
import type { EngineClient } from "@shogi/engine-client";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NnueProvider, type ValidateNnueHeader } from "../../providers/NnueContext";
import { NnueLibrary } from "./NnueLibrary";
import type { NnueAccountFile, NnueAccountStore } from "./types";

const storage = {
    nativePicker: false,
    importFromPath: vi.fn(async () => meta({ displayName: "net" })),
    importFromFile: vi.fn(),
    error: null as NnueError | null,
    nnueList: [] as NnueMeta[],
    deleteNnue: vi.fn(async () => {}),
    updateSettings: vi.fn(async () => {}),
    loadBlob: vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])])) as
        | ((id: string) => Promise<Blob>)
        | null,
};
const presetState = {
    presets: [] as PresetWithStatus[],
    isLoading: false,
    hasFetched: true,
    hasLoaded: true,
    downloadingKey: null as string | null,
    error: null as Error | null,
    failedKey: null as string | null,
    cancelDownload: vi.fn(),
    refresh: vi.fn(async () => {}),
    download: vi.fn(async (_presetKey: string): Promise<NnueMeta | undefined> => undefined),
};

vi.mock("../../hooks/useNnueStorage", () => ({
    useNnueStorage: () => ({
        nnueList: storage.nnueList,
        error: storage.error,
        importFromFile: storage.importFromFile,
        importFromBlob: vi.fn(),
        importFromPath: storage.importFromPath,
        deleteNnue: storage.deleteNnue,
        updateSettings: storage.updateSettings,
        clearError: vi.fn(),
        refreshList: vi.fn(async () => {}),
        storageUsage: null,
        capabilities: {
            supportsFileImport: !storage.nativePicker,
            supportsPathImport: storage.nativePicker,
            supportsLoad: true,
        },
        loadBlob: storage.loadBlob,
    }),
}));
vi.mock("../../hooks/usePresetManager", () => ({
    usePresetManager: () => ({
        presets: presetState.presets,
        isLoading: presetState.isLoading,
        downloadingKey: presetState.downloadingKey,
        downloadProgress: null,
        error: presetState.error,
        failedKey: presetState.failedKey,
        cancelDownload: presetState.cancelDownload,
        download: presetState.download,
        clearError: vi.fn(),
        refresh: presetState.refresh,
        isConfigured: true,
        hasFetchedPresets: presetState.hasFetched,
        hasLoadedPresets: presetState.hasLoaded,
    }),
}));

const meta = (overrides: Partial<NnueMeta>): NnueMeta => ({
    id: "local-1",
    displayName: "my-net",
    originalFileName: "my-net.bin",
    size: 1024 * 1024,
    contentHashSha256: "aaa",
    source: "user-uploaded",
    createdAt: 0,
    verified: false,
    fvScale: 16,
    ...overrides,
});

const accountFile = (overrides: Partial<NnueAccountFile>): NnueAccountFile => ({
    id: "remote-1",
    originalFilename: "remote-net.bin",
    sizeBytes: 2048,
    sha256Hex: "bbb",
    createdAt: "2026-01-01T00:00:00Z",
    status: "completed",
    ...overrides,
});

const account = (files: NnueAccountFile[]): NnueAccountStore => ({
    isAuthenticated: true,
    isLoading: false,
    files,
    error: null,
    busyKey: null,
    uploadProgress: null,
    loginHref: "/auth",
    upload: vi.fn(async () => {}),
    download: vi.fn(async () => new Blob()),
    remove: vi.fn(async () => {}),
    clearError: vi.fn(),
});

const preset = (overrides: Partial<PresetWithStatus>): PresetWithStatus => ({
    config: {
        presetKey: "coco",
        displayName: "COCO",
        description: "",
        url: "https://example.invalid/coco.bin",
        size: 1,
        sha256: "ccc",
        license: "MIT",
        releasedAt: "2026-01-01",
        recommendedFvScale: 14,
    },
    status: "latest",
    localMetas: [],
    ...overrides,
});

beforeEach(() => {
    storage.nativePicker = false;
    storage.nnueList = [];
    storage.error = null;
    storage.importFromFile.mockReset();
    storage.loadBlob = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]));
    presetState.presets = [];
    presetState.isLoading = false;
    presetState.hasFetched = true;
    presetState.hasLoaded = true;
    presetState.downloadingKey = null;
    presetState.error = null;
    presetState.failedKey = null;
    vi.clearAllMocks();
});
afterEach(cleanup);

describe("NnueLibrary: 配布 AI の一覧の読み込み", () => {
    it("一覧が決まるまで読み込み中の欄を出し、その下で動く注記は高さだけ取る", () => {
        presetState.hasFetched = false;
        const { rerender } = render(<NnueLibrary />);
        expect(screen.getByRole("heading", { name: "配布 AI" })).toBeTruthy();
        expect(screen.getByText(/に保存している AI/).className).toContain("invisible");

        presetState.hasFetched = true;
        rerender(<NnueLibrary />);
        expect(screen.queryByRole("heading", { name: "配布 AI" })).toBeNull();
        expect(screen.getByText(/に保存している AI/).className).not.toContain("invisible");
    });
});

describe("NnueLibrary: ファイルから追加", () => {
    beforeEach(() => {
        storage.nnueList = [meta({})];
    });

    it("RS495 ブラウザのファイル保存に失敗しても、入力とファイルを保って再試行できる", async () => {
        const failure = new NnueError("NNUE_STORAGE_FAILED", "synthetic low-level detail");
        let rejectSave: (error: NnueError) => void = () => {};
        storage.importFromFile
            .mockImplementationOnce(
                () =>
                    new Promise<NnueMeta>((_resolve, reject) => {
                        rejectSave = (error) => {
                            storage.error = error;
                            reject(error);
                        };
                    }),
            )
            .mockImplementationOnce(async () => {
                storage.error = null;
                return meta({ displayName: "名前を変更" });
            });
        const { container } = render(<NnueLibrary />);
        const file = new File([], "rs495-synthetic.bin");
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [file] },
        });
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.change(within(dialog).getByRole("textbox", { name: "表示名" }), {
            target: { value: "名前を変更" },
        });
        fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));

        expect(within(dialog).getByRole("button", { name: "追加" })).toHaveProperty(
            "disabled",
            true,
        );
        expect(within(dialog).getByRole("button", { name: "閉じる" })).toHaveProperty(
            "disabled",
            false,
        );
        expect(dialog.getAttribute("aria-busy")).toBe("true");
        expect(dialog.querySelector("fieldset")).toHaveProperty("disabled", true);
        fireEvent.keyDown(within(dialog).getByRole("spinbutton"), { key: "Enter" });
        expect(storage.importFromFile).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("alertdialog")).toBe(dialog);
        await act(async () => rejectSave(failure));
        const retained = screen.getByRole("alertdialog");
        expect(retained.querySelector("fieldset")).toHaveProperty("disabled", false);
        expect(within(retained).getByRole("alert").textContent).toBe(
            "保存に失敗しました（容量不足の可能性）",
        );
        expect(within(retained).getByText(/rs495-synthetic.bin/)).toBeTruthy();
        expect((within(retained).getByRole("spinbutton") as HTMLInputElement).value).toBe("24");
        expect(
            (within(retained).getByRole("textbox", { name: "表示名" }) as HTMLInputElement).value,
        ).toBe("名前を変更");
        expect(screen.queryByText("「名前を変更」を追加しました。")).toBeNull();
        fireEvent.click(within(retained).getByRole("button", { name: "追加" }));

        await screen.findByText("「名前を変更」を追加しました。");
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(storage.importFromFile.mock.calls).toEqual([
            [file, 24, "名前を変更", undefined],
            [file, 24, "名前を変更", undefined],
        ]);
    });

    it("保存エラーを表示した後にキャンセルすると再試行しない", async () => {
        storage.importFromFile.mockRejectedValueOnce(new Error("synthetic save failure"));
        const { container } = render(<NnueLibrary />);
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [new File([], "rs495-cancel.bin")] },
        });
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));
        await within(dialog).findByRole("alert");
        fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(storage.importFromFile).toHaveBeenCalledOnce();
    });

    it("Desktop の保存に失敗したときは、従来通り一覧でエラーを表示する", async () => {
        storage.nativePicker = true;
        storage.importFromPath.mockImplementationOnce(async () => {
            storage.error = new NnueError("NNUE_STORAGE_FAILED", "synthetic path failure");
            throw storage.error;
        });
        render(<NnueLibrary onRequestFilePath={async () => "rs495-desktop.bin"} />);
        fireEvent.click(screen.getByRole("button", { name: "ファイルから追加" }));
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));
        const error = await screen.findByRole("alert");
        expect(error.textContent).toBe("保存に失敗しました（容量不足の可能性）");
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(storage.importFromPath).toHaveBeenCalledOnce();
    });

    it("選択画面を開けない場合だけ理由を表示し、再試行で追加できる", async () => {
        storage.nativePicker = true;
        const pick = vi
            .fn<() => Promise<string | null>>()
            .mockRejectedValueOnce(new Error("denied: private/model.bin"))
            .mockResolvedValueOnce("net.bin")
            .mockRejectedValueOnce(new Error("denied"));
        render(<NnueLibrary onRequestFilePath={pick} />);
        const add = () => fireEvent.click(screen.getByRole("button", { name: "ファイルから追加" }));
        const error = "ファイルの選択画面を開けませんでした。もう一度お試しください。";
        add();
        expect((await screen.findByRole("alert")).textContent).toBe(error);
        expect(document.body.textContent).not.toContain("private/model.bin");
        expect(storage.importFromPath).not.toHaveBeenCalled();
        add();
        await screen.findByText("AI を追加");
        expect(screen.queryByText(error)).toBeNull();
        fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "16" } });
        fireEvent.click(screen.getByRole("button", { name: "追加" }));
        await screen.findByText("「net」を追加しました。");
        expect(storage.importFromPath).toHaveBeenCalledOnce();
        expect(storage.importFromPath).toHaveBeenCalledWith("net.bin", 16, "net", undefined);
        add();
        await screen.findByText(error);
        expect(screen.queryByText("「net」を追加しました。")).toBeNull();
    });

    it("ファイル選択を取り消してもエラーや確認画面を出さない", async () => {
        storage.nativePicker = true;
        const pick = vi.fn(async () => null);
        render(<NnueLibrary onRequestFilePath={pick} />);
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "ファイルから追加" }));
        });
        expect(pick).toHaveBeenCalledOnce();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByText("AI を追加")).toBeNull();
        expect(storage.importFromPath).not.toHaveBeenCalled();
    });

    it("見出しに振り分けがあれば方式を尋ねず FV_SCALE を埋める", async () => {
        const { container } = render(<NnueLibrary />);
        const arch = "Head=DenseConcat,fv_scale=14,ls_bucket=ownking:2/3/7+oppking:2/3/7";
        const header = new Uint8Array(12 + arch.length);
        header.set([0x21, 0x2f, 0xf3, 0x7a]);
        header[8] = arch.length;
        header.set(new TextEncoder().encode(arch), 12);
        const file = new File([header], "threat.bin");
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [file] },
        });
        const dialog = within(await screen.findByRole("alertdialog"));
        expect(dialog.queryByLabelText("LayerStacks の振り分け方式")).toBeNull();
        expect(dialog.getByRole("spinbutton")).toHaveProperty("value", "14");
        fireEvent.click(dialog.getByRole("button", { name: "追加" }));
        expect(storage.importFromFile).toHaveBeenCalledWith(file, 14, "threat", undefined);
    });

    it("ブラウザではネイティブの選択画面を使わない", async () => {
        const pick = vi.fn(async () => null);
        const { container } = render(<NnueLibrary onRequestFilePath={pick} />);
        const input = container.querySelector<HTMLInputElement>('input[type="file"]');
        if (!input) throw new Error("file input missing");
        const click = vi.spyOn(input, "click").mockImplementation(() => {});
        fireEvent.click(screen.getByRole("button", { name: "ファイルから追加" }));
        expect(click).toHaveBeenCalledOnce();
        expect(pick).not.toHaveBeenCalled();
        fireEvent.change(input, { target: { files: [new File(["data"], "web.bin")] } });
        expect(await screen.findByText("AI を追加")).toBeDefined();
    });
});

describe("NnueLibrary: AI の設定", () => {
    it("変えた項目を 1 度に保存し、失敗したら理由をダイアログの中に出して入力を残す", async () => {
        storage.nnueList = [meta({})];
        storage.updateSettings.mockImplementationOnce(async () => {
            storage.error = new NnueError("NNUE_STORAGE_FULL", "full");
            throw storage.error;
        });
        render(<NnueLibrary />);
        fireEvent.click(screen.getByRole("button", { name: "「my-net」の設定" }));
        const dialog = within(await screen.findByRole("alertdialog"));
        fireEvent.change(dialog.getByRole("textbox", { name: "表示名" }), {
            target: { value: "新しい名前" },
        });
        fireEvent.change(dialog.getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.click(dialog.getByRole("button", { name: "保存" }));

        await dialog.findByRole("alert");
        expect(screen.getAllByRole("alert", { hidden: true })).toHaveLength(1);
        expect(storage.updateSettings.mock.calls).toEqual([
            ["local-1", { displayName: "新しい名前", fvScale: 24 }],
        ]);
        expect(dialog.getByRole("spinbutton")).toHaveProperty("value", "24");
        fireEvent.click(dialog.getByRole("button", { name: "保存" }));
        await screen.findByText(/^設定を保存しました/);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});

describe("NnueLibrary: 配布 AI のダウンロードの取り消しと通信の停止", () => {
    it("ダウンロード中の行に「やめる」を出し、押すと取り消す", () => {
        presetState.presets = [preset({ status: "not-downloaded" })];
        presetState.downloadingKey = "coco";
        render(<NnueLibrary />);
        fireEvent.click(screen.getByRole("button", { name: "「COCO」のダウンロードをやめる" }));
        expect(presetState.cancelDownload).toHaveBeenCalledOnce();
    });

    it("「やめる」で止めたら、フォーカスを「ダウンロード」へ移す", () => {
        presetState.presets = [preset({ status: "not-downloaded" })];
        presetState.downloadingKey = "coco";
        const { rerender } = render(<NnueLibrary />);
        screen.getByRole("button", { name: "「COCO」のダウンロードをやめる" }).focus();
        presetState.downloadingKey = null;
        rerender(<NnueLibrary />);
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "ダウンロード" }));
    });

    it("通信が止まったら、上ではなくその行で知らせて再試行を出す", async () => {
        const { NnueError } = await import("@shogi/app-core");
        presetState.presets = [preset({ status: "not-downloaded" })];
        presetState.error = new NnueError("NNUE_DOWNLOAD_STALLED", "stalled");
        presetState.failedKey = "coco";
        render(<NnueLibrary />);
        const alerts = screen.getAllByRole("alert").filter((alert) => alert.textContent);
        expect(alerts).toHaveLength(1);
        expect(alerts[0]?.textContent).toContain("通信が止まりました");
        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(presetState.download).toHaveBeenCalledWith("coco");
    });
    it.each([
        {
            code: "NNUE_DOWNLOAD_FAILED",
            label: "失敗しました",
            guide: "ネットワークを確認して、再試行してください",
        },
        {
            code: "NNUE_STORAGE_FULL",
            label: "容量が足りません",
            guide: "使っていない AI を削除して、空きを作ってください",
        },
        {
            code: "NNUE_HASH_MISMATCH",
            label: "ファイルを確かめられませんでした",
            guide: "時間をおいて再試行してください",
        },
    ] as const)(
        "$code の失敗は、その行で「$label」と対処の案内を出す",
        async ({ code, label, guide }) => {
            const { NnueError } = await import("@shogi/app-core");
            presetState.presets = [preset({ status: "not-downloaded" })];
            presetState.error = new NnueError(code, "detail");
            presetState.failedKey = "coco";
            render(<NnueLibrary />);
            const alerts = screen.getAllByRole("alert").filter((alert) => alert.textContent);
            expect(alerts).toHaveLength(1);
            expect(alerts[0]?.textContent).toBe(`${label}${guide}`);
            expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
        },
    );

    it("初めてのダウンロードでも削除の枠を見えないまま確保し、終わってもフォーカスを同じボタンに残す", () => {
        presetState.presets = [preset({ status: "not-downloaded" })];
        presetState.downloadingKey = "coco";
        const { rerender } = render(<NnueLibrary />);
        const stop = screen.getByRole("button", { name: "「COCO」のダウンロードをやめる" });
        stop.focus();
        const slot = document.querySelector('[aria-label="「COCO」を削除"]');
        expect(slot?.className).toContain("invisible");

        const saved = meta({ id: "coco-1", source: "preset", presetKey: "coco" });
        storage.nnueList = [saved];
        presetState.downloadingKey = null;
        presetState.presets = [preset({ status: "latest", localMetas: [saved] })];
        rerender(<NnueLibrary />);
        expect(document.querySelector('[aria-label="「COCO」を削除"]')).toBe(slot);
        expect(slot?.className).not.toContain("invisible");
        expect(document.activeElement).toBe(stop);
        expect(screen.getByRole("button", { name: "保存済み" })).toBe(stop);
        expect(stop.getAttribute("aria-disabled")).toBe("true");
        expect(stop.tabIndex).toBe(-1);
        fireEvent.click(stop);
        expect(presetState.download).not.toHaveBeenCalled();
    });

    it("消せないときも、取得の前・途中・後で削除の枠を残し、ボタンを横へ動かさない", () => {
        const slot = () =>
            screen
                .getByTestId("preset-row-status")
                .querySelector<HTMLButtonElement>('[data-row-action="delete"]');
        presetState.presets = [preset({ status: "not-downloaded" })];
        const { rerender } = render(<NnueLibrary />);
        expect(slot()?.classList.contains("invisible")).toBe(true);
        expect(slot()?.disabled).toBe(true);
        presetState.downloadingKey = "coco";
        rerender(<NnueLibrary />);
        expect(slot()?.classList.contains("invisible")).toBe(true);
        presetState.downloadingKey = null;
        presetState.presets = [
            preset({ localMetas: [meta({ source: "preset", presetKey: "coco" })] }),
        ];
        rerender(<NnueLibrary />);
        expect(slot()?.classList.contains("invisible")).toBe(false);
    });

    it("開いた時点で保存済みの行は、保存の完了を読み上げない", () => {
        const saved = meta({ id: "coco-1", source: "preset", presetKey: "coco" });
        storage.nnueList = [saved];
        presetState.presets = [preset({ status: "latest", localMetas: [saved] })];
        render(<NnueLibrary />);
        const live = screen
            .getByTestId("preset-row-status")
            .closest("li")
            ?.querySelector('[aria-live="polite"]');
        expect(live).not.toBeNull();
        expect(live?.textContent).toBe("");
    });

    it("取得中に別の場所へ移ったフォーカスは、取得が終わっても動かさず、終わったことを読み上げる", () => {
        presetState.presets = [preset({ status: "not-downloaded" })];
        presetState.downloadingKey = "coco";
        const { rerender } = render(
            <>
                <NnueLibrary />
                <input aria-label="ほかの欄" />
            </>,
        );
        const elsewhere = screen.getByRole("textbox", { name: "ほかの欄" });
        elsewhere.focus();
        const live = screen
            .getByTestId("preset-row-status")
            .closest("li")
            ?.querySelector('[aria-live="polite"]');
        expect(live?.textContent).not.toContain("保存しました");

        const saved = meta({ id: "coco-1", source: "preset", presetKey: "coco" });
        storage.nnueList = [saved];
        presetState.downloadingKey = null;
        presetState.presets = [preset({ status: "latest", localMetas: [saved] })];
        rerender(
            <>
                <NnueLibrary />
                <input aria-label="ほかの欄" />
            </>,
        );
        expect(document.activeElement).toBe(elsewhere);
        expect(live?.textContent).toBe("COCOを保存しました");
    });

    it("旧版のある行は、更新・やめる・再試行を同じボタンで出し、進捗中も削除の枠を見えないまま残す", async () => {
        const { NnueError } = await import("@shogi/app-core");
        const old = meta({ id: "old-coco", source: "preset", presetKey: "coco" });
        storage.nnueList = [old];
        presetState.presets = [preset({ status: "update-available", localMetas: [old] })];
        const { rerender } = render(<NnueLibrary />);
        const primary = screen.getByRole("button", { name: "更新" });
        primary.focus();
        const remove = screen.getByRole("button", { name: "「COCO」を削除" });

        presetState.downloadingKey = "coco";
        rerender(<NnueLibrary />);
        expect(screen.getByRole("button", { name: "「COCO」のダウンロードをやめる" })).toBe(
            primary,
        );
        expect(document.activeElement).toBe(primary);
        const hidden = document.querySelector('[aria-label="「COCO」を削除"]');
        expect(hidden).toBe(remove);
        if (!(hidden instanceof HTMLButtonElement)) throw new Error("削除の枠が無い");
        expect(hidden.className).toContain("invisible");
        expect(hidden.disabled).toBe(true);
        expect(hidden.getAttribute("aria-hidden")).toBe("true");

        presetState.downloadingKey = null;
        presetState.error = new NnueError("NNUE_DOWNLOAD_STALLED", "stalled");
        presetState.failedKey = "coco";
        rerender(<NnueLibrary />);
        expect(screen.getByRole("button", { name: "再試行" })).toBe(primary);
        expect(document.activeElement).toBe(primary);
        expect(remove.className).not.toContain("invisible");
    });
});

describe("NnueLibrary: 一覧の切り替えと下の知らせ", () => {
    it("狭い欄では配布 AI から出し、AI を足すと追加した AI へ移って、知らせを下の行で消せる", async () => {
        presetState.presets = [preset({ status: "not-downloaded" })];
        storage.importFromFile.mockResolvedValueOnce(meta({ displayName: "足した AI" }));
        const { container } = render(<NnueLibrary />);
        const tab = (name: RegExp) => screen.getByRole("button", { name });
        expect(tab(/^配布 AI/).getAttribute("aria-pressed")).toBe("true");
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [new File([], "new.bin")] },
        });
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));
        await screen.findByText("「足した AI」を追加しました。");
        expect(tab(/^追加した AI/).getAttribute("aria-pressed")).toBe("true");

        const usual = screen.getByText(/に保存している AI/);
        expect(usual.className).toContain("invisible");
        fireEvent.click(screen.getByRole("button", { name: "メッセージを閉じる" }));
        expect(screen.queryByText("「足した AI」を追加しました。")).toBeNull();
        expect(usual.className).not.toContain("invisible");
    });

    it("AI が無くても、追加のボタンは一覧の上に 1 つだけ出す", () => {
        render(<NnueLibrary />);
        expect(screen.getAllByRole("button", { name: "ファイルから追加" })).toHaveLength(1);
    });

    it("配布 AI の一覧を取れないと、欄を残して再試行を出し、ダウンロードの失敗とは言わない", () => {
        storage.nnueList = [meta({ source: "preset", presetKey: "coco", displayName: "COCO" })];
        presetState.hasLoaded = false;
        presetState.error = new NnueError("NNUE_DOWNLOAD_FAILED", "manifest");
        const { rerender } = render(<NnueLibrary />);
        const alerts = screen.getAllByRole("alert");
        expect(alerts.map((alert) => alert.textContent)).toEqual([
            "配布 AI の一覧を読み込めませんでした。",
        ]);
        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(presetState.refresh).toHaveBeenCalledOnce();

        // 取り直す間も、保存済みの配布 AI は追加した AI から消えない。
        presetState.isLoading = true;
        presetState.error = null;
        rerender(<NnueLibrary />);
        expect(screen.getByText("読み込み中...")).toBeTruthy();
        expect(screen.getByRole("button", { name: "「COCO」を削除" })).toBeTruthy();
    });
});

describe("NnueLibrary: 選んだファイルの確かめ", () => {
    const emptyStorage = {
        capabilities: { supportsFileImport: true, supportsPathImport: false, supportsLoad: true },
        listMeta: async () => [],
        getUsage: async () => ({ used: 0 }),
    } as unknown as NnueStorage;
    const pickWith = async (validate: ValidateNnueHeader) => {
        const { container } = render(
            <NnueProvider storage={emptyStorage} validateNnueHeader={validate}>
                <NnueLibrary />
            </NnueProvider>,
        );
        await act(async () => {
            fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
                target: { files: [new File(["not a net"], "picked.nnue")] },
            });
        });
    };

    it.each([
        {
            title: "対応していない形式",
            validate: async () => ({ isCompatible: false }),
            message: "このエンジンは指定された NNUE 形式に対応していません",
        },
        {
            title: "評価関数でない中身",
            validate: async () => {
                throw "invalid header";
            },
            message: "このファイルは NNUE 形式ではありません",
        },
    ])("$title なら、入力を求めずに理由を 1 か所にだけ出す", async ({ validate, message }) => {
        await pickWith(validate);
        await waitFor(() =>
            expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
                message,
            ]),
        );
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(screen.getByRole("button", { name: "ファイルから追加" })).toHaveProperty(
            "disabled",
            false,
        );
        await waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole("button", { name: "ファイルから追加" }),
            ),
        );
    });

    it("確かめる部品が使えないときは、そのまま入力へ進む", async () => {
        await pickWith(async () => {
            throw new NnueError("NNUE_VALIDATOR_UNAVAILABLE", "offline");
        });
        expect(await screen.findByRole("alertdialog")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
    });
});

describe("NnueLibrary: 同じファイルの追加", () => {
    const addFile = async () => {
        const { container } = render(<NnueLibrary />);
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [new File([], "again.bin")] },
        });
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));
    };

    it("追加したとは言わず、既にある AI の設定をいまの値で開く", async () => {
        const existing = meta({ displayName: "前からの AI", fvScale: 30 });
        storage.nnueList = [existing];
        storage.importFromFile.mockResolvedValueOnce({ ...existing, alreadyExists: true });
        await addFile();
        await screen.findByText("同じファイルが「前からの AI」として追加済みです。");
        const dialog = screen.getByRole("alertdialog", { name: "AI の設定" });
        expect((within(dialog).getByRole("spinbutton") as HTMLInputElement).value).toBe("30");
        expect(screen.queryByText(/を追加しました/)).toBeNull();
    });

    it("配布 AI と同じファイルなら、設定を開かずに知らせる", async () => {
        const coco = meta({ source: "preset", presetKey: "coco", displayName: "COCO" });
        storage.importFromFile.mockResolvedValueOnce({ ...coco, alreadyExists: true });
        await addFile();
        await screen.findByText("配布 AI「COCO」と同じファイルです");
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});

describe("NnueLibrary: ダイアログを閉じた後のフォーカス", () => {
    const confirmDelete = async () => {
        await act(async () => {
            fireEvent.click(
                within(screen.getByRole("alertdialog")).getByRole("button", { name: "削除" }),
            );
        });
    };
    const focused = (name: string) =>
        waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name })));

    it("配布 AI を消すと、同じ行の「ダウンロード」へ移す", async () => {
        const saved = meta({ id: "coco-1", source: "preset", presetKey: "coco" });
        storage.nnueList = [saved];
        presetState.presets = [preset({ localMetas: [saved] })];
        storage.deleteNnue.mockImplementationOnce(async () => {
            storage.nnueList = [];
            presetState.presets = [preset({ status: "not-downloaded" })];
        });
        render(<NnueLibrary />);
        fireEvent.click(screen.getByRole("button", { name: "「COCO」を削除" }));
        await confirmDelete();
        await focused("ダウンロード");
    });

    it("配布 AI の版が 2 つあれば、使っている新しい版を最後に消す", async () => {
        const base = { source: "preset", presetKey: "coco" } as const;
        const newer = meta({ ...base, id: "newer", releasedAt: "2026-01-01", createdAt: 1 });
        const older = meta({ ...base, id: "older", releasedAt: "2025-01-01", createdAt: 2 });
        storage.nnueList = [newer, older];
        presetState.presets = [preset({ localMetas: [newer, older] })];
        render(<NnueLibrary />);
        fireEvent.click(screen.getByRole("button", { name: "「COCO」を削除" }));
        await confirmDelete();
        await waitFor(() => expect(storage.deleteNnue).toHaveBeenCalledTimes(2));
        expect(storage.deleteNnue.mock.calls).toEqual([["older"], ["newer"]]);
    });

    it("追加した AI を消すと次の行の「設定」へ、最後の 1 つを消すと「ファイルから追加」へ移す", async () => {
        const first = meta({ id: "a", displayName: "first", contentHashSha256: "a" });
        const second = meta({ id: "b", displayName: "second", contentHashSha256: "b" });
        storage.nnueList = [first, second];
        render(<NnueLibrary />);
        storage.deleteNnue.mockImplementationOnce(async () => {
            storage.nnueList = [second];
        });
        fireEvent.click(screen.getByRole("button", { name: "「first」を削除" }));
        await confirmDelete();
        await focused("「second」の設定");

        storage.deleteNnue.mockImplementationOnce(async () => {
            storage.nnueList = [];
        });
        fireEvent.click(screen.getByRole("button", { name: "「second」を削除" }));
        await confirmDelete();
        await focused("ファイルから追加");
    });

    it("削除に失敗したときと取り消したときは、押した「削除」へ戻す", async () => {
        storage.nnueList = [meta({})];
        render(<NnueLibrary />);
        const remove = screen.getByRole("button", { name: "「my-net」を削除" });
        storage.deleteNnue.mockRejectedValueOnce(new Error("busy"));
        fireEvent.click(remove);
        await confirmDelete();
        await focused("「my-net」を削除");

        remove.blur();
        fireEvent.click(remove);
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        await focused("「my-net」を削除");
    });

    it("配布 AI の一覧を取り直せたら、消えた「再試行」から最初の行のボタンへ移す", async () => {
        presetState.hasLoaded = false;
        presetState.refresh.mockImplementationOnce(async () => {
            presetState.hasLoaded = true;
            presetState.presets = [preset({ status: "not-downloaded" })];
        });
        render(<NnueLibrary />);
        const retry = screen.getByRole("button", { name: "再試行" });
        retry.focus();
        await act(async () => {
            fireEvent.click(retry);
        });
        await focused("ダウンロード");
    });
});

describe("NnueLibrary", () => {
    it("保存した AI がなければ使用量は 0 B になる", () => {
        render(<NnueLibrary />);
        expect(screen.getByText(/に保存している AI: 0 B/)).toBeTruthy();
    });

    it("端末に無い配布 AI を測るときは、ダウンロードを確かめてから落とす", async () => {
        presetState.presets = [preset({ status: "not-downloaded", localMetas: [] })];
        render(
            <NnueLibrary
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient: vi.fn(),
                    maxThreads: 4,
                }}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "測る" }));
        expect(await screen.findByText("COCOをダウンロードしますか？")).toBeDefined();
        expect(presetState.download).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "ダウンロードして測る" }));
        await waitFor(() => expect(presetState.download).toHaveBeenCalledWith("coco"));
    });

    it("測るときのダウンロードを断れば、ダウンロードも計測もしない", async () => {
        presetState.presets = [preset({ status: "not-downloaded", localMetas: [] })];
        render(
            <NnueLibrary
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient: vi.fn(),
                    maxThreads: 4,
                }}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "測る" }));
        fireEvent.click(await screen.findByRole("button", { name: "キャンセル" }));
        await waitFor(() => expect(screen.getByRole("button", { name: "測る" })).toBeDefined());
        expect(presetState.download).not.toHaveBeenCalled();
    });

    it("配布 AI の旧版しか端末に無いときは、旧版で測らず最新版をダウンロードして測る", async () => {
        presetState.presets = [
            preset({
                status: "update-available",
                localMetas: [
                    meta({ source: "preset", presetKey: "coco", contentHashSha256: "old" }),
                ],
            }),
        ];
        render(
            <NnueLibrary
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient: vi.fn(),
                    maxThreads: 4,
                }}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "測る" }));
        expect(await screen.findByText("COCOをダウンロードしますか？")).toBeDefined();
        expect(presetState.download).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "ダウンロードして測る" }));
        await waitFor(() => expect(presetState.download).toHaveBeenCalledWith("coco"));
    });

    it("端末の版が配布一覧より新しければ、ダウンロードを求めず、その版を測る", async () => {
        const base = { source: "preset", presetKey: "coco", contentHashSha256: "newer" } as const;
        presetState.presets = [preset({ status: "latest", localMetas: [meta(base)] })];
        const createBenchmarkClient = vi.fn((): EngineClient => {
            throw new Error("no engine");
        });
        render(
            <NnueLibrary
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient,
                    maxThreads: 4,
                }}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "測る" }));
        await waitFor(() => expect(createBenchmarkClient).toHaveBeenCalled());
        expect(screen.queryByText("COCOをダウンロードしますか？")).toBeNull();
    });

    it("配布 AI の行は、ダウンロード前・中・後で同じ高さを確保する", () => {
        // 見えないまま重ねて高さを取る文が、状態によらず同じであることを確かめる。
        const statusClass = (): string => {
            const { unmount } = render(<NnueLibrary />);
            const row = screen.getByTestId("preset-row-status").closest("li");
            const reserved = [
                ...(row?.querySelectorAll(":not(button)[aria-hidden].invisible") ?? []),
            ]
                .map((el) => el.textContent)
                .join("|");
            unmount();
            return reserved;
        };
        presetState.presets = [preset({ status: "not-downloaded" })];
        const before = statusClass();
        presetState.downloadingKey = "coco";
        const during = statusClass();
        presetState.downloadingKey = null;
        presetState.presets = [
            preset({ localMetas: [meta({ source: "preset", presetKey: "coco" })] }),
        ];
        const after = statusClass();
        expect(before).toContain("ダウンロード");
        expect(before).toContain("ファイルを確かめられませんでした");
        expect(during).toBe(before);
        expect(after).toBe(before);
    });

    it("ブラウザとアカウントの両方にある AI は 1 行にまとめ、保存先を両方示す", () => {
        storage.nnueList = [meta({ contentHashSha256: "bbb" })];
        render(<NnueLibrary account={account([accountFile({ sha256Hex: "bbb" })])} />);
        expect(screen.getAllByRole("listitem")).toHaveLength(1);
        expect(screen.getByText("保存先: このブラウザ・アカウント")).toBeDefined();
        expect(screen.queryByRole("button", { name: "アカウントに保存" })).toBeNull();
    });

    it("アップロードが途中のファイルは取り込めず、削除だけできる", () => {
        render(<NnueLibrary account={account([accountFile({ status: "failed" })])} />);
        expect(screen.queryByRole("button", { name: "このブラウザで使う" })).toBeNull();
        expect(
            screen.getByRole("button", { name: "「remote-net.bin」をアカウントから削除" }),
        ).toBeDefined();
    });

    it("アップロードの途中のファイルは、消せない（中断が要る）ので操作を出さない", () => {
        render(<NnueLibrary account={account([accountFile({ status: "pending" })])} />);
        expect(screen.queryByRole("button", { name: /remote-net\.bin/ })).toBeNull();
        expect(screen.queryByRole("button", { name: "このブラウザで使う" })).toBeNull();
    });

    it("両方にある AI の「削除」は両方から消し、「このブラウザから外す」はアカウントに残す", async () => {
        storage.nnueList = [meta({ contentHashSha256: "bbb" })];
        const store = account([accountFile({ sha256Hex: "bbb" })]);
        render(<NnueLibrary account={store} />);
        fireEvent.click(screen.getByRole("button", { name: "「my-net」を削除" }));
        expect(screen.getByRole("alertdialog").textContent).toContain(
            "このブラウザとアカウントから削除します",
        );
        fireEvent.click(screen.getByRole("button", { name: "削除" }));
        await waitFor(() => expect(store.remove).toHaveBeenCalledWith("remote-1"));
        expect(storage.deleteNnue).toHaveBeenCalledWith("local-1");

        vi.clearAllMocks();
        fireEvent.click(screen.getByRole("button", { name: "「my-net」を削除" }));
        fireEvent.click(screen.getByRole("button", { name: "このブラウザから外す" }));
        await waitFor(() => expect(storage.deleteNnue).toHaveBeenCalledWith("local-1"));
        expect(store.remove).not.toHaveBeenCalled();
    });

    it("設定ダイアログの中へのドロップは、AI の追加として受け取らない", () => {
        storage.nnueList = [meta({})];
        render(<NnueLibrary />);
        fireEvent.click(screen.getByRole("button", { name: "「my-net」の設定" }));
        const dialog = screen.getByRole("alertdialog");
        const file = new File([new Uint8Array([1])], "progress.bin");
        fireEvent.dragOver(dialog, { dataTransfer: { files: [file] } });
        fireEvent.drop(dialog, { dataTransfer: { files: [file] } });
        expect(screen.queryByText("AI を追加")).toBeNull();
    });

    it("ページの中へのドロップは、AI の追加として受け取る", async () => {
        render(<NnueLibrary />);
        const file = new File([new Uint8Array([1])], "my-net.bin");
        const area = screen.getByRole("region", { name: "AI の一覧" });
        fireEvent.dragOver(area, { dataTransfer: { files: [file] } });
        fireEvent.drop(area, { dataTransfer: { files: [file] } });
        expect(await screen.findByText("AI を追加")).toBeDefined();
    });

    it("配布 AI と同じ中身のアカウントのファイルも隠さない", () => {
        storage.nnueList = [
            meta({ source: "preset", presetKey: "coco", contentHashSha256: "ccc" }),
        ];
        presetState.presets = [preset({ localMetas: storage.nnueList })];
        render(<NnueLibrary account={account([accountFile({ sha256Hex: "ccc" })])} />);
        expect(screen.getByText("remote-net")).toBeDefined();
    });

    it("配布 AI と同じ中身のアカウントのファイルは、取り込ませず削除だけにする", () => {
        storage.nnueList = [
            meta({
                source: "preset",
                presetKey: "coco",
                contentHashSha256: "ccc",
                displayName: "COCO",
            }),
        ];
        presetState.presets = [preset({ localMetas: storage.nnueList })];
        render(<NnueLibrary account={account([accountFile({ sha256Hex: "ccc" })])} />);
        expect(screen.getByText("配布 AI「COCO」と同じファイルです")).toBeDefined();
        expect(screen.queryByRole("button", { name: "このブラウザで使う" })).toBeNull();
    });

    it("配布一覧を取り終えるまでは、配布 AI を追加した AI に並べない", () => {
        storage.nnueList = [meta({ source: "preset", presetKey: "coco", displayName: "COCO" })];
        presetState.hasFetched = false;
        render(<NnueLibrary />);
        expect(screen.queryByRole("button", { name: "「COCO」を削除" })).toBeNull();
    });

    it("配布一覧に無い配布 AI は追加した AI として並べ、消せるようにする", () => {
        storage.nnueList = [meta({ source: "preset", presetKey: "old", displayName: "OLD" })];
        render(<NnueLibrary />);
        expect(screen.getByRole("button", { name: "「OLD」を削除" })).toBeDefined();
    });

    it("更新のある配布 AI も、旧版を消せる", async () => {
        const local = meta({ id: "old-coco", source: "preset", presetKey: "coco" });
        storage.nnueList = [local];
        presetState.presets = [preset({ status: "update-available", localMetas: [local] })];
        render(<NnueLibrary />);
        fireEvent.click(screen.getByRole("button", { name: "「COCO」を削除" }));
        fireEvent.click(screen.getByRole("button", { name: "削除" }));
        await waitFor(() => expect(storage.deleteNnue).toHaveBeenCalledWith("old-coco"));
    });

    it("アカウントの一覧を取り直す間は、読み込み中の文を出さない", () => {
        const store = account([accountFile({}), accountFile({ id: "p", status: "pending" })]);
        const { rerender } = render(
            <NnueLibrary account={{ ...store, files: [], isLoading: true }} />,
        );
        expect(screen.getByText("アカウントの AI を読み込み中...")).toBeDefined();
        rerender(<NnueLibrary account={{ ...store, isLoading: true }} />);
        expect(screen.queryByText("アカウントの AI を読み込み中...")).toBeNull();
        expect(screen.getAllByRole("listitem")).toHaveLength(2);
    });

    it("アカウントへの保存の途中は、閉じられない理由を下の行に出し、終わると消す", async () => {
        storage.nnueList = [meta({})];
        let finish: () => void = () => {};
        const store = account([]);
        store.upload = () =>
            new Promise((resolve) => {
                finish = resolve;
            });
        render(<NnueLibrary account={store} processingNotice="終わると閉じられます" />);
        expect(screen.queryByText("終わると閉じられます")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "アカウントに保存" }));
        expect(await screen.findByText("終わると閉じられます")).toBeDefined();
        await act(async () => finish());
        expect(screen.queryByText("終わると閉じられます")).toBeNull();
    });

    it("長い名前の知らせは、名前の末尾を残して縮め、全文を title と読み上げに残す", async () => {
        const name = `${"a".repeat(40)}_epoch0800`;
        storage.importFromFile.mockResolvedValueOnce(meta({ displayName: name }));
        const { container } = render(<NnueLibrary />);
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [new File([], "new.bin")] },
        });
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "24" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));
        const full = `「${name}」を追加しました。`;
        expect(await screen.findByText(full)).toBeDefined();
        const short = screen.getByTitle(full);
        expect(short.textContent).toMatch(/^「a+….*epoch0800」を追加しました。$/);
        expect(short.getAttribute("aria-hidden")).toBe("true");
    });

    it("対局中は設定と削除を止め、理由を見出しの横に出す", () => {
        storage.nnueList = [meta({})];
        const { rerender } = render(<NnueLibrary heading="見出し" lockedReason="対局中です" />);
        const reason = screen.getByText("対局中です");
        const settings = screen.getByRole("button", { name: "「my-net」の設定" });
        const remove = screen.getByRole("button", { name: "「my-net」を削除" });
        expect((settings as HTMLButtonElement).disabled).toBe(true);
        expect((remove as HTMLButtonElement).disabled).toBe(true);
        expect(settings.getAttribute("aria-describedby")).toBe(reason.id);
        expect(remove.getAttribute("aria-describedby")).toBe(reason.id);
        // 終局すると、理由の入れ物を残したまま文だけが消える。
        rerender(<NnueLibrary heading="見出し" />);
        expect(reason.isConnected).toBe(true);
        expect(reason.textContent).toBe("");
        expect(settings.hasAttribute("aria-describedby")).toBe(false);
        expect((settings as HTMLButtonElement).disabled).toBe(false);
    });

    it("ほかのエンジンが探索している間は、測れない理由を見出しの横に出す", () => {
        storage.nnueList = [meta({})];
        const engine = Symbol("analysis");
        render(
            <NnueLibrary
                heading="見出し"
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient: vi.fn(),
                    maxThreads: 1,
                }}
            />,
        );
        const measure = screen.getByRole("button", { name: "測る" }) as HTMLButtonElement;
        expect(measure.disabled).toBe(false);
        act(() => engineActivity.setSearching(engine, true));
        try {
            expect(measure.disabled).toBe(true);
            const reason = screen.getByText("対局・解析中は測れません");
            expect(measure.getAttribute("aria-describedby")).toBe(reason.id);
            // 測れないだけで、設定は変えられる。
            const settings = screen.getByRole("button", { name: "「my-net」の設定" });
            expect(settings.hasAttribute("aria-describedby")).toBe(false);
        } finally {
            act(() => engineActivity.setSearching(engine, false));
        }
        expect(screen.queryByText("対局・解析中は測れません")).toBeNull();
    });

    it("見出しの無い画面では、測れない理由を下の固定の行に出し、終わればふだんの文に戻す", () => {
        const saved = meta({ source: "preset", presetKey: "coco", contentHashSha256: "ccc" });
        presetState.presets = [preset({ localMetas: [saved] })];
        const element = () => (
            <NnueLibrary
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient: vi.fn(),
                    maxThreads: 1,
                }}
            />
        );
        const { rerender } = render(element());
        const usual = screen.getByText(/に保存している AI:/).closest("p");
        const measure = () => screen.getByRole("button", { name: "測る" }) as HTMLButtonElement;
        expect(usual?.classList).not.toContain("invisible");
        expect(measure().hasAttribute("aria-describedby")).toBe(false);

        presetState.downloadingKey = "ramu";
        rerender(element());
        expect(measure().disabled).toBe(true);
        const reason = screen.getByText("ダウンロードが終わるまで、AI の追加や計測はできません");
        expect(measure().getAttribute("aria-describedby")).toBe(reason.id);
        expect(reason.classList).not.toContain("invisible");
        // 場所は取ったままにし、行の高さを変えない。
        expect(usual?.isConnected).toBe(true);
        expect(usual?.classList).toContain("invisible");

        presetState.downloadingKey = null;
        rerender(element());
        expect(measure().disabled).toBe(false);
        expect(
            screen.queryByText("ダウンロードが終わるまで、AI の追加や計測はできません"),
        ).toBeNull();
        expect(usual?.classList).not.toContain("invisible");
    });

    it("測っている間は、ほかの AI の「測る」に理由を結び付ける", async () => {
        storage.nnueList = [
            meta({ id: "a", displayName: "first", contentHashSha256: "a" }),
            meta({ id: "b", displayName: "second", contentHashSha256: "b" }),
        ];
        render(
            <NnueLibrary
                speed={{
                    environment: { engineVersion: "wasm:test", threaded: true },
                    createBenchmarkClient: () =>
                        ({
                            init: () => new Promise(() => {}),
                            subscribe: () => () => {},
                            stop: async () => {},
                            dispose: async () => {},
                        }) as unknown as EngineClient,
                    maxThreads: 1,
                }}
            />,
        );
        const [first, second] = screen.getAllByRole("button", { name: /測る/ });
        fireEvent.click(first);
        const reason = await screen.findByText("ほかの計測が終わってから測れます");
        expect(second).toHaveProperty("disabled", true);
        expect(second.getAttribute("aria-describedby")).toBe(reason.id);
        expect(first.hasAttribute("aria-describedby")).toBe(false);
    });

    it("アカウントへの保存は読み出し中から二重に押せず、読み出せなければ知らせる", async () => {
        storage.nnueList = [meta({})];
        let finishRead: (value: Blob) => void = () => {};
        storage.loadBlob = vi.fn(
            () =>
                new Promise<Blob>((resolve) => {
                    finishRead = resolve;
                }),
        );
        const store = account([]);
        render(<NnueLibrary account={store} />);
        const upload = screen.getByRole("button", { name: "アカウントに保存" });
        fireEvent.click(upload);
        await waitFor(() => expect((upload as HTMLButtonElement).disabled).toBe(true));
        finishRead(new Blob([new Uint8Array([1])]));
        await waitFor(() => expect(store.upload).toHaveBeenCalledTimes(1));
        // 端末に保存してあるハッシュを渡し、アップロード前にファイル全体を読み直させない。
        expect(store.upload).toHaveBeenCalledWith(expect.any(File), "local-1", "aaa");

        storage.loadBlob = vi.fn(async () => {
            throw new Error("read failed");
        });
        cleanup();
        render(<NnueLibrary account={account([])} />);
        fireEvent.click(screen.getByRole("button", { name: "アカウントに保存" }));
        expect(await screen.findByText("「my-net」を読み出せませんでした。")).toBeDefined();
    });
});
