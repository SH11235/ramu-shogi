import { createTranslator, loadCatalog, setActiveTranslator, t } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    type StudyAnalysisRunState,
    StudyCompactAnalysisAction,
    StudyDesktopAnalysisAction,
} from "./StudyAnalysisRunControls";

afterEach(() => {
    cleanup();
    installSourceTranslatorForTests();
});

describe("StudyCompactAnalysisAction", () => {
    it.each([
        ["ja", "解析中"],
        ["en", "Analyzing"],
        ["zh-CN", "分析中"],
        ["zh-TW", "分析中"],
    ] as const)(
        "keeps the %s status and numbers visible without repeating them to AT",
        async (locale, status) => {
            setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
            const onCancel = vi.fn();
            render(
                <StudyCompactAnalysisAction
                    run={{
                        mode: "full",
                        locked: false,
                        fullTargetCount: 1,
                        progress: { completed: 1999, total: 2000 },
                        onOpenStart: vi.fn(),
                        onCancel,
                    }}
                />,
            );

            const progress = screen.getByRole("status");
            const visibleStatus = within(progress).getByText(status);
            const visibleCount = within(progress).getByText("1,999/2,000");
            expect(visibleStatus.getAttribute("aria-hidden")).toBe("true");
            expect(visibleCount.getAttribute("aria-hidden")).toBe("true");
            // 画面の幅で、大きい絵と小さい絵のどちらかだけを見せる。
            expect(progress.parentElement?.querySelectorAll("svg.animate-ram-run")).toHaveLength(2);
            expect(
                within(progress)
                    .getByText(
                        t("study.analysisRun.compactProgressLabel", {
                            completed: 1999,
                            total: 2000,
                        }),
                    )
                    .classList.contains("sr-only"),
            ).toBe(true);
            fireEvent.click(
                screen.getByRole("button", { name: t("study.analysisRun.stopButton") }),
            );
            expect(onCancel).toHaveBeenCalledTimes(1);
        },
    );
});

describe.each([
    ["スマートフォン", StudyCompactAnalysisAction],
    ["PC", StudyDesktopAnalysisAction],
])("全体の解析が終わったあと（%s）", (_, Action) => {
    const run = (overrides: Partial<StudyAnalysisRunState>): StudyAnalysisRunState => ({
        mode: null,
        locked: false,
        fullTargetCount: 0,
        progress: null,
        onOpenStart: vi.fn(),
        onCancel: vi.fn(),
        ...overrides,
    });

    it.each([
        ["completed", "完了"],
        ["interrupted", "中断"],
        ["failed", "一部失敗"],
    ] as const)("%s を文字で示し、押すと理由を開く", (kind, text) => {
        render(<Action run={run({ fullOutcome: { kind, detail: "詳しい理由" } })} />);
        fireEvent.click(screen.getByRole("button", { name: new RegExp(text) }));
        expect(screen.getByText("詳しい理由")).toBeTruthy();
    });

    it("解析する局面が残っていなくても、確認を開くボタンを残す", () => {
        const onOpenStart = vi.fn();
        render(<Action run={run({ onOpenStart })} />);
        fireEvent.click(screen.getByRole("button", { name: "全体を解析" }));
        expect(onOpenStart).toHaveBeenCalledTimes(1);
    });
});
