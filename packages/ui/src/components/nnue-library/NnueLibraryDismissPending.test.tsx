import type { NnueMeta, NnueStorage } from "@shogi/app-core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NnueProvider } from "../../providers/NnueContext";
import { NnueLibrary } from "./NnueLibrary";

const COMPATIBLE = { isCompatible: true };

function deferred<T>() {
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((_resolve, onReject) => {
        reject = onReject;
    });
    return { promise, reject };
}

function renderLibrary(validateNnueHeader?: () => Promise<{ isCompatible: boolean }>) {
    const saved = new Map<string, NnueMeta>();
    const save = vi.fn(async (id: string, _data: Blob | Uint8Array, meta: NnueMeta) => {
        saved.set(id, meta);
    });
    const listMeta = vi.fn(async () => [...saved.values()]);
    const storage: NnueStorage = {
        capabilities: { supportsFileImport: true, supportsPathImport: false, supportsLoad: false },
        save,
        listMeta,
        getUsage: async () => ({ used: 0 }),
        getMeta: async (id) => saved.get(id) ?? null,
        listByContentHash: async (hash) =>
            [...saved.values()].filter((meta) => meta.contentHashSha256 === hash),
        listByPresetKey: async () => [],
        delete: async () => {},
        updateMeta: async () => {},
    };
    const tree = (key: string) => (
        <NnueProvider storage={storage} validateNnueHeader={validateNnueHeader}>
            <NnueLibrary key={key} />
        </NnueProvider>
    );
    const { container, rerender } = render(tree("start"));
    const remountLibrary = () => rerender(tree("return"));
    const pick = (file: File) =>
        fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
            target: { files: [file] },
        });
    return { listMeta, pick, remountLibrary, save, saved };
}

const fixtureFile = (name: string, byte = 1) => new File([new Uint8Array([byte])], name);

async function submitDraft(fvScale = "24") {
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: fvScale } });
    fireEvent.click(within(dialog).getByRole("button", { name: "追加" }));
    return dialog;
}

describe("ブラウザの AI 追加中の画面を閉じる", () => {
    it("追加のときの確認を待たずに Esc で閉じ、遅いエラーは一覧にだけ出す", async () => {
        const preflight = deferred<{ isCompatible: boolean }>();
        // 選んだときの確かめは通し、追加のときの確かめを待たせる。
        const validate = vi
            .fn(async () => COMPATIBLE)
            .mockImplementationOnce(async () => COMPATIBLE)
            .mockImplementationOnce(() => preflight.promise);
        const { listMeta, pick, save } = renderLibrary(validate);
        await waitFor(() => expect(listMeta).toHaveBeenCalledOnce());
        pick(fixtureFile("first-preflight.bin"));
        const dialog = await submitDraft();

        await waitFor(() => expect(validate).toHaveBeenCalledTimes(2));
        expect(dialog.getAttribute("aria-busy")).toBe("true");
        expect(within(dialog).getByRole("button", { name: "閉じる" })).toBeTruthy();
        fireEvent.keyDown(dialog, { key: "Escape" });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(screen.getByRole("button", { name: "ファイルから追加" })).toHaveProperty(
            "disabled",
            true,
        );
        expect(screen.getByRole("link", { name: "GitHub Issues" })).toBeTruthy();
        pick(fixtureFile("not-queued.bin", 2));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(save).not.toHaveBeenCalled();

        await act(async () => preflight.reject(new Error("fake preflight failed")));
        expect((await screen.findByRole("alert")).textContent).toMatch(/形式/);
        expect(screen.queryByRole("alertdialog")).toBeNull();
        pick(fixtureFile("later-draft.bin", 3));
        const later = await screen.findByRole("alertdialog");
        expect(within(later).getByText(/later-draft\.bin/)).toBeTruthy();
        expect(
            (within(later).getByRole("textbox", { name: "表示名" }) as HTMLInputElement).value,
        ).toBe("later-draft");
        expect((within(later).getByRole("spinbutton") as HTMLInputElement).value).toBe("");
        expect(within(later).queryByRole("alert")).toBeNull();
    });

    it("追加のときの確認中に画面を開き直しても、前の失敗で次の入力を失わない", async () => {
        const preflight = deferred<{ isCompatible: boolean }>();
        // 選んだときの確かめは通し、追加のときの確かめを待たせる。
        const validate = vi
            .fn(async () => COMPATIBLE)
            .mockImplementationOnce(async () => COMPATIBLE)
            .mockImplementationOnce(() => preflight.promise);
        const { listMeta, pick, remountLibrary, save } = renderLibrary(validate);
        await waitFor(() => expect(listMeta).toHaveBeenCalledOnce());
        pick(fixtureFile("abandoned-preflight.bin"));
        const oldDialog = await submitDraft();
        await waitFor(() => expect(validate).toHaveBeenCalledTimes(2));
        fireEvent.click(within(oldDialog).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();

        remountLibrary();
        pick(fixtureFile("new-file.bin", 9));
        const next = await screen.findByRole("alertdialog");
        fireEvent.change(within(next).getByRole("spinbutton"), { target: { value: "29" } });
        fireEvent.change(within(next).getByRole("textbox", { name: "表示名" }), {
            target: { value: "別の AI" },
        });

        await act(async () => preflight.reject(new Error("fake old preflight failed")));
        expect(screen.getByRole("alertdialog")).toBe(next);
        expect(within(next).queryByRole("alert")).toBeNull();
        expect(within(next).getByText(/new-file\.bin/)).toBeTruthy();
        expect(
            (within(next).getByRole("textbox", { name: "表示名" }) as HTMLInputElement).value,
        ).toBe("別の AI");
        expect((within(next).getByRole("spinbutton") as HTMLInputElement).value).toBe("29");
        expect(within(next).getByRole("button", { name: "追加" })).toHaveProperty(
            "disabled",
            false,
        );
        expect(validate).toHaveBeenCalledTimes(3);
        expect(save).not.toHaveBeenCalled();
    });

    it("保存済みで一覧待ちでも閉じられ、一覧失敗後も同じデータを二重に保存しない", async () => {
        const refresh = deferred<NnueMeta[]>();
        const { listMeta, pick, save, saved } = renderLibrary();
        await waitFor(() => expect(listMeta).toHaveBeenCalledOnce());
        listMeta.mockImplementationOnce(() => refresh.promise);
        pick(fixtureFile("first-save.bin"));
        const dialog = await submitDraft();

        await waitFor(() => expect(listMeta).toHaveBeenCalledTimes(2));
        expect(save).toHaveBeenCalledOnce();
        expect(saved.size).toBe(1);
        fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();

        await act(async () => refresh.reject(new Error("fake list refresh failed")));
        await screen.findByText("「first-save」を追加しました。");
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.queryByRole("alertdialog")).toBeNull();
        pick(fixtureFile("same-bytes-new-name.bin"));
        expect(
            within(await screen.findByRole("alertdialog")).getByText(/same-bytes-new-name\.bin/),
        ).toBeTruthy();
        await submitDraft("30");
        await screen.findByText("同じファイルが「first-save」として追加済みです。");
        const settings = screen.getByRole("alertdialog", { name: "AI の設定" });
        expect((within(settings).getByRole("spinbutton") as HTMLInputElement).value).toBe("24");
        expect(save).toHaveBeenCalledOnce();
        expect(saved.size).toBe(1);
    });
});
