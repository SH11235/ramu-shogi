import { PROGRESS_COEFFICIENTS_SIZE } from "@shogi/app-core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NnueFvScaleInputDialog } from "./NnueFvScaleInputDialog";

afterEach(cleanup);
describe("LayerStacks model settings", () => {
    it("names rshogi progresskpabsq16 under the Q16 option, apart from the f32 option", () => {
        render(
            <NnueFvScaleInputDialog
                editing
                fileName="model"
                initialFvScale={16}
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        const mode = screen.getByLabelText("LayerStacks の振り分け方式") as HTMLSelectElement;
        const labelOf = (value: string) =>
            Array.from(mode.options).find((option) => option.value === value)?.textContent ?? "";
        expect(labelOf("progresskpabsq16")).toContain("rshogi / tatara progresskpabsq16");
        expect(labelOf("progresskpabsq16")).toContain("Q16");
        expect(labelOf("progresskpabs")).toContain("f32");
        expect(labelOf("progresskpabs")).not.toContain("progresskpabsq16");
    });
    it("offers Q16 progressN with only compatible bucket counts", () => {
        render(
            <NnueFvScaleInputDialog
                editing
                fileName="model"
                initialFvScale={16}
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        fireEvent.change(screen.getByLabelText("LayerStacks の振り分け方式"), {
            target: { value: "progresskpabsq16" },
        });
        const buckets = screen.getByLabelText(
            "進行度バケット数（2・4・8・16）",
        ) as HTMLSelectElement;
        expect(Array.from(buckets.options, (option) => option.value)).toEqual([
            "",
            "2",
            "4",
            "8",
            "16",
        ]);
        fireEvent.change(buckets, { target: { value: "8" } });
        expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(
            true,
        );
        expect(
            screen.getByLabelText("進行度係数ファイル（f64 LE、2 バケット以上では必須）"),
        ).toBeDefined();
    });
    it("requires an explicit progress bucket count", () => {
        render(
            <NnueFvScaleInputDialog
                editing
                fileName="model"
                initialFvScale={16}
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        fireEvent.change(screen.getByRole("combobox"), { target: { value: "progresskpabs" } });
        expect((screen.getByLabelText("進行度バケット数（1〜16）") as HTMLInputElement).value).toBe(
            "",
        );
        expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(
            true,
        );
    });
    it("disables mode, count, and save while coefficients are being read", async () => {
        render(
            <NnueFvScaleInputDialog
                editing
                fileName="model"
                initialFvScale={16}
                initialLayerStacks={{ bucketMode: "progresskpabs", progressBuckets: 1 }}
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        let finish: (bytes: ArrayBuffer) => void = () => {};
        const file = {
            size: PROGRESS_COEFFICIENTS_SIZE,
            arrayBuffer: () =>
                new Promise<ArrayBuffer>((resolve) => {
                    finish = resolve;
                }),
        };
        fireEvent.change(
            screen.getByLabelText("進行度係数ファイル（f64 LE、2 バケット以上では必須）"),
            { target: { files: [file] } },
        );
        expect((screen.getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
        expect(
            (screen.getByLabelText("進行度バケット数（1〜16）") as HTMLInputElement).disabled,
        ).toBe(true);
        expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(
            true,
        );
        await act(async () => finish(new ArrayBuffer(PROGRESS_COEFFICIENTS_SIZE)));
        await waitFor(() =>
            expect(
                (screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled,
            ).toBe(false),
        );
    });
    it("requires an explicit mode for an existing LayerStacks model", async () => {
        const onConfirm = vi.fn();
        render(
            <NnueFvScaleInputDialog
                editing
                requireLayerStacks
                fileName="model.nnue"
                initialFvScale={16}
                onConfirm={onConfirm}
                onCancel={() => {}}
            />,
        );
        const save = screen.getByRole("button", { name: "保存" }) as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        fireEvent.change(screen.getByRole("combobox"), { target: { value: "kingrank9" } });
        expect(save.disabled).toBe(false);
        fireEvent.click(save);
        await waitFor(() =>
            expect(onConfirm).toHaveBeenCalledWith(16, "model", { bucketMode: "kingrank9" }),
        );
    });
    it("blocks multi-bucket progress models without coefficients", () => {
        render(
            <NnueFvScaleInputDialog
                editing
                requireLayerStacks
                fileName="model"
                initialFvScale={16}
                initialLayerStacks={{ bucketMode: "progresskpabs", progressBuckets: 9 }}
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(
            true,
        );
        fireEvent.change(screen.getByLabelText("進行度バケット数（1〜16）"), {
            target: { value: "1" },
        });
        expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(
            false,
        );
    });
    it("係数ファイルの失敗を、送らずに見える決定の行のすぐ上に出し、選び直すと消す", async () => {
        render(
            <NnueFvScaleInputDialog
                fileName="model.nnue"
                notice="すでに追加されています"
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        expect(screen.getByRole("status").textContent).toBe("すでに追加されています");
        const mode = screen.getByLabelText("LayerStacks の振り分け方式");
        fireEvent.change(mode, { target: { value: "progresskpabsq16" } });
        fireEvent.change(
            screen.getByLabelText("進行度係数ファイル（f64 LE、2 バケット以上では必須）"),
            { target: { files: [new File(["x"], "bad.bin")] } },
        );
        const alert = await screen.findByRole("alert");
        const footer = screen.getByRole("button", { name: "追加" }).parentElement;
        expect(alert.parentElement?.nextElementSibling).toBe(footer);
        fireEvent.change(mode, { target: { value: "kingrank9" } });
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
