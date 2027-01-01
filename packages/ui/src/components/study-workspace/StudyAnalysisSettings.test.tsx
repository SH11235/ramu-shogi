import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ANALYSIS_SETTINGS } from "../shogi-match/types";
import { StudyAnalysisSettings } from "./StudyAnalysisSettings";
import type { StudyAnalysisSettingsForm } from "./useStudyAnalysis";

const createForm = (
    overrides: Partial<StudyAnalysisSettingsForm> = {},
): StudyAnalysisSettingsForm => ({
    settings: DEFAULT_ANALYSIS_SETTINGS,
    onSettingsChange: vi.fn(),
    nnueSelection: { presetKey: "ramu", nnueId: null },
    onNnueSelectionChange: vi.fn(),
    presets: [],
    nnueList: [],
    builtinEngine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "0.0.0" },
    isNnueListLoading: false,
    engines: [{ id: "wasm", label: "内蔵エンジン", kind: "internal" }],
    engineId: "wasm",
    maxThreads: 8,
    onEngineIdChange: vi.fn(),
    ...overrides,
});

const reading = {
    nodeId: "root",
    selection: { presetKey: "ramu", nnueId: null },
    multiPv: 1,
    threads: 4,
    depth: null,
};

const renderSettings = (form: StudyAnalysisSettingsForm = createForm()) =>
    render(
        <StudyAnalysisSettings open onOpenChange={vi.fn()} isMobile={false} form={form} canStart />,
    );

const threadSelect = () =>
    screen.getByRole("combobox", { name: "スレッド数" }) as HTMLSelectElement;
const optionLabels = () =>
    within(threadSelect())
        .getAllByRole("option")
        .map((option) => option.textContent);

