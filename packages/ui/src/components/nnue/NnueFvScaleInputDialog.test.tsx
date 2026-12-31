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
    it("変えた項目だけを保存に渡し、振り分け方式・バケット数・係数はまとめて渡す", async () => {
        const layerStacks = { bucketMode: "progresskpabs", progressBuckets: 1 } as const;
        const save = async (edit: () => void) => {
            const onConfirm = vi.fn();
            render(
                <NnueFvScaleInputDialog
                    editing
                    fileName="model.nnue"
                    initialFvScale={16}
                    initialLayerStacks={{ ...layerStacks, progressCoeffBase64: "AAAA" }}
                    onConfirm={onConfirm}
                    onCancel={() => {}}
                />,
            );
            edit();
            await act(async () => fireEvent.click(screen.getByRole("button", { name: "保存" })));
            cleanup();
            return onConfirm.mock.calls[0][3];
        };
        const name = () => screen.getByRole("textbox", { name: "表示名" });

        expect(await save(() => {})).toEqual({});
        expect(
            await save(() => fireEvent.change(name(), { target: { value: "新しい名前" } })),
        ).toEqual({ displayName: "新しい名前" });
        expect(
            await save(() => {
                fireEvent.change(name(), { target: { value: "変えかけ" } });
                fireEvent.change(name(), { target: { value: "model" } });
                fireEvent.change(screen.getByLabelText("FV_SCALE (1〜100)"), {
                    target: { value: "24" },
                });
            }),
        ).toEqual({ fvScale: 24 });
        expect(
            await save(() =>
                fireEvent.change(screen.getByRole("combobox"), { target: { value: "kingrank9" } }),
            ),
        ).toEqual({ layerStacks: { bucketMode: "kingrank9" } });
        expect(
            await save(() =>
                fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } }),
            ),
        ).toEqual({ layerStacks: undefined });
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
            expect(onConfirm).toHaveBeenCalledWith(
                16,
                "model",
                { bucketMode: "kingrank9" },
                { layerStacks: { bucketMode: "kingrank9" } },
            ),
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
        expect(footer?.contains(alert)).toBe(true);
        fireEvent.change(mode, { target: { value: "kingrank9" } });
        expect(screen.queryByRole("alert")).toBeNull();
    });
    it("選び直した係数ファイルが読めなければ、前の係数では保存できない", async () => {
        const onConfirm = vi.fn();
        render(
            <NnueFvScaleInputDialog
                editing
                fileName="model"
                initialFvScale={16}
                initialLayerStacks={{
                    bucketMode: "progresskpabsq16",
                    progressBuckets: 8,
                    progressCoeffBase64: "previous",
                }}
                onConfirm={onConfirm}
                onCancel={() => {}}
            />,
        );
        const save = screen.getByRole("button", { name: "保存" }) as HTMLButtonElement;
        expect(save.disabled).toBe(false);
        const input = screen.getByLabelText(/^進行度係数ファイル/);
        const nonFinite = new Uint8Array(PROGRESS_COEFFICIENTS_SIZE);
        new DataView(nonFinite.buffer).setFloat64(0, Number.POSITIVE_INFINITY, true);
        for (const bad of [new Uint8Array(1), nonFinite]) {
            fireEvent.change(input, { target: { files: [new File([bad], "bad.bin")] } });
            await screen.findByRole("alert");
            expect(screen.getByText("係数ファイル未設定")).toBeDefined();
            expect(save.disabled).toBe(true);
            // 失敗の文を消す操作をしても、保存できるようにはならない。
            fireEvent.change(screen.getByLabelText(/^進行度バケット数/), {
                target: { value: "4" },
            });
            expect(save.disabled).toBe(true);
        }
        const good = new File([new Uint8Array(PROGRESS_COEFFICIENTS_SIZE)], "good.bin");
        fireEvent.change(input, { target: { files: [good] } });
        await screen.findByText("係数ファイル設定済み");
        fireEvent.click(save);
        await waitFor(() => expect(onConfirm).toHaveBeenCalledOnce());
        expect(onConfirm.mock.calls[0][2].progressCoeffBase64).not.toBe("previous");
    });
    it.each(["", "progresskpabs"])(
        "方式を Q16 から「%s」に変えて戻すと、係数ファイルの欄も空に戻り、同じファイルを選び直せる",
        async (other) => {
            render(
                <NnueFvScaleInputDialog
                    fileName="model.nnue"
                    initialFvScale={16}
                    onConfirm={vi.fn()}
                    onCancel={() => {}}
                />,
            );
            const mode = screen.getByLabelText("LayerStacks の振り分け方式");
            const coefficients = () =>
                screen.getByLabelText<HTMLInputElement>(
                    "進行度係数ファイル（f64 LE、2 バケット以上では必須）",
                );
            const file = new File([new Uint8Array(PROGRESS_COEFFICIENTS_SIZE)], "coef.bin");
            fireEvent.change(mode, { target: { value: "progresskpabsq16" } });
            fireEvent.change(coefficients(), { target: { files: [file] } });
            await screen.findByText("係数ファイル設定済み");
            expect(coefficients().files).toHaveLength(1);

            fireEvent.change(mode, { target: { value: other } });
            fireEvent.change(mode, { target: { value: "progresskpabsq16" } });
            expect(screen.getByText("係数ファイル未設定")).toBeDefined();
            expect(coefficients().files).toHaveLength(0);
            fireEvent.change(coefficients(), { target: { files: [file] } });
            expect(await screen.findByText("係数ファイル設定済み")).toBeDefined();
        },
    );
    it("押せない間は足りない項目を示し、そろうと消す", async () => {
        render(
            <NnueFvScaleInputDialog
                fileName="model.nnue"
                onConfirm={vi.fn()}
                onCancel={() => {}}
            />,
        );
        const add = screen.getByRole("button", { name: "追加" }) as HTMLButtonElement;
        const reason = () =>
            document.getElementById(add.getAttribute("aria-describedby") ?? "")?.textContent;
        expect(reason()).toBe("FV_SCALE を入力してください");
        fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "24" } });
        expect(reason()).toBe("");
        expect(add.disabled).toBe(false);

        fireEvent.change(screen.getByLabelText("LayerStacks の振り分け方式"), {
            target: { value: "progresskpabsq16" },
        });
        expect(reason()).toContain("2、4、8、16");
        fireEvent.change(screen.getByLabelText("進行度バケット数（2・4・8・16）"), {
            target: { value: "8" },
        });
        expect(reason()).toContain("進行度係数ファイルが必要です");
        expect(add.disabled).toBe(true);
    });
});
