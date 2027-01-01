import { ListFrame } from "@shogi/ui";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PageContainer } from "./PageContainer";

const classesOf = (element: HTMLElement): string[] => element.className.split(/\s+/);

it("fill では、本文を帯の下の高さに収め、一覧だけを送れるようにする", () => {
    render(
        <PageContainer fill>
            <h1>一覧</h1>
            <ListFrame footer={<span>1〜20 件</span>}>
                <p>1 件目</p>
            </ListFrame>
        </PageContainer>,
    );
    const main = screen.getByRole("main");
    expect(classesOf(main)).toEqual(
        expect.arrayContaining(["page-fill:h-[calc(100dvh-41px)]", "page-fill:overflow-hidden"]),
    );
    expect(classesOf(main)).not.toContain("py-8");
});

it("fill を渡さないページは、中身の高さだけ伸びる", () => {
    render(<PageContainer>本文</PageContainer>);
    const classes = classesOf(screen.getByRole("main"));
    expect(classes).toEqual(expect.arrayContaining(["gap-6", "py-8"]));
    expect(classes.join(" ")).not.toContain("page-fill:");
});
