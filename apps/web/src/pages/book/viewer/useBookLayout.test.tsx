import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { bookLayout } from "../layout";
import { useBookLayout } from "./useBookLayout";

afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.style.fontSize = "";
});

function Layout() {
    const { probe, layout } = useBookLayout();
    return <output ref={probe}>{JSON.stringify(layout)}</output>;
}

it.each([
    [16, 1280, 800],
    [20, 1024, 640],
    [24, 853.333, 533.333],
])("文字が %ipx のブラウザでは、窓を文字の大きさで割って配る", (font, w, h) => {
    document.documentElement.style.fontSize = `${font}px`;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
    render(<Layout />);
    const { kind, cell, moveRow } = bookLayout(w, h);
    expect(JSON.parse(screen.getByRole("status").textContent ?? "")).toMatchObject({
        kind,
        cell,
        moveRow,
    });
});
