import { NONE_NNUE_SELECTION } from "@shogi/app-core";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DISPLAY_SETTINGS } from "../types";
import { MobileSettingsSheet } from "./MobileSettingsSheet";

type Props = ComponentProps<typeof MobileSettingsSheet>;

const side = { enabled: true, mainMs: 600_000, byoyomiMs: 10_000 };

function renderSheet(overrides: Partial<Props> = {}) {
    const props: Props = {
        sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "builtin" } },
        onSidesChange: vi.fn(),
        analysisEngineId: "builtin",
        onAnalysisEngineIdChange: vi.fn(),
        timeSettings: { sente: side, gote: side } as Props["timeSettings"],
        onTimeSettingsChange: vi.fn(),
        passRightsSettings: {
            enabled: true,
            senteInitialCount: 1,
            goteInitialCount: 1,
        },
        onPassRightsSettingsChange: vi.fn(),
        internalEngineId: "builtin",
        engineOptions: [
            { id: "builtin", label: "内蔵エンジン", kind: "internal" },
            { id: "usi", label: "外部エンジン", kind: "external" },
        ] as Props["engineOptions"],
        nnueList: [],
        presets: [],
        senteNnueSelection: NONE_NNUE_SELECTION,
        onSenteNnueSelectionChange: vi.fn(),
        goteNnueSelection: NONE_NNUE_SELECTION,
        onGoteNnueSelectionChange: vi.fn(),
        settingsLocked: false,
        passRightsLocked: false,
        isMatchRunning: false,
        isDevMode: true,
        engineThreads: { sente: 0, gote: 0 } as Props["engineThreads"],
        onEngineThreadsChange: vi.fn(),
        onStartMatch: vi.fn(),
        onStopMatch: vi.fn(),
        onResetToStartpos: vi.fn(),
        onOpenEngineManager: vi.fn(),
        displaySettings: DEFAULT_DISPLAY_SETTINGS,
        onDisplaySettingsChange: vi.fn(),
        onOpenAbout: vi.fn(),
        ...overrides,
    };
    return render(<MobileSettingsSheet {...props} />);
}

/** 対局にしか関係しない項目の目印 */
const MATCH_ONLY_TEXTS = [
    "☗先手",
    "☖後手",
    "プレイヤー",
    "持ち時間(秒)",
    "秒読み(秒)",
    "時間制限",
    "スレッド数",
    "パス権",
    "対局を開始",
    "対局を停止",
    "平手に戻す",
    "対局中は設定を変更できません",
];

