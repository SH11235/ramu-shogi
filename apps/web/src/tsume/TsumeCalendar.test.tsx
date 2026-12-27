import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TsumeCalendar } from "./TsumeCalendar";

it("選んだ日が別の月へ移ると、その月を出す", () => {
    const calendar = (selected: number) => (
        <TsumeCalendar
            today={31}
            selected={selected}
            markOf={() => null}
            totals={{ solved: 0, tried: 0 }}
            onSelect={() => {}}
        />
    );
    const { rerender } = render(calendar(31));
    expect(screen.getByRole("heading").textContent).toBe("2027年1月");
    rerender(calendar(30));
    expect(screen.getByRole("heading").textContent).toBe("2026年12月");
    expect(screen.getByRole("button", { current: "date" }).textContent).toBe("31");
});

it("解いた数と挑戦中の数を、日ごとと合計で伝える", () => {
    render(
        <TsumeCalendar
            today={31}
            selected={31}
            markOf={(day, length) => (day !== 31 ? null : length === 3 ? "solved" : "tried")}
            totals={{ solved: 12, tried: 2 }}
            onSelect={() => {}}
        />,
    );
    expect(screen.getByRole("button", { name: "1月1日、1問解いた、2問挑戦中" })).toBeTruthy();
    expect(screen.getByText("解いた 12問")).toBeTruthy();
    expect(screen.getByText("挑戦中 2問")).toBeTruthy();
});
