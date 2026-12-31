import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { isDialogRepresentable, PlayTimeDialog } from "./PlayTimeDialog";

describe("isDialogRepresentable", () => {
    it("分ちょうどの持ち時間と、秒読みか加算のどちらか一方なら書き表せる", () => {
        expect(isDialogRepresentable({ mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0 })).toBe(
            true,
        );
        expect(isDialogRepresentable({ mainMs: 300_000, byoyomiMs: 0, incrementMs: 10_000 })).toBe(
            true,
        );
        expect(isDialogRepresentable({ mainMs: 0, byoyomiMs: 3_000, incrementMs: 0 })).toBe(true);
        expect(isDialogRepresentable({ mainMs: 0, byoyomiMs: 0, incrementMs: 5_000 })).toBe(true);
    });

    it("秒単位の持ち時間・秒読みと加算の両方・全部 0 は書き表せない", () => {
        expect(isDialogRepresentable({ mainMs: 90_000, byoyomiMs: 5_000, incrementMs: 0 })).toBe(
            false,
        );
        expect(
            isDialogRepresentable({ mainMs: 300_000, byoyomiMs: 5_000, incrementMs: 5_000 }),
        ).toBe(false);
        expect(isDialogRepresentable({ mainMs: 0, byoyomiMs: 0, incrementMs: 0 })).toBe(false);
    });
});

const submitButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "この時間にする" });
const descriptionOf = (element: HTMLElement) =>
    document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;

function renderDialog(props: { kind: "player" | "ai"; incrementMs?: number; mainMs?: number }) {
    const onApply = vi.fn();
    render(
        <PlayTimeDialog
            open
            onOpenChange={() => {}}
            kind={props.kind}
            title="時間を指定"
            mainMs={props.mainMs ?? 600_000}
            byoyomiMs={props.incrementMs ? 0 : 30_000}
            incrementMs={props.incrementMs ?? 0}
            onApply={onApply}
        />,
    );
    return { onApply };
}

describe("PlayTimeDialog", () => {
    it("加算の時計で開くと加算の形になり、そのまま決められる", () => {
        const { onApply } = renderDialog({ kind: "player", incrementMs: 10_000 });
        expect(
            screen.getByRole("button", { name: /1 手ごとに加算/ }).getAttribute("aria-pressed"),
        ).toBe("true");
        fireEvent.click(screen.getByRole("button", { name: "この時間にする" }));
        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                label: "10分 +10秒",
                mainMs: 600_000,
                byoyomiMs: 0,
                incrementMs: 10_000,
            }),
        );
    });

    it.each(["player", "ai"] as const)(
        "持ち時間 0 分の加算も決められ、最初の時間を言葉で示す（%s）",
        (kind) => {
            const { onApply } = renderDialog({ kind, incrementMs: 5_000 });
            fireEvent.change(screen.getByLabelText(/^持ち時間/), { target: { value: "0" } });
            expect(descriptionOf(submitButton())).toContain(
                "最初は 5 秒で始まり、1 手指すたびに 5 秒増えます",
            );
            fireEvent.click(submitButton());
            expect(onApply).toHaveBeenCalledWith(
                expect.objectContaining({ mainMs: 0, incrementMs: 5_000, enabled: true }),
            );
        },
    );

    it("人は、どちらの決まりでも全部 0 にすれば無制限として決められる", () => {
        const { onApply } = renderDialog({ kind: "player" });
        fireEvent.change(screen.getByLabelText(/^持ち時間/), { target: { value: "0" } });
        fireEvent.change(screen.getByLabelText(/^秒読み/), { target: { value: "0" } });
        expect(descriptionOf(submitButton())).toContain("無制限");
        fireEvent.click(screen.getByRole("button", { name: /1 手ごとに加算/ }));
        expect(descriptionOf(submitButton())).toContain("無制限");
        fireEvent.click(submitButton());
        expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    });

    it("加算を 0 秒にした持ち時間は、切れ負けとして決められる", () => {
        renderDialog({ kind: "player", incrementMs: 10_000 });
        fireEvent.change(screen.getByRole("textbox", { name: /^1手ごとに/ }), {
            target: { value: "0" },
        });
        expect(descriptionOf(submitButton())).toContain("切れ負け");
        expect(submitButton().disabled).toBe(false);
    });

    it("数に読めない文字を入れたときだけ警告する", () => {
        renderDialog({ kind: "player", mainMs: 0 });
        fireEvent.click(screen.getByRole("button", { name: /1 手ごとに加算/ }));
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.change(screen.getByRole("textbox", { name: /^持ち時間/ }), {
            target: { value: "あ" },
        });
        expect(screen.getByRole("alert").textContent).toContain("整数");
    });

    it("決められない時間のまま決めようとしたら、直す欄へ移して理由を出す", () => {
        const { onApply } = renderDialog({ kind: "ai" });
        const minutes = screen.getByLabelText<HTMLInputElement>(/^持ち時間/);
        const seconds = screen.getByLabelText<HTMLInputElement>(/^秒読み/);
        fireEvent.change(minutes, { target: { value: "0" } });
        fireEvent.change(seconds, { target: { value: "0" } });
        fireEvent.click(submitButton());
        expect(document.activeElement).toBe(seconds);
        expect(screen.getByRole("alert").textContent).toContain("1 秒以上");
        fireEvent.change(minutes, { target: { value: "あ" } });
        fireEvent.click(submitButton());
        expect(document.activeElement).toBe(minutes);
        expect(onApply).not.toHaveBeenCalled();
        fireEvent.change(minutes, { target: { value: "5" } });
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(submitButton());
        expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ mainMs: 300_000 }));
    });

    it("秒の欄の名前は、選んだ方式だけを読み上げる", () => {
        renderDialog({ kind: "player" });
        expect(screen.getByRole("textbox", { name: /^秒読み/ })).toBeTruthy();
        expect(screen.queryByRole("textbox", { name: /1手ごとに/ })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /1 手ごとに加算/ }));
        expect(screen.getByRole("textbox", { name: /^1手ごとに/ })).toBeTruthy();
        expect(screen.queryByRole("textbox", { name: /秒読み/ })).toBeNull();
    });

    it("AI は 0 分 0 秒にできず、1 手◯秒は「1手◯秒」と書く", () => {
        const { onApply } = renderDialog({ kind: "ai" });
        fireEvent.change(screen.getByLabelText(/^持ち時間/), { target: { value: "0" } });
        fireEvent.change(screen.getByLabelText(/^秒読み/), { target: { value: "0" } });
        expect(screen.queryByRole("alert")).toBeNull();
        expect(descriptionOf(submitButton())).toContain("1 秒以上");
        fireEvent.change(screen.getByLabelText(/^秒読み/), { target: { value: "5" } });
        fireEvent.click(screen.getByRole("button", { name: "この時間にする" }));
        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({ label: "1手5秒", mainMs: 0, byoyomiMs: 5_000 }),
        );
    });
});