describe("MobileSettingsSheet", () => {
    it.each([
        ["対局の前は、先後の入れ替えで回数も入れ替える", false, 1],
        ["指しかけの対局がある間は、パス権の決まりを変えさせない", true, 0],
    ])("%s", (_, passRightsLocked, changes) => {
        const onPassRightsSettingsChange = vi.fn();
        renderSheet({ passRightsLocked, onPassRightsSettingsChange });
        expect(screen.getByRole<HTMLButtonElement>("switch", { name: "パス権" }).disabled).toBe(
            passRightsLocked,
        );
        fireEvent.click(screen.getByTitle("先手と後手の設定を入れ替える"));
        expect(onPassRightsSettingsChange).toHaveBeenCalledTimes(changes);
    });

    it("対局ページ（viewerMode でない）では、これまでどおり対局の設定を出す", () => {
        renderSheet();
        expect(screen.getAllByText("プレイヤー")).toHaveLength(2);
        expect(screen.getAllByText("持ち時間(秒)")).toHaveLength(2);
        expect(screen.getAllByText("秒読み(秒)")).toHaveLength(2);
        expect(screen.getByTitle("先手と後手の設定を入れ替える")).toBeTruthy();
        expect(screen.getByRole("switch", { name: "パス権" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "対局を開始" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "平手に戻す" })).toBeTruthy();
        expect(screen.getByText("解析エンジン")).toBeTruthy();
        expect(screen.getByText("表示設定")).toBeTruthy();
    });

    it("棋譜ビューアでは、対局にしか関係しない項目を出さない", () => {
        renderSheet({ viewerMode: true });
        for (const text of MATCH_ONLY_TEXTS) {
            expect(screen.queryByText(text), text).toBeNull();
        }
        expect(screen.queryByTitle("先手と後手の設定を入れ替える")).toBeNull();
    });

    it("棋譜ビューアでも、対局中・ロック中の表示や停止ボタンは出さない", () => {
        renderSheet({ viewerMode: true, isMatchRunning: true, settingsLocked: true });
        expect(screen.queryByText("対局を停止")).toBeNull();
        expect(screen.queryByText("対局中は設定を変更できません")).toBeNull();
    });

    it("棋譜ビューアでは、表示の設定だけを残す（解析しないので、解析の設定は出さない）", () => {
        renderSheet({ viewerMode: true });
        expect(screen.queryByText("解析エンジン")).toBeNull();
        expect(screen.queryByRole("button", { name: "エンジンの管理" })).toBeNull();
        expect(screen.getByText("表示設定")).toBeTruthy();
        expect(screen.getByText("マスの中の座標")).toBeTruthy();
        expect(screen.getByText("盤の外に筋・段を表示")).toBeTruthy();
        expect(screen.getByText("直前の手を強調")).toBeTruthy();
        expect(
            screen.getByRole("button", { name: "このアプリについて / ライセンス" }),
        ).toBeTruthy();
    });

    it("棋譜ビューアでは、そこで働かない表示の設定を出さない", () => {
        const { unmount } = renderSheet({ viewerMode: true });
        const matchOnly = ["矢印の表示数", "駒の行き先を表示", "探索情報（NPS・深さ）を表示"];
        for (const label of matchOnly) expect(screen.queryByLabelText(label), label).toBeNull();
        unmount();
        renderSheet();
        for (const label of matchOnly) expect(screen.getByLabelText(label), label).toBeTruthy();
    });

    it("棋譜ビューアで表示設定だけが残るとき、先頭に空の枠や区切りだけの要素を残さない", () => {
        const { container } = renderSheet({
            viewerMode: true,
            engineOptions: undefined,
            onOpenEngineManager: undefined,
        });
        const root = container.firstElementChild as HTMLElement;
        expect(root.firstElementChild?.textContent).toContain("表示設定");
    });

    it("先後それぞれの欄は、その側の設定だけを変える", () => {
        const onTimeSettingsChange = vi.fn();
        const onEngineThreadsChange = vi.fn();
        renderSheet({ onTimeSettingsChange, onEngineThreadsChange });
        const byoyomi = document.getElementById("mobile-gote-byoyomi") as HTMLInputElement;
        fireEvent.change(byoyomi, { target: { value: "30" } });
        fireEvent.blur(byoyomi);
        expect(onTimeSettingsChange).toHaveBeenLastCalledWith({
            sente: side,
            gote: { ...side, byoyomiMs: 30_000 },
        });
        fireEvent.change(document.getElementById("mobile-sente-threads") as HTMLSelectElement, {
            target: { value: "1" },
        });
        expect(onEngineThreadsChange).toHaveBeenLastCalledWith({ sente: 1, gote: 0 });
    });
});

it("狭幅で先手と解析に選んだ外部エンジンの設定を別々に開く", () => {
    const onOpenEngineSettings = vi.fn();
    renderSheet({
        sides: { sente: { role: "engine", engineId: "usi" }, gote: { role: "human" } },
        analysisEngineId: "usi",
        isMatchRunning: true,
        settingsLocked: true,
        onOpenEngineSettings,
    });
    fireEvent.click(screen.getByRole("button", { name: "先手 外部エンジン 設定" }));
    fireEvent.click(screen.getByRole("button", { name: "解析 外部エンジン 設定" }));
    expect(onOpenEngineSettings.mock.calls).toEqual([["sente"], ["analysis"]]);
    expect(screen.queryByRole("button", { name: /後手.*設定/ })).toBeNull();
});

it("起動前のエンジン設定を押すとシート内で案内する", () => {
    renderSheet({ analysisEngineId: "usi", onOpenEngineSettings: () => false });
    fireEvent.click(screen.getByRole("button", { name: "解析 外部エンジン 設定" }));
    expect(screen.getByRole("status").textContent).toContain("エンジン起動後");
});

it("配布一覧を取得できなくても、選んでいる配布 AI を選択欄に残す（保存済みならその名前）", () => {
    const gotePlayer = () =>
        screen.getAllByRole("combobox", { name: "プレイヤー" })[1] as HTMLSelectElement;
    const shownLabel = (select: HTMLSelectElement) =>
        select.options[select.selectedIndex]?.textContent;
    const ramu = { presetKey: "ramu", nnueId: null };
    const { unmount } = renderSheet({ goteNnueSelection: ramu });
    expect(gotePlayer().value).toBe("preset:ramu");
    expect(shownLabel(gotePlayer())).toBe("配布一覧を取得できませんでした");
    unmount();

    renderSheet({
        goteNnueSelection: ramu,
        nnueList: [
            {
                id: "ramu-1",
                displayName: "RAMU",
                source: "preset",
                presetKey: "ramu",
            } as Props["nnueList"][number],
        ],
    });
    expect(gotePlayer().value).toBe("preset:ramu");
    expect(shownLabel(gotePlayer())).toBe("RAMU");
});
