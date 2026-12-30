import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClockText, describeRemaining, isClockUrgent } from "./ClockText";

describe("describeRemaining", () => {
    it("1 分以上は分:秒", () => {
        expect(describeRemaining(572_000, 30_000)).toBe("残り 09:32");
        expect(describeRemaining(60_000, 30_000)).toBe("残り 01:00");
    });

    it("1 分の境目で表示が止まらない（切り上げに揃える）", () => {
        expect(describeRemaining(60_500, 0)).toBe("残り 01:01");
        expect(describeRemaining(59_500, 0)).toBe("残り 01:00");
        expect(describeRemaining(59_000, 0)).toBe("残り 59秒");
    });

    it("1 分を切ったら秒", () => {
        expect(describeRemaining(17_200, 30_000)).toBe("残り 18秒");
    });

    it("持ち時間が尽きたら秒読みの残り", () => {
        expect(describeRemaining(0, 4_100)).toBe("残り 5秒");
        expect(describeRemaining(0, 0)).toBe("残り 0秒");
    });
});

describe("isClockUrgent", () => {
    it("持ち時間と秒読みを合わせて 10 秒以下のとき", () => {
        expect(isClockUrgent(0, 10_000)).toBe(true);
        expect(isClockUrgent(0, 10_001)).toBe(false);
        // 持ち時間が尽きても、秒読みが残っている。
        expect(isClockUrgent(1_000, 30_000)).toBe(false);
    });
});

describe("ClockText", () => {
    it("いちばん長い文の幅を、読み上げない見えない文で先に取る", () => {
        render(<ClockText text="残り 9秒" urgent reserveText="残り 10:00" />);
        const reserved = screen.getByText("残り 10:00");
        expect(reserved.getAttribute("aria-hidden")).toBe("true");
        expect(reserved.className).toContain("invisible");
        expect(screen.getByText("残り 9秒").className).toContain("before:bg-wafuu-shu");
    });

    it("幅を取らないときは、文だけを出す", () => {
        const { container } = render(<ClockText text="残り 18秒" urgent={false} />);
        expect(container.textContent).toBe("残り 18秒");
        expect(screen.getByText("残り 18秒").className).not.toContain("wafuu-shu");
    });
});
