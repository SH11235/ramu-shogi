import { expect, it } from "vitest";
import { parseStudySfen } from "../study/sfen";
import { normalizeBookKey, positionToBookKey } from "./book";

const sparse = "4k4/9/9/4+p4/9/4+R4/9/9/4K4 w";
it("持ち駒の順序を正規化し、成り駒と持ち駒を往復する", () => {
    const key = `${sparse} RB2Pr3p`;
    expect(normalizeBookKey(`${sparse} pB2PRr2p 0`)).toBe(key);
    expect(positionToBookKey(parseStudySfen(`${key} 12`))).toBe(key);
});
