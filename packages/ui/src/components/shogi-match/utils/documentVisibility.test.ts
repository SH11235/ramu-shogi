import { afterEach, describe, expect, it } from "vitest";
import { whenDocumentVisible } from "./documentVisibility";

const setVisibility = (state: DocumentVisibilityState) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
    document.dispatchEvent(new Event("visibilitychange"));
};

afterEach(() => setVisibility("visible"));

describe("whenDocumentVisible", () => {
    it("resolves at once while the tab is visible", async () => {
        setVisibility("visible");
        await expect(whenDocumentVisible()).resolves.toBe(true);
    });

    it("waits for a hidden tab to come back", async () => {
        setVisibility("hidden");
        let settled: boolean | null = null;
        const waiting = whenDocumentVisible().then((visible) => {
            settled = visible;
        });
        document.dispatchEvent(new Event("visibilitychange"));
        await Promise.resolve();
        expect(settled).toBeNull();

        setVisibility("visible");
        await waiting;
        expect(settled).toBe(true);
    });

    it("resolves false when the wait is aborted", async () => {
        setVisibility("hidden");
        const controller = new AbortController();
        const waiting = whenDocumentVisible(controller.signal);
        controller.abort();
        await expect(waiting).resolves.toBe(false);
    });

    it("resolves false for an already aborted signal", async () => {
        const controller = new AbortController();
        controller.abort();
        await expect(whenDocumentVisible(controller.signal)).resolves.toBe(false);
    });
});