describe("StudyAnalysisSettings", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("スレッド数は、使う数を添えた自動と、1 からエンジンの上限までを選べる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        renderSettings();
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(threadSelect().value).toBe("0");
        expect(optionLabels()).toEqual(["自動（4）", "1", "2", "3", "4", "5", "6", "7", "8"]);
    });

    it("上限を超えて保存してある数は、上限として見せる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 16 });
        renderSettings(
            createForm({
                maxThreads: 6,
                settings: { ...DEFAULT_ANALYSIS_SETTINGS, studyThreads: 12 },
            }),
        );
        expect(optionLabels().at(-1)).toBe("6");
        expect(threadSelect().value).toBe("6");
    });

    it("端末の論理 CPU 数を超えて保存してある数も、選べる上限として見せる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
        renderSettings(createForm({ settings: { ...DEFAULT_ANALYSIS_SETTINGS, studyThreads: 8 } }));
        expect(optionLabels().at(-1)).toBe("4");
        expect(threadSelect().value).toBe("4");
    });

    it("選んだスレッド数を保存する", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const form = createForm();
        renderSettings(form);
        fireEvent.change(threadSelect(), { target: { value: "4" } });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(form.onSettingsChange).toHaveBeenCalledWith({
            ...DEFAULT_ANALYSIS_SETTINGS,
            studyThreads: 4,
        });
    });

    it("1 スレッドしか使えないときは、スレッド数を出さない", () => {
        renderSettings(createForm({ maxThreads: 1 }));
        expect(screen.queryByRole("combobox", { name: "スレッド数" })).toBeNull();
    });

    it("配布一覧がまだ無くても、選んでいる端末の COCO を表示し、簡易 AI に切り替えられる", () => {
        const onNnueSelectionChange = vi.fn();
        renderSettings(
            createForm({
                nnueSelection: { presetKey: "coco", nnueId: null },
                onNnueSelectionChange,
                presets: [],
                isPresetsLoading: true,
                nnueList: [
                    {
                        id: "coco-1",
                        displayName: "COCO",
                        originalFileName: "coco.nnue",
                        size: 1,
                        contentHashSha256: "hash",
                        source: "preset",
                        presetKey: "coco",
                        createdAt: 0,
                        verified: true,
                        fvScale: 14,
                    },
                ],
            }),
        );
        const select = screen.getByRole("combobox", { name: "使う AI" }) as HTMLSelectElement;
        expect(select.value).toBe("preset:coco");
        expect(select.selectedOptions[0]?.textContent).toBe("COCO");
        fireEvent.change(select, { target: { value: "material" } });
        expect(onNnueSelectionChange).toHaveBeenCalledWith({ presetKey: null, nnueId: null });
    });

    it("解析の準備中・実行中は、使う AI を切り替えさせない", () => {
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={false}
                form={createForm()}
                canStart={false}
            />,
        );
        expect(
            (screen.getByRole("combobox", { name: "使う AI" }) as HTMLSelectElement).disabled,
        ).toBe(true);
    });
    it("読む途中のスレッド変更は、キャンセルすると元の値に戻り、読み直すと保存する", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const form = createForm();
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={false}
                form={form}
                canStart
                reading={{ ...reading, depth: 18 }}
            />,
        );
        const select = threadSelect();
        const change = () => fireEvent.change(select, { target: { value: "2" } });
        change();
        expect(screen.getByRole("alertdialog", { name: "読み直しますか？" }).textContent).toContain(
            "深さ 18 までの値は保存されています。",
        );
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(select.value).toBe("0");
        expect(form.onSettingsChange).not.toHaveBeenCalled();
        change();
        fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        change();
        const overlay = screen.getByRole("alertdialog").previousElementSibling;
        if (!overlay) throw new Error("確認の幕がありません");
        fireEvent.click(overlay);
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(form.onSettingsChange).not.toHaveBeenCalled();
        change();
        fireEvent.click(screen.getByRole("button", { name: "読み直す" }));
        expect(form.onSettingsChange).toHaveBeenCalledWith({ ...form.settings, studyThreads: 2 });
    });

    it("別タブで保存した候補手数を選ぶと確認し、読み始めの候補手数を選ぶと保存だけする", () => {
        const form = createForm({ settings: { ...DEFAULT_ANALYSIS_SETTINGS, deepMultiPv: 5 } });
        const restart = vi.fn();
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={false}
                form={form}
                canStart
                reading={reading}
                onReadingSettingsChange={restart}
            />,
        );
        const pv = within(screen.getByRole("group", { name: "候補手の数" }));
        fireEvent.click(pv.getByRole("button", { name: "5" }));
        fireEvent.click(screen.getByRole("button", { name: "読み直す" }));
        expect(restart).toHaveBeenCalledTimes(1);
        expect(form.onSettingsChange).not.toHaveBeenCalled();
        fireEvent.click(pv.getByRole("button", { name: "1" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(form.onSettingsChange).toHaveBeenCalledWith({ ...form.settings, deepMultiPv: 1 });
        expect(restart).toHaveBeenCalledTimes(1);
    });

    it("読む途中も時間はすぐ変えられ、AI の変更だけを確認できる", () => {
        const form = createForm();
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={false}
                form={form}
                canStart
                reading={reading}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "3秒" }));
        expect(form.onSettingsChange).toHaveBeenCalledWith({
            ...form.settings,
            batchAnalysisTimeMs: 3000,
        });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        fireEvent.change(screen.getByRole("combobox", { name: "使う AI" }), {
            target: { value: "material" },
        });
        expect(screen.getByRole("alertdialog").textContent).toContain(
            "ここまでの値は保存されています。",
        );
        expect(form.onNnueSelectionChange).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "読み直す" }));
        expect(form.onNnueSelectionChange).toHaveBeenCalledWith({ presetKey: null, nnueId: null });
    });

    it.each([
        ["読みの停止", { reading: undefined }],
        ["全体の解析", { fullAnalysisActive: true }],
        ["詰み探索による編集の停止", { editingBlocked: true }],
    ] as const)("%sで読み直しの確認を閉じ、変更を保存しない", (_, changes) => {
        const form = createForm();
        const props = {
            open: true,
            onOpenChange: vi.fn(),
            isMobile: false,
            form,
            canStart: true,
            reading,
        };
        const view = render(<StudyAnalysisSettings {...props} />);
        const counts = within(screen.getByRole("group", { name: "候補手の数" }));
        fireEvent.click(counts.getByRole("button", { name: "5" }));
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        view.rerender(<StudyAnalysisSettings {...props} {...changes} />);
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(form.onSettingsChange).not.toHaveBeenCalled();
    });

    it("全体の解析の確認では、読んでいても AI の変更をすぐ下書きに反映する", () => {
        const form = createForm();
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={false}
                form={form}
                canStart
                reading={reading}
                start={{ count: 2, disabled: false, stopsReading: true, onStart: vi.fn() }}
            />,
        );
        fireEvent.change(screen.getByRole("combobox", { name: "使う AI" }), {
            target: { value: "material" },
        });
        expect(form.onNnueSelectionChange).toHaveBeenCalledWith({ presetKey: null, nnueId: null });
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("全体の解析中は AI・時間・スレッド数を固定し、終了後は案内を更新する", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const props = {
            open: true,
            onOpenChange: vi.fn(),
            isMobile: false,
            form: createForm(),
            canStart: true,
        };
        const { rerender } = render(<StudyAnalysisSettings {...props} fullAnalysisActive />);
        const status = screen.getByRole("status");
        expect(status.textContent).toBe(
            "全体の解析の途中は、使う AI・時間・スレッド数を変えられません。解析を止めると変えられます。",
        );
        const time = screen.getByRole("button", { name: "3秒" });
        const ai = screen.getByRole("combobox", { name: "使う AI" });
        expect([time, ai, threadSelect()].every((field) => field.matches(":disabled"))).toBe(true);
        const pv = within(screen.getByRole("group", { name: "候補手の数" }));
        fireEvent.click(pv.getByRole("button", { name: "5" }));
        expect(props.form.onSettingsChange).toHaveBeenCalledWith({
            ...props.form.settings,
            deepMultiPv: 5,
        });
        rerender(<StudyAnalysisSettings {...props} />);
        expect(status.textContent).toBe("解析が終わったので変えられます。");
        expect([time, ai, threadSelect()].some((field) => field.matches(":disabled"))).toBe(false);
        rerender(<StudyAnalysisSettings {...props} open={false} />);
        rerender(<StudyAnalysisSettings {...props} />);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it.each([
        ["スマートフォン", true],
        ["PC", false],
    ])("%sでは、全体の解析を始めるボタンと注意を、送る箱の外に固定する", (_, isMobile) => {
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={isMobile}
                form={createForm()}
                canStart
                start={{ count: 3, disabled: false, stopsReading: true, onStart: vi.fn() }}
            />,
        );
        const start = screen.getByRole("button", { name: "3 局面を解析する" });
        for (const fixed of [start, screen.getByRole("note")]) {
            expect(fixed.closest(".overflow-y-auto")).toBeNull();
        }
        expect(
            screen.getByRole("combobox", { name: "使う AI" }).closest(".overflow-y-auto"),
        ).toBeTruthy();
    });

    it("解析が必要な局面があるときだけ開始できる", () => {
        const onStart = vi.fn();
        const props = {
            open: true,
            onOpenChange: vi.fn(),
            isMobile: false,
            form: createForm(),
            canStart: true,
        };
        const start = { count: 0, disabled: false, stopsReading: true, onStart };
        const { rerender } = render(<StudyAnalysisSettings {...props} start={start} />);
        const none = screen.getByRole("button", { name: "解析する局面はありません" });
        expect((none as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(none);
        expect(onStart).not.toHaveBeenCalled();
        expect(screen.getByRole("note").textContent).toContain(
            "1 手の時間を延ばすと、解析し直せます",
        );

        rerender(<StudyAnalysisSettings {...props} start={{ ...start, count: 3 }} />);
        expect(screen.getByRole("note").textContent).toBe(
            "いまの局面の解析は休み、全体の解析が終わると続きを読みます。",
        );
        fireEvent.click(screen.getByRole("button", { name: "3 局面を解析する" }));
        expect(onStart).toHaveBeenCalledTimes(1);
        rerender(
            <StudyAnalysisSettings
                {...props}
                start={{ ...start, count: 3, stopsReading: false }}
            />,
        );
        expect(screen.queryByRole("note")).toBeNull();
    });

    it.each([false, true])("設定の下端に「閉じる」を置く（スマートフォン: %s）", (isMobile) => {
        const onOpenChange = vi.fn();
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={onOpenChange}
                isMobile={isMobile}
                form={createForm()}
                canStart
            />,
        );
        expect(screen.getByText("変更はすぐ保存されます")).toBeTruthy();
        const close = screen
            .getAllByRole("button", { name: "閉じる" })
            .find((button) => button.textContent === "閉じる");
        if (!close) throw new Error("「閉じる」のボタンがありません");
        fireEvent.click(close);
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("切り替えを入れても、説明の場所を残したまま状態の文に入れ替える", () => {
        const props = {
            open: true,
            onOpenChange: vi.fn(),
            isMobile: false,
            form: createForm(),
            canStart: true,
        };
        const setting = { count: 2, onChange: vi.fn() };
        const { rerender } = render(
            <StudyAnalysisSettings {...props} bookSetting={{ ...setting, enabled: false }} />,
        );
        const description = screen.getByText(/条件と結果をこの端末に残します/);
        expect(description.classList.contains("invisible")).toBe(false);
        rerender(<StudyAnalysisSettings {...props} bookSetting={{ ...setting, enabled: true }} />);
        expect(description.isConnected).toBe(true);
        expect(description.classList.contains("invisible")).toBe(true);
        expect(screen.getByText("この研究ノートの記録: 2 回")).toBeTruthy();
    });
});
it("解析エンジンが 1 つだけなら選ぶ欄を出さない。複数あれば選べて、外部エンジンでは「使う AI」を出さない", () => {
    const single = renderSettings();
    expect(screen.queryByRole("combobox", { name: "解析エンジン" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "使う AI" })).toBeTruthy();
    single.unmount();

    const engines = [
        { id: "native", label: "内蔵エンジン", kind: "internal" as const },
        { id: "ext-1", label: "MyEngine", kind: "external" as const },
    ];
    const form = createForm({ engines, engineId: "native" });
    const multi = renderSettings(form);
    fireEvent.change(screen.getByRole("combobox", { name: "解析エンジン" }), {
        target: { value: "ext-1" },
    });
    expect(form.onEngineIdChange).toHaveBeenCalledWith("ext-1");
    multi.unmount();

    renderSettings(createForm({ engines, engineId: "ext-1" }));
    expect(screen.queryByRole("combobox", { name: "使う AI" })).toBeNull();
});
