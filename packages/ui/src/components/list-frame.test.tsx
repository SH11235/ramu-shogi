import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { expect, it } from "vitest";
import { ListFrame } from "./list-frame";

it("足の行を、送る欄の外に置く", () => {
    const scrollRef = createRef<HTMLDivElement>();
    render(
        <ListFrame scrollRef={scrollRef} footer={<button type="button">次へ</button>}>
            <p>
                1 件目<span className="sr-only">読み上げ用</span>
            </p>
        </ListFrame>,
    );
    expect(scrollRef.current?.contains(screen.getByText("1 件目"))).toBe(true);
    // 絶対配置の要素の基準が送る欄に無いと、欄の外へ抜けてページが送れてしまう。
    expect(screen.getByText("読み上げ用").closest(".relative")).toBe(scrollRef.current);
    expect(scrollRef.current?.className).toContain("page-fill:overflow-y-auto");
    const next = screen.getByRole("button", { name: "次へ" });
    expect(scrollRef.current?.contains(next)).toBe(false);
    // 一覧だけを送れない大きさの画面でも、足は下端に見えている。
    expect(next.parentElement?.className).toContain("sticky bottom-0");
});
