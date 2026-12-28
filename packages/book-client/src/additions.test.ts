import { expect, it, vi } from "vitest";
import { type AdditionsParts, createAdditions } from "./additions";
import type { AddedGroup } from "./types";

function deferred<T>() {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((onResolve) => {
        resolve = onResolve;
    });
    return { promise, resolve };
}

const group = (id: string, order: number): AddedGroup => ({
    id,
    addedAt: 0,
    order,
    line: null,
    steps: [{ sfen: "", ply: 0, usi: "2g2f", value: 10, depth: 1 }],
    used: [true],
    inFile: [false],
    filed: false,
    status: null,
});
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

it("次の手を重ねている間に前の伝え直しが終わっても、前の手の値を重ねない", async () => {
    const placing = deferred<{ used: boolean[] }>();
    const previews = [deferred<unknown>(), deferred<unknown>()];
    const placed = vi
        .fn()
        .mockResolvedValueOnce({ used: [true] })
        .mockReturnValueOnce(placing.promise);
    const previewed = vi
        .fn()
        .mockReturnValueOnce(previews[0].promise)
        .mockReturnValueOnce(previews[1].promise);
    const broadcast = vi.fn<AdditionsParts["broadcast"]>();
    const { api, reload } = createAdditions({
        fileName: "added.db",
        ask: ((_, kind) => (kind === "added" ? placed() : previewed())) as AdditionsParts["ask"],
        broadcast,
        load: async () => ({ groups: [group("a", 1)] }),
        save: async () => undefined,
        groupsOf: async () => [],
        isWritable: () => true,
        publish: () => undefined,
    });
    const result = (values: string, count: number) => ({
        status: "ready",
        changedPositions: count,
        values,
        steps: Array.from({ length: count }, () => ({ value: 10 })),
    });
    const values = () => broadcast.mock.calls.map(([overlay]) => overlay.values).filter(Boolean);

    await reload();
    const restored = api.restore([group("b", 2)]);
    await settle();
    expect(placed).toHaveBeenCalledTimes(2);
    previews[0].resolve(result("前の手の値", 1));
    await settle();
    expect(values()).toEqual([]);

    placing.resolve({ used: [true, true] });
    await restored;
    previews[1].resolve(result("今の手の値", 2));
    await api.settle();
    expect(values()).toEqual(["今の手の値"]);
});
