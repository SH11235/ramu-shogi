import { t } from "@shogi/i18n";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type BookViewer, BookViewerContext, type Notice } from "../viewer/context";
import { useSaveAdded } from "./useSaveAdded";

vi.mock("@shogi/ui/components/study-workspace/studyFile", () => ({ downloadBlobFile: vi.fn() }));

const FILE = new File(["added"], "a-added.db");

function setup() {
    const keptFile = vi.fn(async () => undefined);
    const notify = vi.fn<(notice: Notice) => void>();
    const viewer = {
        book: {
            id: "mine",
            name: "a.ybb",
            format: "ybb",
            additions: { toFile: async () => FILE, keptFile },
        },
        actions: { notify },
    } as unknown as BookViewer;
    let save = async () => {};
    function Probe() {
        save = useSaveAdded();
        return null;
    }
    render(
        <BookViewerContext value={viewer}>
            <Probe />
        </BookViewerContext>,
    );
    return { keptFile, notify, save };
}

it("ダウンロードで渡しただけなら、保存できたと確かめるまで保存済みにしない", async () => {
    const { keptFile, notify, save } = setup();
    await save();
    expect(keptFile).not.toHaveBeenCalled();
    const [{ message, action, persistent }] = notify.mock.calls[0];
    expect(message).toBe(t("bookPage.export.downloadCheck"));
    expect(action?.label).toBe(t("bookPage.export.confirmSaved"));
    expect(persistent).toBe(true);
    action?.onSelect();
    expect(keptFile).toHaveBeenCalledWith(FILE);
});
