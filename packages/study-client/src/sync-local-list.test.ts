import { expect, it, vi } from "vitest";
import { createMemoryStudyStore, type StoredStudySummary } from "./store";
import { createStudySync } from "./sync";
import { createFakeStudyServer, createManualScheduler } from "./sync-test-support";

function summary(id: string, patch: Partial<StoredStudySummary> = {}) {
    return {
        id,
        owner: null,
        title: id,
        origin: { kind: "paste", ref: null },
        meta: {},
        originKey: null,
        nodeCount: 1,
        layerCount: 0,
        resultCount: 0,
        preview: null,
        serverRevision: null,
        remote: { state: "ok" },
        mergedInto: null,
        deleting: false,
        pendingCount: 0,
        createdAt: 0,
        updatedAt: 0,
        lastSyncedAt: null,
        ...patch,
    } satisfies StoredStudySummary;
}

it("listLocal keeps store order and the same promise turn, without reading or writing notes individually", async () => {
    const trace: string[] = [];
    const visible = Object.defineProperty(summary("first", { pendingCount: 2 }), "mergedInto", {
        enumerable: true,
        get: () => {
            trace.push("filter:first");
            return null;
        },
    });
    const second = Object.defineProperty(summary("second"), "mergedInto", {
        enumerable: true,
        get: () => {
            trace.push("filter:second");
            return null;
        },
    });
    const summaries = [
        visible,
        summary("merged", { mergedInto: "destination" }),
        summary("foreign", { owner: "another-account" }),
        summary("deleting", { deleting: true }),
        second,
    ];
    let deliver!: (rows: StoredStudySummary[]) => void;
    const pending = new Promise<StoredStudySummary[]>((resolve) => {
        deliver = resolve;
    });
    const local = createMemoryStudyStore();
    const list = vi.fn(() => {
        trace.push("list");
        return pending;
    });
    const read = vi.spyOn(local, "read");
    const transact = vi.spyOn(local, "transact");
    const server = createFakeStudyServer();
    const sync = createStudySync({
        store: { ...local, list },
        api: server.apiFor(() => null),
        scheduler: createManualScheduler(),
    });
    const result = sync.listLocal().then((rows) => {
        trace.push("settled");
        return rows;
    });
    expect(trace).toEqual(["list"]);
    deliver(summaries);
    queueMicrotask(() => {
        trace.push("marker");
        queueMicrotask(() => trace.push("later"));
    });
    await expect(result).resolves.toMatchObject([
        {
            id: "first",
            pendingCount: 2,
            status: { state: "local", reason: "anonymous", pendingCount: 2 },
        },
        { id: "second", status: { state: "local", reason: "anonymous", pendingCount: 0 } },
    ]);
    expect(trace).toEqual([
        "list",
        "filter:first",
        "filter:second",
        "filter:first",
        "filter:second",
        "marker",
        "settled",
        "later",
    ]);
    expect(read).not.toHaveBeenCalled();
    expect(transact).not.toHaveBeenCalled();
    expect(server.calls).toEqual([]);
    sync.dispose();
});
