import { t } from "@shogi/i18n";
import { expect, it } from "vitest";
import type { BookViewer } from "../viewer/context";
import { cutBlock } from "./block";

const at = (known: boolean | null, failure: unknown = null) =>
    ({ current: { known }, failure }) as unknown as BookViewer;

it("定跡を読めないか、局面が定跡に無ければ、始める前に理由を返す", () => {
    expect(cutBlock(at(true))).toBeNull();
    // まだ調べているだけなら止めない。
    expect(cutBlock(at(null))).toBeNull();
    expect(cutBlock(at(false))).toBe(t("bookPage.cut.unknown"));
    expect(cutBlock(at(true, "gone"))).toBe(t("bookPage.export.failure.unreadable"));
});
