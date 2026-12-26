import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
        [null, "似た局面を探している"],
        [{ done: 2, total: 5 }, "初めてなので準備している 40%"],
    ])("索引の進み %o なら、%s", (indexing, text) => {
        render(
            <SimilarCards
                search={searching}
                indexing={indexing}
                kind="phone"
                flipped={false}
                onSelect={() => undefined}
            />,
        );
        expect(screen.getByRole("status").textContent).toContain(text);
    });
});
