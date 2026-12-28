import { expect, it } from "vitest";
import { textWidth } from "./textWidth";

it.each([
    ["Depth 12", 49.9],
    ["Depth 12–14", 69.7],
    ["Hide", 26.1],
    ["Not in book", 64.8],
    ["Best line", 47.8],
    ["Show fewer", 65.3],
    ["31手目を読む", 73.3],
])("「%s」の幅を、Noto Sans CJK で描いた幅 %d より少し広めに見積もる", (text, drawn) => {
    expect(textWidth(text, 12)).toBeGreaterThanOrEqual(drawn);
    expect(textWidth(text, 12)).toBeLessThan(drawn * 1.15);
});
