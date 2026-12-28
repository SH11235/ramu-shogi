import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { SimilarCards } from "./SimilarCards";
import type { SimilarSearch } from "./useSimilar";

const searching: SimilarSearch = {
    found: [],
    status: "searching",
    slow: false,
    percent: null,
    stop: () => undefined,
    retry: () => undefined,
};

describe("探している間", () => {
    it.each([
        [null, "似た局面を探しています"],
        [{ done: 2, total: 5 }, "初めてなので準備しています 40%"],
    ])("索引の進み %o なら、%s", (indexing, text) => {
        render(
            <SimilarCards
                search={searching}
                indexing={indexing}
                flipped={false}
                onSelect={() => undefined}
            />,
        );
        expect(screen.getByRole("status").textContent).toContain(text);
    });
});

it("定跡を読めなくなって探せなければ、探し直すのでなく、開き直させる。探し終えた後なら何も言わない", () => {
    const viewer = { book: { id: "mine" }, failure: "gone", actions: {} };
    const cards = (unreadable: boolean, status: SimilarSearch["status"] = "failed") => (
        <BookViewerContext value={viewer as unknown as BookViewer}>
            <SimilarCards
                search={{ ...searching, status }}
                indexing={null}
                flipped={false}
                unreadable={unreadable}
                onSelect={() => undefined}
            />
        </BookViewerContext>
    );
    const { rerender } = render(cards(false));
    expect(screen.getByRole("alert").textContent).toBe("似た局面を探せませんでした");
    rerender(cards(true));
    expect(screen.getByRole("alert").textContent).toContain("定跡ファイルを読めなくなりました");
    expect(screen.queryByText("似た局面を探せませんでした")).toBeNull();
    expect(screen.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
        "選び直す",
    ]);
    rerender(cards(true, "done"));
    expect(screen.queryByRole("alert")).toBeNull();
});
