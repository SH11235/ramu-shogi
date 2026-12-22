import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TsumeCalendar } from "./TsumeCalendar";

it("選んだ日が別の月へ移ると、その月を出す", () => {
    const calendar = (selected: number) => (
        <TsumeCalendar today={31} selected={selected} isSolved={() => false} onSelect={() => {}} />
    );
    const { rerender } = render(calendar(31));
    expect(screen.getByRole("heading").textContent).toBe("2027年1月");
    rerender(calendar(30));
    expect(screen.getByRole("heading").textContent).toBe("2026年12月");
    expect(screen.getByRole("button", { current: "date" }).textContent).toBe("31");
});
